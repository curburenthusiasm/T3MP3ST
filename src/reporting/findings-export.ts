import type { Finding } from '../types/index.js';

import { reportView } from './observation.js';

export type FindingsExportFormat = 'json' | 'jsonl' | 'markdown' | 'csv';

function encodeCsv(value: unknown): string {
  const normalized = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  return `"${normalized.replace(/"/g, '""')}"`;
}

type Review = ReturnType<typeof reportView>;

// Quote all claim text as data, including multiline pasted "results" and headings.
export function reportText(value: unknown): string {
  return String(value ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_{}[\]()#!|]/g, '\\$&');
}

export function reviewMarkdown(findings: Finding[]): string {
  const rows = findings.map(reportView);
  const observations = rows.filter(f => f.reviewStatus === 'observation');
  const pending = rows.filter(f => f.reviewStatus === 'unverified');
  const lines = [
    'No claim is automatically confirmed. A recorded response alone cannot establish a login or a compromise.',
    'Tool names mentioned in claim text are unverified. Only the Recorded tool field identifies a captured response.',
    '', `Recorded observations: ${observations.length}`, `Unverified claims: ${pending.length}`, '',
  ];
  if (!rows.length) return '_No findings recorded for the active mission._';
  function section(title: string, group: Review[]) {
    if (!group.length) return;
    lines.push('## ' + title, '');
    for (const f of group) {
      lines.push(`### ${f.toolName ? 'Observation' : 'Unverified claim'} — ${reportText(f.title)}`, '',
        '- ' + f.reviewReason, '- ID: ' + reportText(f.id), '- Target: ' + reportText(f.targetId || '-'),
        '- Operator: ' + reportText(f.operatorId || '-'), '- Phase: ' + reportText(f.phase || '-'));
      if (f.toolName) lines.push('- Recorded tool: ' + reportText(f.toolName));
      lines.push('- Claimed severity: ' + reportText(f.assertedSeverity ?? f.severity));
      if (Number.isFinite(f.cvss)) lines.push('- Claimed CVSS: ' + f.cvss);
      if (f.cve?.length) lines.push('- Claimed CVE: ' + reportText(f.cve.join(', ')));
      if (f.cwe?.length) lines.push('- Claimed CWE: ' + reportText(f.cwe.join(', ')));
      if (f.description) lines.push('', '> Claim: ' + reportText(f.description));
      if (f.remediation) lines.push('', '> Suggested remediation (unreviewed): ' + reportText(f.remediation));
      lines.push('');
    }
  }
  section('Recorded output awaiting review', observations);
  section('Unverified claims', pending);
  return lines.join('\n');
}

function toMarkdown(findings: Finding[]): string {
  return ['# T3MP3ST Findings Export', '', 'Generated: ' + new Date().toISOString(), '', reviewMarkdown(findings)].join('\n');
}

function toCsv(findings: Finding[]): string {
  const headers = ['id', 'severity', 'title', 'description', 'target', 'phase', 'operator', 'cvss', 'cve', 'cwe', 'discovered_at_iso', 'review_status', 'recorded_tool', 'review_reason'];
  const rows = findings.map(reportView).map((finding) => [
    finding.id,
    finding.severity,
    finding.title,
    finding.description,
    finding.targetId,
    finding.phase,
    finding.operatorId,
    finding.cvss ?? '',
    finding.cve?.join('; ') ?? '',
    finding.cwe?.join('; ') ?? '',
    finding.discoveredAt ? new Date(finding.discoveredAt).toISOString() : '',
    finding.reviewStatus, finding.toolName, finding.reviewReason,
  ]);
  return [headers.map(encodeCsv).join(','), ...rows.map((row) => row.map(encodeCsv).join(','))].join('\n');
}

export function resolveFindingsExportFormat(input: unknown): FindingsExportFormat | null {
  const normalized = String(input ?? '').trim().toLowerCase();
  if (!normalized) return 'json';
  if (['json', 'jsonl', 'csv', 'md', 'markdown'].includes(normalized)) {
    return normalized === 'md' ? 'markdown' : normalized as FindingsExportFormat;
  }
  return null;
}

export function renderFindingsExport(findings: Finding[], format: FindingsExportFormat): {
  contentType: string;
  body: string;
  extension: string;
} {
  switch (format) {
    case 'jsonl':
      return {
        contentType: 'application/x-ndjson; charset=utf-8',
        extension: 'jsonl',
        body: findings.map((finding) => JSON.stringify(reportView(finding))).join('\n'),
      };
    case 'csv':
      return {
        contentType: 'text/csv; charset=utf-8',
        extension: 'csv',
        body: toCsv(findings),
      };
    case 'markdown':
      return {
        contentType: 'text/markdown; charset=utf-8',
        extension: 'md',
        body: toMarkdown(findings),
      };
    default:
      return {
        contentType: 'application/json; charset=utf-8',
        extension: 'json',
        body: JSON.stringify({ findings: findings.map(reportView) }, null, 2),
      };
  }
}
