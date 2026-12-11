import { ProviderUsage, UsageWindow } from '../models/usage';
import { sanitizeToolOutput } from '../services/logger';
import { clampPercent, remainingFromUsed } from '../utils/percentage';
import { parseIsoDate } from '../utils/time';
import { AUTH_PATTERN, checkFreshness, isPlainObject } from './cliTool';
import { ProviderError } from './usageProvider';

export const USAGE_V1_SCHEMA = 'usage-v1';

export const FIVE_HOURS_SECS = 5 * 3600;
export const WEEK_SECS = 7 * 24 * 3600;
const TOLERANCE = 0.1;

/** True when `seconds` is within 10 % of `expected`. */
export function isAbout(seconds: number, expected: number): boolean {
    return Math.abs(seconds - expected) / expected <= TOLERANCE;
}

export function isUsageV1(root: Record<string, unknown>): boolean {
    return root.schema === USAGE_V1_SCHEMA;
}

/**
 * The error a usage-v1 document carries when it holds no live data (`status` other than `live`).
 * Returns `undefined` for a live document.
 */
export function usageV1StatusError(
    root: Record<string, unknown>,
    toolName: string,
): ProviderError | undefined {
    const status = typeof root.status === 'string' ? root.status : undefined;
    if (status === 'live') {
        return undefined;
    }
    const detail =
        typeof root.error === 'string' && root.error.trim() !== ''
            ? sanitizeToolOutput(root.error)
            : `status ${status ?? 'missing'}`;
    const kind = AUTH_PATTERN.test(detail)
        ? 'auth'
        : status === 'unavailable'
          ? 'unavailable'
          : 'stale';
    return new ProviderError(kind, `${toolName}: ${detail}`);
}

/** Collects the "x usage not reported" note shared by every parser. */
export function buildUsage(
    fiveHour: UsageWindow | undefined,
    weekly: UsageWindow | undefined,
    fetchedAt: Date,
    toolName: string,
): ProviderUsage {
    if (!fiveHour && !weekly) {
        throw new ProviderError('no-data', `${toolName} reported no 5-hour or weekly usage`);
    }
    const missing: string[] = [];
    if (fiveHour?.usedPercent === undefined) {
        missing.push('5-hour');
    }
    if (weekly?.usedPercent === undefined) {
        missing.push('weekly');
    }
    return {
        fiveHour,
        weekly,
        fetchedAt,
        error: missing.length ? `${missing.join(' and ')} usage not reported` : undefined,
    };
}

/**
 * Parses the `usage-v1` document that `codex-cli-usage json` and `ccusage json` print since
 * 0.5.x:
 *
 * ```json
 * { "schema": "usage-v1", "status": "live", "error": null, "retrieved_at": "…",
 *   "windows": [{ "name": "5-hour", "seconds": 18000, "scope": null,
 *                 "used_pct": 5, "resets_at": "…" }, …] }
 * ```
 *
 * Only `status: "live"` is accepted; anything else is reported with the document's `error`.
 * Windows are classified by `seconds` (a plan may lack the 5-hour window), with `name` as the
 * fallback. Scoped windows (per-model limits) are ignored.
 */
export function parseUsageV1(
    root: Record<string, unknown>,
    now: Date,
    toolName: string,
): ProviderUsage {
    const statusError = usageV1StatusError(root, toolName);
    if (statusError) {
        throw statusError;
    }
    const fetchedAt = checkFreshness(root, now, toolName, 'retrieved_at');

    let fiveHour: UsageWindow | undefined;
    let weekly: UsageWindow | undefined;

    const windows = Array.isArray(root.windows) ? root.windows : [];
    for (const raw of windows) {
        if (!isPlainObject(raw) || (raw.scope !== null && raw.scope !== undefined)) {
            continue;
        }
        const usedPercent = clampPercent(
            typeof raw.used_pct === 'number' ? raw.used_pct : undefined,
        );
        const resetsAt = parseIsoDate(raw.resets_at);
        if (usedPercent === undefined && !resetsAt) {
            continue;
        }
        const window: UsageWindow = {
            usedPercent,
            remainingPercent: remainingFromUsed(usedPercent),
            resetsAt,
        };
        const seconds =
            typeof raw.seconds === 'number' && raw.seconds > 0 ? raw.seconds : undefined;
        const isFiveHour =
            seconds !== undefined ? isAbout(seconds, FIVE_HOURS_SECS) : raw.name === '5-hour';
        const isWeekly =
            seconds !== undefined ? isAbout(seconds, WEEK_SECS) : raw.name === 'weekly';
        if (isFiveHour) {
            fiveHour ??= window;
        } else if (isWeekly) {
            weekly ??= window;
        }
    }

    return buildUsage(fiveHour, weekly, fetchedAt, toolName);
}

/**
 * `parseFailure` hook for {@link runUsageTool}: on a failed exit both tools still print a
 * usage-v1 document whose `error` explains why.
 */
export function usageV1FailureFromStdout(
    stdout: string,
    toolName: string,
): ProviderError | undefined {
    let parsed: unknown;
    try {
        parsed = JSON.parse(stdout);
    } catch {
        return undefined;
    }
    if (!isPlainObject(parsed) || !isUsageV1(parsed)) {
        return undefined;
    }
    return usageV1StatusError(parsed, toolName);
}
