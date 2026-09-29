import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ClaudeUsageProvider, parseClaudeUsage } from '../providers/claudeUsageProvider';
import { ProviderError } from '../providers/usageProvider';
import { nullLogger } from '../services/logger';
import { FakeRunner, NOW, fixture, ok } from './helpers';

function expectProviderError(fn: () => unknown, kind: string): void {
    assert.throws(fn, (error: unknown) => error instanceof ProviderError && error.kind === kind);
}

describe('Claude parser', () => {
    it('parses valid output', () => {
        const usage = parseClaudeUsage(fixture('claude-valid.json'), NOW);
        assert.equal(usage.fiveHour?.usedPercent, 0);
        assert.equal(usage.fiveHour?.remainingPercent, 100);
        assert.equal(usage.weekly?.usedPercent, 18);
        assert.equal(usage.weekly?.remainingPercent, 82);
        assert.equal(usage.error, undefined);
    });

    it('parses reset times', () => {
        const usage = parseClaudeUsage(fixture('claude-valid.json'), NOW);
        assert.equal(usage.fiveHour?.resetsAt?.toISOString(), '2026-09-29T16:30:00.397Z');
        assert.equal(usage.weekly?.resetsAt?.toISOString(), '2026-10-02T00:00:00.397Z');
    });

    it('accepts the legacy 5h key', () => {
        const legacy = JSON.stringify({
            updated_at: '2026-09-29T11:39:50+00:00',
            '5h': { pct: 9, resets_at: '2026-09-29T15:00:00+00:00' },
            '7d': { pct: 1 },
        });
        assert.equal(parseClaudeUsage(legacy, NOW).fiveHour?.usedPercent, 9);
    });

    it('survives missing values and invalid reset times', () => {
        const usage = parseClaudeUsage(fixture('claude-missing-values.json'), NOW);
        assert.equal(usage.fiveHour?.usedPercent, 33);
        assert.equal(usage.fiveHour?.resetsAt, undefined);
        assert.equal(usage.weekly, undefined);
        assert.match(usage.error ?? '', /weekly usage not reported/);
    });

    it('clamps out-of-range percentages', () => {
        const json = JSON.stringify({
            updated_at: '2026-09-29T11:39:50+00:00',
            session: { pct: 180 },
            '7d': { pct: -4 },
        });
        const usage = parseClaudeUsage(json, NOW);
        assert.equal(usage.fiveHour?.usedPercent, 100);
        assert.equal(usage.weekly?.usedPercent, 0);
    });

    it('rejects malformed output', () => {
        expectProviderError(() => parseClaudeUsage('<html>', NOW), 'parse');
        expectProviderError(() => parseClaudeUsage('42', NOW), 'parse');
        expectProviderError(() => parseClaudeUsage('{}', NOW), 'parse');
    });

    it('refuses the tool cache fallback (old updated_at, exit code 0)', () => {
        expectProviderError(
            () => parseClaudeUsage(fixture('claude-cached-stale.json'), NOW),
            'stale',
        );
    });

    it('reports the unavailable tombstone', () => {
        assert.throws(
            () => parseClaudeUsage(fixture('claude-unavailable.json'), NOW),
            (e: unknown) =>
                e instanceof ProviderError &&
                e.kind === 'unavailable' &&
                /organization OAuth disabled/.test(e.message),
        );
    });

    it('fails with no-data when no bucket is present', () => {
        const json = JSON.stringify({ updated_at: '2026-09-29T11:39:50+00:00', plan: 'pro' });
        expectProviderError(() => parseClaudeUsage(json, NOW), 'no-data');
    });
});

describe('Claude provider', () => {
    it('runs `<tool> json` and normalizes the result', async () => {
        const runner = new FakeRunner(() => ok(fixture('claude-valid.json')));
        const provider = new ClaudeUsageProvider(
            () => process.execPath,
            runner,
            nullLogger,
            () => false,
            () => NOW,
        );
        const usage = await provider.getUsage();
        assert.equal(usage.weekly?.usedPercent, 18);
        assert.deepEqual(runner.calls[0]?.args, ['json']);
    });

    it('reports a missing executable', async () => {
        const runner = new FakeRunner(() => ok('{}'));
        const provider = new ClaudeUsageProvider(
            () => 'no-such-ccusage-tool',
            runner,
            nullLogger,
            () => false,
            () => NOW,
        );
        await assert.rejects(
            provider.getUsage(),
            (e: unknown) => e instanceof ProviderError && e.kind === 'not-found',
        );
    });
});
