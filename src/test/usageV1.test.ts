import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ClaudeUsageProvider, parseClaudeUsage } from '../providers/claudeUsageProvider';
import { CodexUsageProvider, parseCodexUsage } from '../providers/codexUsageProvider';
import { ProviderError } from '../providers/usageProvider';
import { nullLogger } from '../services/logger';
import { FakeRunner, NOW, fixture } from './helpers';

function expectProviderError(fn: () => unknown, kind: string, message?: RegExp): void {
    assert.throws(
        fn,
        (error: unknown) =>
            error instanceof ProviderError &&
            error.kind === kind &&
            (message === undefined || message.test(error.message)),
    );
}

function doc(overrides: Record<string, unknown>): string {
    return JSON.stringify({
        schema: 'usage-v1',
        status: 'live',
        error: null,
        retrieved_at: '2026-09-29T11:39:50+00:00',
        windows: [],
        ...overrides,
    });
}

describe('usage-v1 parser', () => {
    it('parses ccusage output and ignores scoped (per-model) windows', () => {
        const usage = parseClaudeUsage(fixture('claude-v1-valid.json'), NOW);
        assert.equal(usage.fiveHour?.usedPercent, 5);
        assert.equal(usage.fiveHour?.remainingPercent, 95);
        assert.equal(usage.weekly?.usedPercent, 18);
        assert.equal(usage.weekly?.resetsAt?.toISOString(), '2026-10-02T00:00:00.397Z');
        assert.equal(usage.fetchedAt.toISOString(), '2026-09-29T11:39:43.000Z');
        assert.equal(usage.error, undefined);
    });

    it('parses codex-cli-usage output regardless of window order', () => {
        const usage = parseCodexUsage(fixture('codex-v1-valid.json'), NOW);
        assert.equal(usage.fiveHour?.usedPercent, 75);
        assert.equal(usage.fiveHour?.resetsAt?.toISOString(), '2026-09-29T14:16:28.000Z');
        assert.equal(usage.weekly?.usedPercent, 19);
        assert.equal(usage.error, undefined);
    });

    it('classifies by seconds, falling back to the window name', () => {
        const usage = parseCodexUsage(
            doc({
                windows: [
                    { name: '5-hour', seconds: 604800, scope: null, used_pct: 40 },
                    { name: '5-hour', scope: null, used_pct: 7 },
                ],
            }),
            NOW,
        );
        assert.equal(usage.weekly?.usedPercent, 40);
        assert.equal(usage.fiveHour?.usedPercent, 7);
    });

    it('clamps percentages and reports a missing window', () => {
        const usage = parseClaudeUsage(
            doc({ windows: [{ name: 'weekly', seconds: 604800, scope: null, used_pct: 130 }] }),
            NOW,
        );
        assert.equal(usage.weekly?.usedPercent, 100);
        assert.equal(usage.fiveHour, undefined);
        assert.match(usage.error ?? '', /5-hour usage not reported/);
    });

    it('fails with no-data when there are no usable windows', () => {
        expectProviderError(() => parseClaudeUsage(doc({}), NOW), 'no-data');
        expectProviderError(() => parseClaudeUsage(doc({ windows: 'x' }), NOW), 'no-data');
    });

    it('checks freshness against retrieved_at', () => {
        expectProviderError(
            () => parseCodexUsage(doc({ retrieved_at: '2026-09-29T09:00:00+00:00' }), NOW),
            'stale',
        );
        expectProviderError(
            () => parseCodexUsage(doc({ retrieved_at: null }), NOW),
            'parse',
            /retrieved_at/,
        );
    });

    it('reports a not-signed-in document as an auth error', () => {
        expectProviderError(
            () => parseCodexUsage(fixture('codex-v1-not-signed-in.json'), NOW),
            'auth',
            /not signed in/,
        );
    });

    it('rejects every status other than live', () => {
        expectProviderError(
            () => parseClaudeUsage(doc({ status: 'unavailable', error: 'service down' }), NOW),
            'unavailable',
            /service down/,
        );
        expectProviderError(
            () => parseClaudeUsage(doc({ status: 'cached' }), NOW),
            'stale',
            /status cached/,
        );
    });
});

describe('usage-v1 on a failed exit', () => {
    const failed = (stdout: string, stderr = '') =>
        new FakeRunner(() => ({ stdout, stderr, exitCode: 1, durationMs: 1 }));

    it('uses the error from the JSON document on stdout', async () => {
        const provider = new CodexUsageProvider(
            () => process.execPath,
            failed(fixture('codex-v1-not-signed-in.json')),
            nullLogger,
            () => false,
            () => NOW,
        );
        await assert.rejects(
            provider.getUsage(),
            (e: unknown) =>
                e instanceof ProviderError &&
                e.kind === 'auth' &&
                /^codex-cli-usage: Codex is not signed in/.test(e.message) &&
                !e.message.includes('"schema"'),
        );
    });

    it('falls back to stderr when stdout is not a usage-v1 document', async () => {
        const provider = new ClaudeUsageProvider(
            () => process.execPath,
            failed('', 'usage: ccusage [-h]\n'),
            nullLogger,
            () => false,
            () => NOW,
        );
        await assert.rejects(
            provider.getUsage(),
            (e: unknown) =>
                e instanceof ProviderError &&
                e.kind === 'exit' &&
                /ccusage failed: usage: ccusage/.test(e.message),
        );
    });
});
