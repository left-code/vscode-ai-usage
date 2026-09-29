import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ProviderUsage, UsageSnapshot } from '../models/usage';
import { ProviderError, UsageProvider } from '../providers/usageProvider';
import { classifyState, UsageService } from '../services/usageService';
import { deferred } from './helpers';

function usage(percent: number, fetchedAt = new Date('2026-09-29T12:00:00Z')): ProviderUsage {
    return { fiveHour: { usedPercent: percent }, weekly: { usedPercent: 10 }, fetchedAt };
}

class StubProvider implements UsageProvider {
    calls = 0;
    constructor(
        readonly id: string,
        readonly displayName: string,
        public impl: (signal?: AbortSignal) => Promise<ProviderUsage>,
    ) {}
    getUsage(signal?: AbortSignal): Promise<ProviderUsage> {
        this.calls++;
        return this.impl(signal);
    }
}

function clock(start = '2026-09-29T12:00:00Z') {
    let ms = new Date(start).getTime();
    return {
        now: () => new Date(ms),
        advance: (deltaMs: number) => {
            ms += deltaMs;
        },
    };
}

function state(snapshot: UsageSnapshot, id: string) {
    const found = snapshot.providers.find((p) => p.id === id);
    if (!found) {
        throw new Error(`provider ${id} missing`);
    }
    return found.state;
}

describe('UsageService', () => {
    it('stores data and timestamps after a successful refresh', async () => {
        const c = clock();
        const codex = new StubProvider('codex', 'Codex', async () => usage(34));
        const claude = new StubProvider('claude', 'Claude', async () => usage(19));
        const service = new UsageService([codex, claude], { now: c.now });

        await service.refresh();

        const snap = service.getSnapshot();
        assert.equal(state(snap, 'codex').data?.fiveHour?.usedPercent, 34);
        assert.equal(state(snap, 'claude').data?.fiveHour?.usedPercent, 19);
        assert.deepEqual(state(snap, 'codex').lastSuccessAt, c.now());
        assert.equal(state(snap, 'codex').error, undefined);
        assert.equal(snap.refreshing, false);
        assert.ok(snap.refreshedAt);
    });

    it('lets one provider fail without affecting the other', async () => {
        const codex = new StubProvider('codex', 'Codex', async () => usage(34));
        const claude = new StubProvider('claude', 'Claude', async () => {
            throw new ProviderError('not-found', 'ccusage was not found');
        });
        const service = new UsageService([codex, claude]);

        await service.refresh();

        const snap = service.getSnapshot();
        assert.equal(state(snap, 'codex').data?.fiveHour?.usedPercent, 34);
        assert.equal(state(snap, 'codex').error, undefined);
        assert.equal(state(snap, 'claude').data, undefined);
        assert.equal(state(snap, 'claude').error, 'ccusage was not found');
        assert.ok(state(snap, 'claude').lastAttemptAt);
        assert.equal(state(snap, 'claude').lastSuccessAt, undefined);
    });

    it('handles both providers failing', async () => {
        const fail = (msg: string) => async (): Promise<ProviderUsage> => {
            throw new Error(msg);
        };
        const service = new UsageService([
            new StubProvider('codex', 'Codex', fail('a')),
            new StubProvider('claude', 'Claude', fail('b')),
        ]);

        await service.refresh();

        const snap = service.getSnapshot();
        assert.equal(state(snap, 'codex').error, 'a');
        assert.equal(state(snap, 'claude').error, 'b');
        assert.equal(snap.refreshing, false);
        assert.ok(snap.refreshedAt, 'a round with only failures still completes');
    });

    it('keeps the previous good data when a later refresh fails', async () => {
        const c = clock();
        const codex = new StubProvider('codex', 'Codex', async () => usage(34));
        const service = new UsageService([codex], { now: c.now });
        await service.refresh();
        const firstSuccess = c.now();

        c.advance(120_000);
        codex.impl = async () => {
            throw new ProviderError('timeout', 'timed out');
        };
        await service.refresh();

        const s = state(service.getSnapshot(), 'codex');
        assert.equal(s.data?.fiveHour?.usedPercent, 34, 'old snapshot must survive');
        assert.equal(s.error, 'timed out');
        assert.deepEqual(s.lastSuccessAt, firstSuccess);
        assert.deepEqual(s.lastAttemptAt, c.now());
    });

    it('clears the error after a subsequent success', async () => {
        const codex = new StubProvider('codex', 'Codex', async () => {
            throw new Error('down');
        });
        const service = new UsageService([codex]);
        await service.refresh();
        codex.impl = async () => usage(50);
        await service.refresh();
        const s = state(service.getSnapshot(), 'codex');
        assert.equal(s.error, undefined);
        assert.equal(s.data?.fiveHour?.usedPercent, 50);
    });

    it('does not run overlapping refreshes', async () => {
        const gate = deferred<ProviderUsage>();
        const codex = new StubProvider('codex', 'Codex', () => gate.promise);
        const service = new UsageService([codex]);

        const first = service.refresh();
        const second = service.refresh();
        assert.equal(service.refreshing, true);
        assert.equal(second, first, 'callers share the in-flight round');

        gate.resolve(usage(1));
        await Promise.all([first, second]);
        assert.equal(codex.calls, 1);
        assert.equal(service.refreshing, false);

        await service.refresh();
        assert.equal(codex.calls, 2, 'a new round can start once the previous finished');
    });

    it('skips disabled providers', async () => {
        const codex = new StubProvider('codex', 'Codex', async () => usage(1));
        const claude = new StubProvider('claude', 'Claude', async () => usage(2));
        const service = new UsageService([codex, claude], { isEnabled: (id) => id !== 'claude' });

        await service.refresh();

        assert.equal(claude.calls, 0);
        assert.deepEqual(
            service.getSnapshot().providers.map((p) => p.id),
            ['codex'],
        );
    });

    it('notifies listeners on start, progress and completion', async () => {
        const service = new UsageService([
            new StubProvider('codex', 'Codex', async () => usage(1)),
        ]);
        const seen: boolean[] = [];
        const sub = service.onDidChange((s) => seen.push(s.refreshing));
        await service.refresh();
        sub.dispose();
        assert.equal(seen[0], true);
        assert.equal(seen.at(-1), false);
    });

    it('aborts the running tool on dispose', async () => {
        let aborted = false;
        const provider = new StubProvider(
            'codex',
            'Codex',
            (signal) =>
                new Promise((_, reject) => {
                    signal?.addEventListener('abort', () => {
                        aborted = true;
                        reject(new ProviderError('cancelled', 'Refresh cancelled'));
                    });
                }),
        );
        const service = new UsageService([provider]);
        const round = service.refresh();
        service.dispose();
        await round;
        assert.equal(aborted, true);
    });
});

describe('stale state', () => {
    const now = new Date('2026-09-29T12:10:00Z');
    const fiveMin = 5 * 60_000;
    const good = usage(10, new Date('2026-09-29T12:09:00Z'));

    it('is loading before the first attempt finishes', () => {
        assert.equal(classifyState({}, now, fiveMin), 'loading');
    });

    it('is error when there was never any data', () => {
        assert.equal(classifyState({ error: 'x' }, now, fiveMin), 'error');
    });

    it('is ok for recent data', () => {
        const s = { data: good, lastSuccessAt: new Date('2026-09-29T12:09:00Z') };
        assert.equal(classifyState(s, now, fiveMin), 'ok');
    });

    it('is stale when the last refresh failed, however recent the data', () => {
        const s = { data: good, lastSuccessAt: new Date('2026-09-29T12:09:30Z'), error: 'boom' };
        assert.equal(classifyState(s, now, fiveMin), 'stale');
    });

    it('is stale when refreshes silently stopped and the data aged out', () => {
        const s = { data: good, lastSuccessAt: new Date('2026-09-29T11:50:00Z') };
        assert.equal(classifyState(s, now, fiveMin), 'stale');
    });
});
