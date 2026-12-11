import { ProviderUsage } from '../models/usage';
import { CommandError, CommandRunner } from '../services/commandRunner';
import { resolveExecutable } from '../services/executableResolver';
import { Logger, sanitizeToolOutput } from '../services/logger';
import { parseIsoDate } from '../utils/time';
import { ProviderError } from './usageProvider';

/**
 * The tools return their own `updated_at`. Live fetches are stamped "now", so anything older than
 * this was served from the tool's cache after a failed fetch and must not be shown as current.
 */
export const MAX_TOOL_DATA_AGE_MS = 2 * 60_000;

/** Tolerated clock skew for `updated_at` values slightly in the future. */
const FUTURE_SKEW_MS = 5 * 60_000;

const TOOL_TIMEOUT_MS = 60_000;

export interface CliToolSpec {
    /** Human name used in messages, e.g. `codex-cli-usage`. */
    toolName: string;
    /** Configured command (bare name or absolute path). */
    command: string;
    /** Always `['json']` for the supported tools; direct arguments, never a shell string. */
    args: readonly string[];
    parse(stdout: string, now: Date): ProviderUsage;
    /**
     * Optional: turns stdout of a failed run (non-zero exit) into a specific error, for tools that
     * still print a structured document when they fail. Returning `undefined` falls back to the
     * generic exit-code handling.
     */
    parseFailure?(stdout: string): ProviderError | undefined;
}

interface Deps {
    runner: CommandRunner;
    logger: Logger;
    now?: () => Date;
    env?: NodeJS.ProcessEnv;
}

export const AUTH_PATTERN = /log ?in|auth|credential|token|sign(ed)? ?in/i;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates the tool's fetch timestamp (`updated_at` in the legacy formats, `retrieved_at` in
 * usage-v1). Missing/invalid values are rejected because freshness could not be verified.
 */
export function checkFreshness(
    root: Record<string, unknown>,
    now: Date,
    toolName: string,
    field = 'updated_at',
): Date {
    const updatedAt = parseIsoDate(root[field]);
    if (!updatedAt) {
        throw new ProviderError(
            'parse',
            `${toolName} output has no valid ${field}, so its freshness cannot be verified`,
        );
    }
    const age = now.getTime() - updatedAt.getTime();
    if (age > MAX_TOOL_DATA_AGE_MS) {
        const minutes = Math.round(age / 60_000);
        throw new ProviderError(
            'stale',
            `${toolName} returned cached data from ${minutes} min ago (live fetch failed)`,
        );
    }
    if (age < -FUTURE_SKEW_MS) {
        throw new ProviderError('parse', `${toolName} reported a timestamp in the future`);
    }
    return updatedAt;
}

export function parseJsonObject(stdout: string, toolName: string): Record<string, unknown> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stdout);
    } catch {
        throw new ProviderError('parse', `${toolName} did not return valid JSON`);
    }
    if (!isPlainObject(parsed)) {
        throw new ProviderError('parse', `${toolName} returned unexpected JSON (not an object)`);
    }
    return parsed;
}

/** Locates the tool, runs it, and hands stdout to the parser. All failures become ProviderErrors. */
export async function runUsageTool(
    spec: CliToolSpec,
    deps: Deps,
    signal?: AbortSignal,
): Promise<ProviderUsage> {
    const { logger } = deps;
    const now = deps.now ?? (() => new Date());

    const resolved = resolveExecutable(spec.command, { env: deps.env });
    if (!resolved.found) {
        throw new ProviderError(
            'not-found',
            resolved.reason === 'not-found'
                ? `${spec.toolName} was not found (${resolved.message})`
                : resolved.message,
        );
    }

    let result;
    try {
        result = await deps.runner.run(resolved.path, spec.args, {
            timeoutMs: TOOL_TIMEOUT_MS,
            signal,
            env: { ...(deps.env ?? process.env), PYTHONUTF8: '1' },
        });
    } catch (error) {
        if (error instanceof CommandError) {
            logger.warn(`${spec.toolName}: ${error.kind}: ${error.message}`);
            switch (error.kind) {
                case 'timeout':
                    throw new ProviderError(
                        'timeout',
                        `${spec.toolName} did not respond within ${TOOL_TIMEOUT_MS / 1000} s`,
                    );
                case 'aborted':
                    throw new ProviderError('cancelled', 'Refresh cancelled');
                case 'not-found':
                    throw new ProviderError('not-found', `${spec.toolName} was not found`);
                default:
                    throw new ProviderError('exit', `${spec.toolName}: ${error.message}`);
            }
        }
        throw error;
    }

    if (result.exitCode !== 0) {
        const structured = spec.parseFailure?.(result.stdout);
        if (structured) {
            logger.warn(
                `${spec.toolName} exited with code ${result.exitCode}: ${structured.message}`,
            );
            throw structured;
        }
        const detail = sanitizeToolOutput(result.stderr) || sanitizeToolOutput(result.stdout);
        logger.warn(`${spec.toolName} exited with code ${result.exitCode}: ${detail}`);
        const kind = AUTH_PATTERN.test(detail) ? 'auth' : 'exit';
        throw new ProviderError(
            kind,
            detail
                ? `${spec.toolName} failed: ${detail}`
                : `${spec.toolName} exited with code ${result.exitCode}`,
        );
    }

    try {
        const usage = spec.parse(result.stdout, now());
        logger.info(`${spec.toolName}: ok in ${result.durationMs} ms`);
        return usage;
    } catch (error) {
        if (error instanceof ProviderError) {
            logger.warn(`${spec.toolName}: ${error.kind}: ${error.message}`);
        }
        throw error;
    }
}
