import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { promisify } from 'node:util';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const moduleDir = dirname(fileURLToPath(import.meta.url));

export interface ToolContainerMount {
  source: string;
  target?: string;
  readOnly?: boolean;
}

export interface ToolContainerStatus {
  configured: boolean;
  runtime: string | null;
  image: string | null;
  runtimeAvailable: boolean;
  imageAvailable: boolean;
  state: 'disabled' | 'runtime_missing' | 'image_missing' | 'ready' | 'probe_failed';
  error?: string;
  tools: Record<string, string>;
}

type RuntimeConfig = { runtime: 'podman' | 'docker'; image: string };
type ProbeBase = Omit<ToolContainerStatus, 'tools'>;

const commandPaths = new Map<string, string | null>();
const baseProbes = new Map<string, Promise<ProbeBase>>();

function runtimeConfig(): RuntimeConfig | null {
  const image = process.env.T3MP3ST_TOOLS_IMAGE?.trim();
  if (!image) return null;
  const rawRuntime = (process.env.T3MP3ST_CONTAINER_RUNTIME || 'podman').trim().toLowerCase();
  if (rawRuntime !== 'podman' && rawRuntime !== 'docker') return null;
  return { runtime: rawRuntime, image };
}

const configKey = (config: RuntimeConfig): string => `${config.runtime}\0${config.image}`;
const binaryKey = (config: RuntimeConfig, binary: string): string => `${configKey(config)}\0${binary}`;

async function probeBase(config: RuntimeConfig): Promise<ProbeBase> {
  const key = configKey(config);
  const cached = baseProbes.get(key);
  if (cached) return cached;

  const pending = (async (): Promise<ProbeBase> => {
    try {
      const probe = process.platform === 'win32' ? 'where' : 'which';
      await execFileAsync(probe, [config.runtime], { timeout: 3000 });
    } catch {
      return {
        configured: true, runtime: config.runtime, image: config.image,
        runtimeAvailable: false, imageAvailable: false, state: 'runtime_missing',
        error: `${config.runtime} executable was not found on the server PATH.`,
      };
    }

    try {
      await execFileAsync(config.runtime, ['image', 'inspect', config.image], { timeout: 10000, maxBuffer: 1024 * 1024 });
    } catch (error) {
      const detail = String((error as { stderr?: string; message?: string }).stderr || (error as Error).message || error).trim();
      return {
        configured: true, runtime: config.runtime, image: config.image,
        runtimeAvailable: true, imageAvailable: false, state: 'image_missing',
        error: detail.slice(0, 400) || `Image ${config.image} is not loaded locally.`,
      };
    }

    return { configured: true, runtime: config.runtime, image: config.image, runtimeAvailable: true, imageAvailable: true, state: 'ready' };
  })();
  baseProbes.set(key, pending);
  return pending;
}

function safeBinary(binary: string): boolean {
  return /^[A-Za-z0-9_.+-]+$/.test(binary);
}

/** Probe many binaries in one short-lived, network-disabled container. */
export async function inspectToolContainer(binaries: string[] = []): Promise<ToolContainerStatus> {
  const config = runtimeConfig();
  if (!config) {
    return {
      configured: false, runtime: null, image: null, runtimeAvailable: false,
      imageAvailable: false, state: 'disabled', tools: {},
      ...(process.env.T3MP3ST_TOOLS_IMAGE ? { error: 'T3MP3ST_CONTAINER_RUNTIME must be podman or docker.' } : {}),
    };
  }

  const base = await probeBase(config);
  const tools: Record<string, string> = {};
  if (base.state !== 'ready') return { ...base, tools };

  const unique = [...new Set(binaries.filter(safeBinary))];
  const missingFromCache = unique.filter(binary => !commandPaths.has(binaryKey(config, binary)));
  if (missingFromCache.length) {
    try {
      const script = 'for tool in "$@"; do path=$(command -v "$tool" 2>/dev/null || true); if [ -n "$path" ]; then printf "%s\\t%s\\n" "$tool" "$path"; fi; done';
      const args = [
        'run', '--rm', '--pull=never', '--platform', 'linux/amd64', '--network=none',
        '--entrypoint', '/bin/sh', config.image, '-c', script, 'probe', ...missingFromCache,
      ];
      const result = await execFileAsync(config.runtime, args, { timeout: 30000, maxBuffer: 1024 * 1024 });
      const found = new Map<string, string>();
      for (const line of String(result.stdout || '').split(/\r?\n/)) {
        const tab = line.indexOf('\t');
        if (tab > 0) found.set(line.slice(0, tab), line.slice(tab + 1));
      }
      for (const binary of missingFromCache) commandPaths.set(binaryKey(config, binary), found.get(binary) ?? null);
    } catch (error) {
      const detail = String((error as { stderr?: string; message?: string }).stderr || (error as Error).message || error).trim();
      for (const binary of missingFromCache) commandPaths.set(binaryKey(config, binary), null);
      return {
        ...base, state: 'probe_failed', error: detail.slice(0, 400) || 'Could not inspect tools in the configured image.', tools,
      };
    }
  }

  for (const binary of unique) {
    const path = commandPaths.get(binaryKey(config, binary));
    if (path) tools[binary] = path;
  }
  return { ...base, tools };
}

export async function containerToolPath(binary: string): Promise<string | null> {
  if (!safeBinary(binary)) return null;
  const config = runtimeConfig();
  if (!config) return null;
  const cached = commandPaths.get(binaryKey(config, binary));
  if (cached !== undefined) return cached;
  const status = await inspectToolContainer([binary]);
  return status.tools[binary] ?? null;
}

function localTargetAlias(value: string): string {
  if (/^(localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i.test(value)) return 'host.containers.internal';
  try {
    const url = new URL(value);
    if (/^(localhost|127(?:\.\d{1,3}){3}|::1)$/i.test(url.hostname)) {
      url.hostname = 'host.containers.internal';
      return url.toString();
    }
  } catch { /* not a URL; leave non-target arguments untouched */ }
  return value;
}

/** Run a fixed adapter binary with argv (never a shell) inside the configured tools image. */
export async function runToolInContainer(
  binary: string,
  args: string[],
  options?: { timeout?: number; maxOutput?: number; mounts?: ToolContainerMount[] },
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const config = runtimeConfig();
  if (!config) throw new Error('Kali tools image is not configured (set T3MP3ST_TOOLS_IMAGE).');
  const path = await containerToolPath(binary);
  if (!path) throw new Error(`${binary} is not present in ${config.image}.`);

  const network = process.env.T3MP3ST_TOOLS_NETWORK === 'host' ? 'host' : 'bridge';
  const runtimeArgs = [
    'run', '--rm', '--pull=never', '--platform', 'linux/amd64', `--network=${network}`, '--workdir=/work',
  ];
  if (network === 'bridge') runtimeArgs.push('--add-host=host.containers.internal:host-gateway');
  const mounts = new Map<string, ToolContainerMount>();
  const dataRoot = resolve(process.env.T3MP3ST_DATA_DIR || resolve(moduleDir, '../../data'));
  if (existsSync(dataRoot)) mounts.set(dataRoot, { source: dataRoot, target: dataRoot, readOnly: true });
  const artifactRoot = process.env.T3MP3ST_ARTIFACTS_DIR?.trim();
  if (artifactRoot && existsSync(artifactRoot)) {
    const resolved = realpathSync(artifactRoot);
    mounts.set(resolved, { source: resolved, target: resolved, readOnly: true });
  }
  for (const configuredList of [process.env.T3MP3ST_WORDLIST, process.env.T3MP3ST_PASSWORD_WORDLIST]) {
    if (!configuredList || !existsSync(configuredList)) continue;
    const resolved = realpathSync(configuredList);
    mounts.set(resolved, { source: resolved, target: resolved, readOnly: true });
  }
  for (const mount of options?.mounts || []) {
    const source = resolve(mount.source);
    if (!existsSync(source)) throw new Error(`Container mount source does not exist: ${source}`);
    mounts.set(source, { ...mount, source, target: mount.target ? resolve(mount.target) : source });
  }
  for (const mount of mounts.values()) {
    runtimeArgs.push('--volume', `${mount.source}:${mount.target || mount.source}${mount.readOnly ? ':ro' : ':rw'}`);
  }

  runtimeArgs.push('--entrypoint', path, config.image, ...(network === 'bridge' ? args.map(localTargetAlias) : args));
  try {
    const result = await execFileAsync(config.runtime, runtimeArgs, {
      timeout: options?.timeout ?? 60000,
      maxBuffer: options?.maxOutput ?? 1024 * 1024,
    });
    return { stdout: String(result.stdout || ''), stderr: String(result.stderr || ''), exitCode: 0 };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; code?: number; killed?: boolean; message?: string };
    return {
      stdout: String(err.stdout || ''),
      stderr: err.killed ? 'Process killed (timeout)' : String(err.stderr || err.message || error),
      exitCode: err.killed ? -1 : (typeof err.code === 'number' ? err.code : 1),
    };
  }
}
