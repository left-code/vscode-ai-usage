import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CodexUsageProvider, parseCodexUsage } from '../providers/codexUsageProvider';
import { ProviderError } from '../providers/usageProvider';
import { CommandError } from '../services/commandRunner';
import { nullLogger } from '../services/logger';
import { FakeRunner, NOW, fixture, ok } from './helpers';

function expectProviderError(fn: () => unknown, kind: string): void {
    assert.throws(fn, (error: unknown) => error instanceof ProviderError && error.kind === kind);
}

describe('Codex parser', () => {
    it('parses valid output', () => {
        const usage = parseCodexUsage(fixture('codex-valid.json'), NOW);
        assert.equal(usage.fiveHour?.usedPercent, 75);
        assert.equal(usage.fiveHour?.remainingPercent, 25);
        assert.equal(usage.weekly?.usedPercent, 19);
        assert.equal(usage.weekly?.remainingPercent, 81);
        assert.equal(usage.error, undefined);
        assert.equal(usage.fetchedAt.toISOString(), '2026-09-29T11:39:42.383Z');
    });

    it('parses reset times', () => {
        const usage = parseCodexUsage(fixture('codex-valid.json'), NOW);
        assert.equal(usage.fiveHour?.resetsAt?.toISOString(), '2026-09-29T14:16:28.000Z');
        assert.equal(usage.weekly?.resetsAt?.toISOString(), '2026-10-05T09:47:23.000Z');
    });

    it('classifies windows by duration, so a weekly-only plan has no 5h window', () => {
        const usage = parseCodexUsage(fixture('codex-weekly-only.json'), NOW);
        assert.equal(usage.fiveHour, undefined);
        assert.equal(usage.weekly?.usedPercent, 40);
        assert.match(usage.error ?? '', /5-hour usage not reported/);
    });

    it('survives missing values and invalid reset times', () => {
        const usage = parseCodexUsage(fixture('codex-missing-values.json'), NOW);
        assert.equal(usage.fiveHour?.usedPercent, 12);
        assert.equal(usage.fiveHour?.resetsAt, undefined);
        assert.equal(usage.weekly, undefined);
        assert.match(usage.error ?? '', /weekly usage not reported/);
    });

    it('clamps out-of-range percentages', () => {
        const usage = parseCodexUsage(fixture('codex-out-of-range.json'), NOW);
        assert.equal(usage.fiveHour?.usedPercent, 100);
        assert.equal(usage.weekly?.usedPercent, 0);
    });

    it('fails with no-data when no window is present', () => {
        expectProviderError(
            () => parseCodexUsage(fixture('codex-no-windows.json'), NOW),
            'no-data',
        );
    });

    it('rejects malformed output', () => {
        expectProviderError(() => parseCodexUsage('not json {', NOW), 'parse');
        expectProviderError(() => parseCodexUsage('', NOW), 'parse');
        expectProviderError(() => parseCodexUsage('[1,2]', NOW), 'parse');
        expectProviderError(() => parseCodexUsage('null', NOW), 'parse');
    });

    it('rejects output whose freshness cannot be verified or is old', () => {
        expectProviderError(() => parseCodexUsage('{"primary":{"pct":1}}', NOW), 'parse');
        const old = JSON.parse(fixture('codex-valid.json'));
        old.updated_at = '2026-09-29T09:00:00+00:00';
        expectProviderError(() => parseCodexUsage(JSON.stringify(old), NOW), 'stale');
    });
});

describe('Codex provider', () => {
    const provider = (runner: FakeRunner, command = process.execPath) =>
        new CodexUsageProvider(
            () => command,
            runner,
            nullLogger,
            () => false,
            () => NOW,
        );

    it('runs `<tool> json` with direct arguments', async () => {
        const runner = new FakeRunner(() => ok(fixture('codex-valid.json')));
        const usage = await provider(runner).getUsage();
        assert.equal(usage.fiveHour?.usedPercent, 75);
        assert.deepEqual(runner.calls[0]?.args, ['json']);
    });

    it('reports a missing executable without running anything', async () => {
        const runner = new FakeRunner(() => ok('{}'));
        await assert.rejects(
            provider(runner, 'definitely-not-installed-codex-usage').getUsage(),
            (e: unknown) => e instanceof ProviderError && e.kind === 'not-found',
        );
        assert.equal(runner.calls.length, 0);
    });

    it('maps a non-zero exit with an auth message to an auth error', async () => {
        const runner = new FakeRunner(() => ({
            stdout: '',
            stderr: 'Error: Authentication refresh failed. Run codex login again.\n',
            exitCode: 1,
            durationMs: 1,
        }));
        await assert.rejects(
            provider(runner).getUsage(),
            (e: unknown) => e instanceof ProviderError && e.kind === 'auth',
        );
    });

    it('maps a hung tool to a timeout error', async () => {
        const runner = new FakeRunner(() => {
            throw new CommandError('timeout', 'Timed out after 60000 ms');
        });
        await assert.rejects(
            provider(runner).getUsage(),
            (e: unknown) => e instanceof ProviderError && e.kind === 'timeout',
        );
    });

    it('does not leak credentials from stderr', async () => {
        const runner = new FakeRunner(() => ({
            stdout: '',
            stderr: 'boom Authorization: Bearer abc.def.ghi-secret failed\n',
            exitCode: 2,
            durationMs: 1,
        }));
        await assert.rejects(provider(runner).getUsage(), (e: unknown) => {
            const message = e instanceof ProviderError ? e.message : 'not a ProviderError';
            assert.doesNotMatch(message, /abc\.def\.ghi-secret/);
            assert.ok(e instanceof ProviderError);
            return true;
        });
    });
});
