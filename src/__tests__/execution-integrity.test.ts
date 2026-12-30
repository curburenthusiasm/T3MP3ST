import { afterEach, describe, expect, it, vi } from 'vitest';
import { Arsenal, isToolAvailable, runSubprocess } from '../arsenal/index.js';
import { createAgentLoop } from '../agent/index.js';
import type { LLMBackbone } from '../llm/index.js';
import type { Task } from '../types/index.js';

afterEach(() => {
  delete process.env.T3MP3ST_TOOLS_IMAGE;
  delete process.env.T3MP3ST_CONTAINER_RUNTIME;
});

describe('execution integrity', () => {
  it('does not fall back to an installed host binary when the configured image is missing', async () => {
    process.env.T3MP3ST_TOOLS_IMAGE = 't3mp3st-nonexistent-image:never';
    process.env.T3MP3ST_CONTAINER_RUNTIME = 'podman';
    expect(await isToolAvailable('sh')).toBe(false);
    const result = await runSubprocess('sh', ['-c', 'printf HOST_EXECUTED']);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).not.toContain('HOST_EXECUTED');
  });

  it('reports only successful executions when a model claims it ran a tool', async () => {
    const llm = {
      getProvider: () => 'mock',
      chatWithTools: vi.fn().mockResolvedValue({ content: 'I ran nmap and found three ports.', model: 'mock' }),
    } as unknown as LLMBackbone;
    const task = { id: 't', missionId: 'm', name: 'Recon', description: 'Test', phase: 'reconnaissance', operatorType: 'recon', status: 'in_progress', priority: 5, dependencies: [], createdAt: Date.now() } as Task;
    const arsenal = new Arsenal();
    arsenal.register({ name: 'nmap_scan', description: 'Test tool', category: 'recon', parameters: [], handler: async () => ({ success: true, output: 'not called' }) });
    const result = await createAgentLoop(llm, arsenal).run(task, 'Test');
    expect(result.success).toBe(false);
    expect(result.summary).toContain('No tools successfully executed');
    expect(result.summary).not.toContain('I ran nmap');
    expect(result.steps.filter(step => step.type === 'tool_call')).toHaveLength(0);
  });
});
