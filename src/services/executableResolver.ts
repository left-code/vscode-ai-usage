import * as fs from 'node:fs';
import * as path from 'node:path';

export interface ResolveOptions {
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform;
    isFile?: (candidate: string) => boolean;
}

export type ResolveResult =
    | { found: true; path: string }
    | { found: false; reason: 'not-found' | 'invalid'; message: string };

function defaultIsFile(candidate: string): boolean {
    try {
        return fs.statSync(candidate).isFile();
    } catch {
        return false;
    }
}

/**
 * Windows can only spawn real executables directly; `.cmd`/`.bat` wrappers would need a shell,
 * which we deliberately never use.
 */
const WINDOWS_EXTENSIONS = ['.exe', '.com'];

function candidatesFor(base: string, platform: NodeJS.Platform): string[] {
    if (platform !== 'win32') {
        return [base];
    }
    const ext = path.win32.extname(base).toLowerCase();
    return WINDOWS_EXTENSIONS.includes(ext) ? [base] : WINDOWS_EXTENSIONS.map((e) => base + e);
}

/**
 * Resolves a configured command: either an absolute path, or a bare name looked up on `PATH`.
 * No other directories are searched.
 */
export function resolveExecutable(command: string, options: ResolveOptions = {}): ResolveResult {
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    const isFile = options.isFile ?? defaultIsFile;
    const pathApi = platform === 'win32' ? path.win32 : path.posix;
    const trimmed = command.trim();

    if (trimmed === '') {
        return { found: false, reason: 'invalid', message: 'No command configured' };
    }

    const hasSeparator = /[\\/]/.test(trimmed);
    if (hasSeparator) {
        if (!pathApi.isAbsolute(trimmed)) {
            return {
                found: false,
                reason: 'invalid',
                message: `"${trimmed}" must be an absolute path or a bare command name`,
            };
        }
        const match = candidatesFor(trimmed, platform).find(isFile);
        return match
            ? { found: true, path: match }
            : { found: false, reason: 'not-found', message: `${trimmed} does not exist` };
    }

    const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
    const dirs = (env[pathKey] ?? '')
        .split(pathApi.delimiter)
        .map((d) => d.replace(/^"(.*)"$/, '$1'))
        .filter((d) => d !== '' && pathApi.isAbsolute(d));

    for (const dir of dirs) {
        const match = candidatesFor(pathApi.join(dir, trimmed), platform).find(isFile);
        if (match) {
            return { found: true, path: match };
        }
    }
    return { found: false, reason: 'not-found', message: `${trimmed} was not found on PATH` };
}
