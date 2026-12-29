// Offline review only. Do not shell out or send evidence to the model.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const sources = ['curl', 'nmap', 'whatweb', 'nikto', 'sslscan', 'windows'];
const limit = 8 * 1024 * 1024;
const headers = [
  'content-security-policy', 'content-security-policy-report-only',
  'strict-transport-security', 'x-frame-options', 'x-content-type-options',
];

function responseSummary(text) {
  // Only accept a header dump. A body or an incomplete redirect must never
  // supply apparent headers for a different response.
  const blocks = text.replace(/\r\n/g, '\n').trimEnd().split(/\n{2,}/);
  let status;
  let fields;
  for (const block of blocks) {
    const [first, ...lines] = block.split('\n');
    const match = /^HTTP\/(?:1\.[01]|[23](?:\.0)?) ([1-5]\d\d)(?:[ \t].*)?$/.exec(first);
    if (!match) throw new Error('Expected HTTP response headers only.');
    status = Number(match[1]);
    fields = new Set();
    for (const line of lines) {
      const header = /^([!#$%&'*+.^_~|0-9A-Za-z-]+):[ \t]*(.*)$/.exec(line);
      if (!header) throw new Error('Invalid header dump. Exclude bodies and verbose logs.');
      if (header[2].trim()) fields.add(header[1].toLowerCase());
    }
  }
  if (status < 200 || (status >= 300 && status < 400)) {
    throw new Error('Capture ends with an interim response or redirect.');
  }
  return {
    responses: blocks.length, finalStatus: status,
    observedHeaders: headers.filter(name => fields.has(name)),
    scope: 'Nonempty headers in the last response only. Policy effectiveness and other pages are unknown.',
  };
}

export function review(source, data) {
  if (!sources.includes(source)) throw new Error('Unsupported evidence type.');
  if (!data.length || data.length > limit) throw new Error('Expected 1 byte to 8 MiB.');
  const record = {
    source, sha256: createHash('sha256').update(data).digest('hex'),
    status: 'unverified', findings: [],
  };
  if (source === 'curl') return { ...record, ...responseSummary(data.toString('utf8')) };
  if (source === 'windows') {
    const builds = [...new Set(data.toString('utf8').match(/\b10\.0\.\d{4,5}\.\d{1,6}\b/g))];
    if (builds.length !== 1) throw new Error('Expected one full Windows build per capture.');
    return { ...record, build: builds[0],
      scope: 'Check the release, servicing channel and installed update against the vendor advisory.' };
  }
  return { ...record, scope: 'Report fingerprint only. Verify source and contents separately.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , source, file] = process.argv;
    if (process.argv.length !== 4 || !sources.includes(source)) {
      throw new Error('Usage: node scripts/review-evidence.mjs <' + sources.join('|') + '> <saved-file>');
    }
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > limit) throw new Error('Expected a regular file up to 8 MiB.');
    console.log(JSON.stringify(review(source, readFileSync(file)), null, 2));
  } catch (error) {
    console.error(error.code ? 'Cannot read local evidence file.' : error.message);
    process.exitCode = 1;
  }
}
