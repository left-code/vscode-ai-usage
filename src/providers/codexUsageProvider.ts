import { ProviderUsage, UsageWindow } from '../models/usage';
import { CommandRunner } from '../services/commandRunner';
import { Logger } from '../services/logger';
import { clampPercent, remainingFromUsed } from '../utils/percentage';
import { parseIsoDate } from '../utils/time';
import { checkFreshness, isPlainObject, parseJsonObject, runUsageTool } from './cliTool';
import { ProviderError, UsageProvider } from './usageProvider';

const TOOL = 'codex-cli-usage';
const FIVE_HOURS = 5 * 3600;
const WEEK = 7 * 24 * 3600;
const TOLERANCE = 0.1;

function parseWindow(raw: unknown): { window: UsageWindow; seconds?: number } | undefined {
    if (!isPlainObject(raw)) {
        return undefined;
    }
    const usedPercent = clampPercent(typeof raw.pct === 'number' ? raw.pct : undefined);
    const resetsAt = parseIsoDate(raw.resets_at);
    if (usedPercent === undefined && !resetsAt) {
        return undefined;
    }
    const seconds =
        typeof raw.window_secs === 'number' && raw.window_secs > 0 ? raw.window_secs : undefined;
    return {
        window: { usedPercent, remainingPercent: remainingFromUsed(usedPercent), resetsAt },
        seconds,
    };
}

function isAbout(seconds: number, expected: number): boolean {
    return Math.abs(seconds - expected) / expected <= TOLERANCE;
}

/**
 * Parses `codex-cli-usage json` (schema_version 2).
 *
 * `primary`/`secondary` carry their duration in `window_secs`; a plan may report the weekly
 * window as `primary`, so the window is classified by duration and not by name. Only when the
 * duration is missing do we fall back to the tool's `5h`/`7d` aliases.
 */
export function parseCodexUsage(stdout: string, now: Date): ProviderUsage {
    const root = parseJsonObject(stdout, TOOL);
    const fetchedAt = checkFreshness(root, now, TOOL);

    let fiveHour: UsageWindow | undefined;
    let weekly: UsageWindow | undefined;

    for (const key of ['primary', 'secondary']) {
        const parsed = parseWindow(root[key]);
        if (!parsed) {
            continue;
        }
        if (parsed.seconds !== undefined) {
            if (isAbout(parsed.seconds, FIVE_HOURS)) {
                fiveHour ??= parsed.window;
            } else if (isAbout(parsed.seconds, WEEK)) {
                weekly ??= parsed.window;
            }
        }
    }

    fiveHour ??= parseWindow(root['5h'])?.window;
    weekly ??= parseWindow(root['7d'])?.window;

    if (!fiveHour && !weekly) {
        throw new ProviderError('no-data', `${TOOL} reported no 5-hour or weekly usage`);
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

export class CodexUsageProvider implements UsageProvider {
    readonly id = 'codex';
    readonly displayName = 'Codex';

    constructor(
        private readonly getCommand: () => string,
        private readonly runner: CommandRunner,
        private readonly logger: Logger,
        private readonly debug: () => boolean = () => false,
        private readonly now: () => Date = () => new Date(),
    ) {}

    getUsage(signal?: AbortSignal): Promise<ProviderUsage> {
        return runUsageTool(
            {
                toolName: TOOL,
                command: this.getCommand(),
                args: ['json'],
                parse: (stdout, now) => {
                    if (this.debug()) {
                        this.logger.debug(`${TOOL} raw output: ${stdout}`);
                    }
                    return parseCodexUsage(stdout, now);
                },
            },
            { runner: this.runner, logger: this.logger, now: this.now },
            signal,
        );
    }
}
