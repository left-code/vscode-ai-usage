import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ProviderSnapshot, ProviderUsage, UsageSnapshot } from '../models/usage';
import { buildViewModel } from '../views/viewModel';

const now = new Date('2026-09-29T13:12:00Z');
const options = { locale: 'en-GB', timeZone: 'UTC', staleAfterMs: 5 * 60_000 };

const data: ProviderUsage = {
    fiveHour: { usedPercent: 34, resetsAt: new Date('2026-09-29T14:20:00Z') },
    weekly: { usedPercent: 62, resetsAt: new Date('2026-10-02T11:47:00Z') },
    fetchedAt: new Date('2026-09-29T13:08:00Z'),
};

function snapshot(providers: ProviderSnapshot[], refreshing = false): UsageSnapshot {
    return { providers, refreshing };
}

describe('view model', () => {
    it('formats a healthy provider like the target layout', () => {
        const vm = buildViewModel(
            snapshot([
                {
                    id: 'codex',
                    displayName: 'Codex',
                    state: { data, lastSuccessAt: new Date('2026-09-29T13:11:00Z') },
                },
            ]),
            now,
            options,
        );
        const codex = vm.providers[0]!;
        assert.equal(codex.name, 'CODEX');
        assert.equal(codex.status, 'ok');
        assert.deepEqual(
            codex.windows.map((w) => [w.label, w.percent, w.text]),
            [
                ['5h', 34, '34%'],
                ['Weekly', 62, '62%'],
            ],
        );
        assert.deepEqual(codex.resets, [
            { label: '5h reset', value: '14:20' },
            { label: 'Weekly reset', value: 'Friday 11:47' },
        ]);
        assert.deepEqual(codex.notices, []);
        assert.equal(vm.footer.text, 'Updated 13:11');
    });

    it('shows percent left when asked, keeping the level based on percent used', () => {
        const vm = buildViewModel(
            snapshot([
                {
                    id: 'codex',
                    displayName: 'Codex',
                    state: {
                        data: { ...data, weekly: { usedPercent: 92 } },
                        lastSuccessAt: now,
                    },
                },
            ]),
            now,
            { ...options, display: 'left' },
        );
        assert.equal(vm.display, 'left');
        assert.deepEqual(
            vm.providers[0]!.windows.map((w) => [w.label, w.percent, w.text, w.level]),
            [
                ['5h', 66, '66%', 'low'],
                ['Weekly', 8, '8%', 'high'],
            ],
        );
    });

    it('defaults to percent used', () => {
        const vm = buildViewModel(snapshot([]), now, options);
        assert.equal(vm.display, 'used');
    });

    it('marks old data as stale after a failed refresh and never hides it', () => {
        const vm = buildViewModel(
            snapshot([
                {
                    id: 'codex',
                    displayName: 'Codex',
                    state: {
                        data,
                        lastSuccessAt: new Date('2026-09-29T13:08:00Z'),
                        lastAttemptAt: now,
                        error: 'codex-cli-usage failed: boom',
                    },
                },
            ]),
            now,
            options,
        );
        const codex = vm.providers[0]!;
        assert.equal(codex.status, 'stale');
        assert.equal(codex.windows[0]?.text, '34%');
        const notices = codex.notices.map((n) => n.text);
        assert.ok(notices.includes('⚠ Last refresh failed'));
        assert.ok(notices.some((n) => n.startsWith('Last successful update: 13:08')));
    });

    it('flags data that simply aged out', () => {
        const vm = buildViewModel(
            snapshot([
                {
                    id: 'claude',
                    displayName: 'Claude',
                    state: { data, lastSuccessAt: new Date('2026-09-29T12:00:00Z') },
                },
            ]),
            now,
            options,
        );
        assert.equal(vm.providers[0]?.status, 'stale');
        assert.match(vm.providers[0]!.notices[0]!.text, /out of date/);
    });

    it('shows "Usage unavailable" with the reason when there is no data', () => {
        const vm = buildViewModel(
            snapshot([
                {
                    id: 'codex',
                    displayName: 'Codex',
                    state: { error: 'codex-cli-usage was not found' },
                },
            ]),
            now,
            options,
        );
        const codex = vm.providers[0]!;
        assert.equal(codex.status, 'error');
        assert.equal(codex.headline, 'Usage unavailable');
        assert.equal(codex.windows.length, 0);
        assert.deepEqual(codex.notices, [
            { level: 'error', text: 'codex-cli-usage was not found' },
        ]);
        assert.equal(vm.footer.text, 'Not updated yet');
    });

    it('renders one provider while the other failed', () => {
        const vm = buildViewModel(
            snapshot([
                { id: 'codex', displayName: 'Codex', state: { data, lastSuccessAt: now } },
                { id: 'claude', displayName: 'Claude', state: { error: 'nope' } },
            ]),
            now,
            options,
        );
        assert.equal(vm.providers[0]?.status, 'ok');
        assert.equal(vm.providers[1]?.status, 'error');
    });

    it('never emits percentages outside 0..100 and tolerates missing fields', () => {
        const wild: ProviderUsage = {
            fiveHour: { usedPercent: 240 },
            weekly: { usedPercent: -30 },
            fetchedAt: now,
        };
        const vm = buildViewModel(
            snapshot([
                { id: 'codex', displayName: 'Codex', state: { data: wild, lastSuccessAt: now } },
            ]),
            now,
            options,
        );
        assert.deepEqual(
            vm.providers[0]?.windows.map((w) => w.percent),
            [100, 0],
        );
        assert.deepEqual(
            vm.providers[0]?.resets.map((r) => r.value),
            ['unknown', 'unknown'],
        );

        const empty: ProviderUsage = { fetchedAt: now };
        const vm2 = buildViewModel(
            snapshot([
                { id: 'codex', displayName: 'Codex', state: { data: empty, lastSuccessAt: now } },
            ]),
            now,
            options,
        );
        assert.deepEqual(
            vm2.providers[0]?.windows.map((w) => [w.percent, w.text]),
            [
                [undefined, 'n/a'],
                [undefined, 'n/a'],
            ],
        );
    });

    it('shows a refreshing footer and loading headline during the first refresh', () => {
        const vm = buildViewModel(
            snapshot([{ id: 'codex', displayName: 'Codex', state: {} }], true),
            now,
            options,
        );
        assert.equal(vm.providers[0]?.headline, 'Loading…');
        assert.equal(vm.footer.text, 'Refreshing…');
        assert.equal(vm.footer.refreshing, true);
    });
});
