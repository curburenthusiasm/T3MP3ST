/** A KEV record describes public exploitation, never the patch state of an asset. */
import type { CustomTool } from '../types/index.js';

const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const TTL_MS = 24 * 60 * 60 * 1000;

let cache: { at: number; items: { cve: string; product: string; vendor: string; due: string; name: string }[] } | null = null;

async function loadKev(): Promise<typeof cache> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  try {
    const res = await fetch(KEV_URL, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const json = (await res.json()) as { vulnerabilities?: { cveID: string; vendorProject: string; product: string; dueDate: string; vulnerabilityName: string }[] };
    const items = (json.vulnerabilities ?? []).map((v) => ({
      cve: v.cveID,
      vendor: String(v.vendorProject ?? ''),
      product: String(v.product ?? ''),
      due: String(v.dueDate ?? ''),
      name: String(v.vulnerabilityName ?? ''),
    }));
    if (!items.length) return null;
    cache = { at: Date.now(), items };
    return cache;
  } catch {
    return null; // Never treat a failed refresh as current evidence.
  }
}

// Preserve punctuation such as the plus signs in C++. Never match on vendor alone.
function label(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, ' ').trim();
}

export const kevCheckTool: CustomTool = {
  name: 'kev_check',
  description: 'CISA KEV reference only. Match product or vendor:product labels exactly. Never establishes asset exposure.',
  category: 'vuln',
  parameters: [
    { name: 'software', type: 'string', description: 'Software to look up, exact product or vendor:product, e.g. microsoft:sql_server', required: true },
  ],
  handler: async (context) => {
    const query = String(context.parameters.software || '').trim().toLowerCase();
    if (!query) return { success: false, error: 'kev_check: software required' };
    const parts = query.split(':').map(label);
    if (parts.length > 2 || parts.some(part => !part)) {
      return { success: false, error: 'kev_check: expected product or vendor:product' };
    }
    const [vendor, product] = parts.length === 2 ? parts : [undefined, parts[0]];
    const kev = await loadKev();
    if (!kev) {
      return { success: false, error: 'kev_check: CISA KEV catalog unavailable (network or parse error)' };
    }
    const matches = kev.items.filter(item =>
      label(item.product) === product && (vendor === undefined || label(item.vendor) === vendor)
    );
    const shown = matches.slice(0, 10);
    const summary = matches.length === 0
      ? 'No exact catalog label match. Other labels may exist. Patch status unknown.'
      : `Showing ${shown.length} of ${matches.length} catalog matches. Verify the asset, version and update history.`;
    const lines = shown.map(h => `  ${h.cve} | ${h.vendor}:${h.product} | ${h.name.slice(0, 80)}`);
    return {
      success: true,
      output: [`kev_check "${query}" (reference only, asset applicability unverified)`, summary, ...lines].join('\n'),
      findings: [],
    };
  },
};
