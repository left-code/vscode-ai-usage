import { ProviderUsage, UsageWindow } from '../models/usage';
import { CommandRunner } from '../services/commandRunner';
import { Logger } from '../services/logger';
import { clampPercent, remainingFromUsed } from '../utils/percentage';
import { parseIsoDate } from '../utils/time';
import { checkFreshness, isPlainObject, parseJsonObject, runUsageTool } from './cliTool';
import { ProviderError, UsageProvider } from './usageProvider';
import { buildUsage, isUsageV1, parseUsageV1, usageV1FailureFromStdout } from './usageV1';

const TOOL = 'ccusage';

function parseBucket(raw: unknown): UsageWindow | undefined {
    if (!isPlainObject(raw)) {
        return undefined;
    }
    const usedPercent = clampPercent(typeof raw.pct === 'number' ? raw.pct : undefined);
    const resetsAt = parseIsoDate(raw.resets_at);
    if (usedPercent === undefined && !resetsAt) {
        return undefined;
    }
    return { usedPercent, remainingPercent: remainingFromUsed(usedPercent), resetsAt };
}

/**
 * Parses `ccusage json` (the Python Claude Code usage monitor): the shared usage-v1 document
 * (0.5.x and later), or the legacy format of older versions.
 *
 * Legacy: the 5-hour window is reported as `session` (older versions: `5h`), the weekly all-models
 * window as `7d`. Per-model weekly buckets (`7d_opus`, ...) and `extra_usage` are ignored.
 *
 * Important: on a failed fetch this tool silently prints its last cached file with exit code 0
 * and an old `updated_at`, so freshness is verified here instead of trusting the exit code.
 */
export function parseClaudeUsage(stdout: string, now: Date): ProviderUsage {
    const root = parseJsonObject(stdout, TOOL);
    if (isUsageV1(root)) {
        return parseUsageV1(root, now, TOOL);
    }

    if (root.status === 'unavailable') {
        const info = isPlainObject(root.unavailable) ? root.unavailable : {};
        const hint = [info.hint, info.message].find(
            (v): v is string => typeof v === 'string' && v !== '',
        );
        throw new ProviderError(
            'unavailable',
            `Claude usage unavailable: ${hint ?? 'unknown reason'}`,
        );
    }

    const fetchedAt = checkFreshness(root, now, TOOL);

    const fiveHour = parseBucket(root.session) ?? parseBucket(root['5h']);
    const weekly = parseBucket(root['7d']);

    return buildUsage(fiveHour, weekly, fetchedAt, TOOL);
}

export class ClaudeUsageProvider implements UsageProvider {
    readonly id = 'claude';
    readonly displayName = 'Claude';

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
                    return parseClaudeUsage(stdout, now);
                },
                parseFailure: (stdout) => usageV1FailureFromStdout(stdout, TOOL),
            },
            { runner: this.runner, logger: this.logger, now: this.now },
            signal,
        );
    }
}
