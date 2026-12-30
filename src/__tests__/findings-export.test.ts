import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { EvidenceVault } from '../evidence/index.js';
import { reportClaims, reportEvidence, reportView } from '../reporting/observation.js';
import { buildMissionReport } from '../reporting/auto-report.js';
import type { Finding, Mission } from '../types/index.js';
import { KillChainPhase } from '../types/index.js';
import { resolveFindingsExportFormat, renderFindingsExport } from '../reporting/findings-export.js';

function sampleFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'finding-1',
    title: 'SQL Injection in search endpoint',
    description: 'Unsanitized query parameter reaches SQL layer.',
    severity: 'high',
    targetId: 'api.example.local',
    operatorId: 'red-recon',
    phase: KillChainPhase.RECON,
    evidence: [],
    discoveredAt: Date.parse('2026-10-18T12:00:00.000Z'),
    ...overrides,
  };
}

describe('resolveFindingsExportFormat', () => {
  it('accepts supported aliases', () => {
    assert.equal(resolveFindingsExportFormat('md'), 'markdown');
    assert.equal(resolveFindingsExportFormat('markdown'), 'markdown');
    assert.equal(resolveFindingsExportFormat('jsonl'), 'jsonl');
    assert.equal(resolveFindingsExportFormat('csv'), 'csv');
  });

  it('defaults empty to json and rejects unsupported values', () => {
    assert.equal(resolveFindingsExportFormat(undefined), 'json');
    assert.equal(resolveFindingsExportFormat(''), 'json');
    assert.equal(resolveFindingsExportFormat('xml'), null);
  });
});

describe('renderFindingsExport', () => {
  it('renders csv with escaped cells', () => {
    const rendered = renderFindingsExport([
      sampleFinding({ title: 'Header "break", newline\ncheck' }),
    ], 'csv');
    assert.ok(rendered.contentType.includes('text/csv'));
    assert.ok(rendered.body.includes('"Header ""break"", newline check"'));
  });

  it('renders markdown summary and finding details', () => {
    const rendered = renderFindingsExport([
      sampleFinding({ severity: 'critical', cve: ['CVE-2026-99999'] }),
    ], 'markdown');
    assert.ok(rendered.body.includes('# T3MP3ST Findings Export'));
    assert.ok(rendered.body.includes('Unverified claims: 1'));
    assert.ok(rendered.body.includes('Unverified claim — SQL Injection in search endpoint'));
    assert.ok(rendered.body.includes('CVE-2026-99999'));
  });

  it('renders ndjson with one line per finding', () => {
    const rendered = renderFindingsExport([
      sampleFinding({ id: 'f1' }),
      sampleFinding({ id: 'f2' }),
    ], 'jsonl');
    const lines = rendered.body.trim().split('\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0].includes('"id":"f1"'));
    assert.ok(lines[1].includes('"id":"f2"'));
  });
});

describe('report integrity', () => {
  const input = { title: 'Claim', details: 'Claimed success', severity: 'critical' as const };
  const definitions = [{ name: 'fixture' }];
  const result = { success: true, output: 'HTTP 200', findings: [input] };
  const gate = { passed: true, provenance: 'tool' as const, reasons: [], checkedAt: 123 };

  function recorded() {
    const [claim] = reportClaims('fixture', result, definitions);
    const f = sampleFinding({ title: claim.title, description: claim.details, severity: claim.severity, verifyGate: gate });
    f.evidence = reportEvidence(claim, f.id, f.targetId, f.operatorId);
    return f;
  }

  it('rejects invented names, errors and absent output even if a claim has text', () => {
    for (const claim of [
      ...reportClaims('invented', result, definitions),
      ...reportClaims('fixture', { ...result, success: false }, definitions),
      ...reportClaims('fixture', { ...result, error: 'cancelled' }, definitions),
      ...reportClaims('fixture', { ...result, output: undefined }, definitions),
      ...reportClaims('fixture', { ...result, output: '   ' }, definitions),
    ]) {
      assert.equal(claim.toolOutput, undefined);
      assert.equal(claim.toolName, undefined);
      assert.deepEqual(reportEvidence(claim, 'id', 't', 'o'), []);
    }
  });

  it('refuses a self-asserted tool name, copied claim, or changed tool response', () => {
    const [claim] = reportClaims('fixture', result, definitions);
    assert.deepEqual(reportEvidence({ ...claim }, 'id', 't', 'o'), []);
    claim.toolOutput = 'made up';
    assert.deepEqual(reportEvidence(claim, 'id', 't', 'o'), []);
  });

  it('retains recorded observations through the vault without certifying their conclusion', () => {
    const vault = new EvidenceVault();
    vault.addFinding(recorded());
    const [f] = vault.getAllFindings();
    const report = reportView(f);
    assert.equal(report.reviewStatus, 'observation');
    assert.equal(report.toolName, 'fixture');
    assert.equal(report.verifyGate.passed, false);
    assert.equal(report.evidence[0].content, 'HTTP 200');
    const markdown = renderFindingsExport([f], 'markdown').body;
    assert.match(markdown, /Recorded observations: 1/);
    assert.doesNotMatch(markdown, /\[CRITICAL\]|Critical: 1/);
    assert.equal(reportView({ ...f, targetId: 'elsewhere' }).reviewStatus, 'unverified');
    assert.equal(reportView({ ...f, description: 'substitute' }).reviewStatus, 'unverified');
    f.evidence[0].content = 'changed';
    assert.equal(reportView(f).reviewStatus, 'unverified');
  });

  it('omits self-declared verification and transcripts from direct vault exports', () => {
    const vault = new EvidenceVault();
    const imported = JSON.parse(JSON.stringify(recorded()));
    imported.verified = true;
    imported.toolOutput = 'invented transcript';
    imported.verifiedAt = 123;
    vault.addFinding(imported);
    const [row] = JSON.parse(vault.exportFindings());
    assert.equal(row.reviewStatus, 'unverified');
    assert.equal(row.verifyGate.passed, false);
    assert.deepEqual(row.evidence, []);
    assert.equal(row.verified, undefined);
    assert.equal(row.verifiedAt, undefined);
    assert.equal(row.toolOutput, undefined);
  });

  it('fails closed on older JSON and fabricated flags in every export format', () => {
    const f: Finding = JSON.parse(JSON.stringify(recorded()));
    f.verifiedAt = 567;
    f.exploitedAt = 890;
    f.description = 'Untrusted\n## VERIFIED\n<script>fabrication</script>';
    f.evidence[0].content = 'forged transcript';
    for (const format of ['json', 'jsonl', 'csv', 'markdown'] as const) {
      const body = renderFindingsExport([f], format).body;
      assert.match(body, /unverified/i);
      assert.doesNotMatch(body, /forged transcript|verifiedAt|exploitedAt|^## VERIFIED/m);
      if (format === 'markdown') assert.doesNotMatch(body, /<script>/);
      if (format === 'json' || format === 'jsonl') {
        const row = format === 'json' ? JSON.parse(body).findings[0] : JSON.parse(body);
        assert.equal(row.verifyGate.passed, false);
        assert.equal(row.toolName, null);
        assert.deepEqual(row.evidence, []);
      }
    }
    const mission = { name: 'Offline test', status: 'complete' } as unknown as Mission;
    const body = buildMissionReport(mission, [f], []);
    assert.match(body, /Unverified claims: 1/);
    assert.doesNotMatch(body, /forged transcript|\[CRITICAL\]|^## VERIFIED/m);
    assert.equal(f.verifiedAt, 567);
  });
});
