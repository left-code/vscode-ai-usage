import { ProviderUsage, UsageWindow } from '../models/usage';
import { CommandRunner } from '../services/commandRunner';
import { Logger } from '../services/logger';
import { clampPercent, remainingFromUsed } from '../utils/percentage';
import { parseIsoDate } from '../utils/time';
import { checkFreshness, isPlainObject, parseJsonObject, runUsageTool } from './cliTool';
import { UsageProvider } from './usageProvider';
import {
    FIVE_HOURS_SECS,
    WEEK_SECS,
    buildUsage,
    isAbout,
    isUsageV1,
    parseUsageV1,
    usageV1FailureFromStdout,
} from './usageV1';

const TOOL = 'codex-cli-usage';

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

/**
 * Parses `codex-cli-usage json`: the shared usage-v1 document (0.5.x and later), or the legacy
 * `schema_version: 2` format of older versions.
 *
 * Legacy:
 * `primary`/`secondary` carry their duration in `window_secs`; a plan may report the weekly
 * window as `primary`, so the window is classified by duration and not by name. Only when the
 * duration is missing do we fall back to the tool's `5h`/`7d` aliases.
 */
export function parseCodexUsage(stdout: string, now: Date): ProviderUsage {
    const root = parseJsonObject(stdout, TOOL);
    if (isUsageV1(root)) {
        return parseUsageV1(root, now, TOOL);
    }
    const fetchedAt = checkFreshness(root, now, TOOL);

    let fiveHour: UsageWindow | undefined;
    let weekly: UsageWindow | undefined;

    for (const key of ['primary', 'secondary']) {
        const parsed = parseWindow(root[key]);
        if (!parsed) {
            continue;
        }
        if (parsed.seconds !== undefined) {
            if (isAbout(parsed.seconds, FIVE_HOURS_SECS)) {
                fiveHour ??= parsed.window;
            } else if (isAbout(parsed.seconds, WEEK_SECS)) {
                weekly ??= parsed.window;
            }
        }
    }

    fiveHour ??= parseWindow(root['5h'])?.window;
    weekly ??= parseWindow(root['7d'])?.window;

    return buildUsage(fiveHour, weekly, fetchedAt, TOOL);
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
                parseFailure: (stdout) => usageV1FailureFromStdout(stdout, TOOL),
            },
            { runner: this.runner, logger: this.logger, now: this.now },
            signal,
        );
    }
}
