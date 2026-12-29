import test from 'node:test';
import assert from 'node:assert/strict';
import { review } from './review-evidence.mjs';
import { kevCheckTool } from '../src/arsenal/kev.ts';

const row = (vendorProject, product, cveID) => ({
  vendorProject, product, cveID, vulnerabilityName: 'Example record', dueDate: '2030-01-01',
});

test('invalid selectors and failed refreshes cannot produce findings', async t => {
  const get = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 503 }));
  for (const software of ['vendor:', ':product', 'a:b:c', ' ', '---']) {
    assert.equal((await kevCheckTool.handler({ parameters: { software } })).success, false);
  }
  assert.equal(get.mock.callCount(), 0);
  assert.equal((await kevCheckTool.handler({ parameters: { software: 'example' } })).success, false);
});

test('same vendor and unrelated products are excluded before the display limit', async t => {
  const vulnerabilities = [
    ...Array.from({ length: 11 }, (_, i) => row('Microsoft', 'Windows', 'unrelated-' + i)),
    row('Other', 'SQL Server', 'wrong-vendor'), row('Microsoft', 'SQL Server Tools', 'partial'),
    row('Microsoft', 'SQL Server', 'exact-product'),
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ vulnerabilities }));
  const lookup = software => kevCheckTool.handler({ parameters: { software } });
  const result = await lookup(' Microsoft : sql_server ');
  assert.match(result.output, /exact-product/);
  assert.doesNotMatch(result.output, /unrelated|wrong-vendor|partial/);
  assert.deepEqual(result.findings, []);
  assert.match((await lookup('microsoft:office')).output, /Patch status unknown/);
  assert.match((await lookup('Windows')).output, /Showing 10 of 11/);
  assert.match((await lookup('microsoft')).output, /No exact catalog/);
});

test('curl review isolates the last response and omits sensitive values', () => {
  const data = Buffer.from('HTTP/1.1 302 Found\r\nX-Frame-Options: DENY\r\n\r\n' +
    'HTTP/2 200\r\nContent-Security-Policy: secret\r\nSet-Cookie: secret\r\nSTRICT-TRANSPORT-SECURITY: secret\r\n\r\n');
  const record = review('curl', data);
  assert.deepEqual(record.observedHeaders, ['content-security-policy', 'strict-transport-security']);
  assert.equal(record.finalStatus, 200);
  assert.equal(record.responses, 2);
  assert.doesNotMatch(JSON.stringify(record), /secret|cookie/i);
  assert.deepEqual(record.findings, []);
});

test('report-only and empty policies do not establish enforcement', () => {
  const record = review('curl', Buffer.from('HTTP/2 200\nContent-Security-Policy-Report-Only: x\nContent-Security-Policy:  '));
  assert.deepEqual(record.observedHeaders, ['content-security-policy-report-only']);
  for (const text of ['HTTP/2 302', 'HTTP/2 200\n\n<html>', 'junk', 'HTTP/1.1 100 Continue']) {
    assert.throws(() => review('curl', Buffer.from(text)));
  }
});

test('a calendar or the wrong channel cannot determine patch status', () => {
  const data = Buffer.from('Microsoft Windows [Version 10.0.12345.678]');
  assert.equal(review('windows', data).build, '10.0.12345.678');
  assert.throws(() => review('windows', Buffer.from('10.0.12345')));
  assert.throws(() => review('windows', Buffer.from('10.0.12345.678 10.0.12345.700')));
});

test('other report types only retain a fingerprint', () => {
  for (const source of ['nmap', 'whatweb', 'nikto', 'sslscan']) {
    const record = review(source, Buffer.from('abc'));
    assert.equal(record.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.deepEqual(record.findings, []);
    assert.equal(record.status, 'unverified');
  }
  assert.throws(() => review('unknown', Buffer.from('abc')));
  assert.throws(() => review('nmap', Buffer.alloc(0)));
});
