import type { Evidence, Finding, ToolFinding, ToolResult } from '../types/index.js';

// These attest only to the origin of output. No automated result confirms a claim.
// JSON (including a model's debrief or a saved legacy record) cannot mint a receipt.
type Receipt = Readonly<{
  tool: string; output: string; title: string; details: string; severity: string;
}>;
const captures = new WeakMap<ToolFinding, Receipt>();
const observed = Symbol('report observation');
type RecordedEvidence = Evidence & {
  [observed]?: Receipt & { id: string; targetId: string; operatorId: string };
};

export function reportClaims(
  tool: string, result: ToolResult, definitions: readonly { name: string }[],
): ToolFinding[] {
  const output = typeof result.output === 'string' ? result.output.slice(0, 4000) : '';
  const recorded = result.success === true && !result.error && !!output.trim()
    && !!tool.trim() && definitions.some(d => d.name === tool);
  return (result.findings ?? []).map(source => {
    // Never substitute a description for a missing result or inherit its provenance.
    const claim: ToolFinding = { ...source, provenance: 'model' };
    delete claim.toolName;
    delete claim.toolOutput;
    delete claim.evidence;
    if (recorded) {
      claim.provenance = 'tool';
      claim.toolName = tool;
      claim.toolOutput = output;
      captures.set(claim, Object.freeze({
        tool, output, title: claim.title, details: claim.details, severity: claim.severity,
      }));
    }
    return claim;
  });
}

export function reportEvidence(claim: ToolFinding, id: string, targetId: string, operatorId: string): Evidence[] {
  const receipt = captures.get(claim);
  if (!receipt || claim.provenance !== 'tool' || claim.toolName !== receipt.tool
    || claim.toolOutput !== receipt.output || claim.title !== receipt.title
    || claim.details !== receipt.details || claim.severity !== receipt.severity) return [];
  // Vault copies use object spread, which keeps this symbol but JSON omits it.
  const item: RecordedEvidence = {
    type: 'output', content: receipt.output, timestamp: Date.now(), metadata: { tool: receipt.tool },
    [observed]: Object.freeze({ ...receipt, id, targetId, operatorId }),
  };
  return [item];
}

export function observationTool(f: Finding): string | undefined {
  if (f.verifyGate?.passed !== true || f.verifyGate.provenance !== 'tool' || !Array.isArray(f.evidence)) return;
  for (const item of f.evidence as RecordedEvidence[]) {
    const record = item?.[observed];
    if (record && item.type === 'output' && item.content === record.output && item.metadata?.tool === record.tool
      && record.id === f.id && record.title === f.title && record.details === f.description
      && record.targetId === f.targetId && record.operatorId === f.operatorId && record.severity === f.severity) {
      return record.tool;
    }
  }
  return undefined;
}

export function reportView(f: Finding) {
  const tool = observationTool(f);
  const reason = tool
    ? 'Output recorded. The conclusion and severity still require review.'
    : 'No matching execution record. Treat this as an unverified claim.';
  // Only publish known fields. Imported records may also contain invented
  // verification flags or tool transcripts outside the typed Finding shape.
  return {
    id: f.id, title: f.title, description: f.description, severity: f.severity,
    targetId: f.targetId, operatorId: f.operatorId, phase: f.phase,
    cvss: f.cvss, cve: f.cve, cwe: f.cwe, remediation: f.remediation,
    references: f.references, discoveredAt: f.discoveredAt, assertedSeverity: f.assertedSeverity,
    reviewStatus: tool ? 'observation' as const : 'unverified' as const,
    reviewReason: reason,
    toolName: tool ?? null,
    provenance: tool ? 'tool' as const : 'none' as const,
    verifyGate: { passed: false, provenance: tool ? 'tool' as const : 'none' as const,
      reasons: [reason], checkedAt: f.verifyGate?.checkedAt ?? 0 },
    evidence: tool ? f.evidence.filter(item => observationTool({ ...f, evidence: [item] }) === tool) : [],
  };
}
