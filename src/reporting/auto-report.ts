/**
 * Auto-report generator — writes a markdown engagement report to reports/
 * when a mission completes. No-op when the reports dir can't be written
 * (best-effort, never breaks the mission).
 */

import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { Finding, Target, Mission } from '../types/index.js';

import { reportText, reviewMarkdown } from './findings-export.js';

export function buildMissionReport(mission: Mission, findings: Finding[], targets: Target[]): string {
  const out: string[] = [];
  out.push(`# Отчёт по миссии: ${reportText(mission.name)}`);
  out.push('');
  out.push(`- **Статус**: ${mission.status}`);
  out.push(`- **Финальная фаза**: ${mission.currentPhase}`);
  out.push(`- **Начало**: ${mission.startedAt ? new Date(mission.startedAt).toISOString() : '—'}`);
  if (mission.completedAt) out.push(`- **Завершение**: ${new Date(mission.completedAt).toISOString()}`);
  out.push('');

  out.push('## Цели');
  out.push('');
  if (targets.length === 0) out.push('_нет целей_');
  for (const t of targets) {
    out.push(`- ${reportText(t.address)} (${t.type}, zone: ${t.zone}, status: ${t.status})`);
  }
  out.push('');

  out.push(reviewMarkdown(findings), '');
  out.push('---');
  out.push('*Сгенерировано автоматически T3MP3ST после завершения миссии.*');
  return out.join('\n');
}

export function writeMissionReport(reportsDir: string, mission: Mission, findings: Finding[], targets: Target[]): string | null {
  try {
    mkdirSync(reportsDir, { recursive: true });
    const safeName = mission.name.replace(/[^a-zA-Z0-9-_]+/g, '_').slice(0, 60) || 'mission';
    const file = join(reportsDir, `${safeName}-${Date.now()}.md`);
    writeFileSync(file, buildMissionReport(mission, findings, targets), 'utf8');
    return file;
  } catch {
    return null;
  }
}
