import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ProviderSnapshot, ProviderUsage } from '../models/usage';
import { buildDrawerEntries, buildStatusBar } from '../views/statusBar';
import { textBar } from '../views/summary';
import { buildViewModel } from '../views/viewModel';

const now = new Date('2026-09-29T13:12:00Z');
const options = { locale: 'en-US', timeZone: 'UTC', staleAfterMs: 300000 };

const data: ProviderUsage = {
    fiveHour: { usedPercent: 34, resetsAt: new Date('2026-09-29T14:20:00Z') },
    weekly: { usedPercent: 62.4, resetsAt: new Date('2026-10-02T11:47:00Z') },
    fetchedAt: now,
};

function model(providers: ProviderSnapshot[], refreshing = false) {
    return buildViewModel({ providers, refreshing }, now, options);
}

const healthy: ProviderSnapshot = {
    id: 'codex',
    displayName: 'Codex',
    state: { data, lastSuccessAt: now },
};

describe('text bar', () => {
    it('scales and clamps', () => {
        assert.equal(textBar(0), '░░░░░░░░░░');
        assert.equal(textBar(34), '███░░░░░░░');
        assert.equal(textBar(100), '██████████');
        assert.equal(textBar(500), '██████████');
        assert.equal(textBar(-5), '░░░░░░░░░░');
        assert.equal(textBar(undefined), '░░░░░░░░░░');
    });
});

describe('status bar text', () => {
    it('shows 5h/weekly percent used for each provider', () => {
        const claude: ProviderSnapshot = {
            id: 'claude',
            displayName: 'Claude',
            state: {
                data: { ...data, fiveHour: { usedPercent: 19 }, weekly: { usedPercent: 43 } },
                lastSuccessAt: now,
            },
        };
        const bar = buildStatusBar(model([healthy, claude]));
        assert.equal(bar.text, '$(pulse) Codex 34/62%  Claude 19/43%');
        assert.equal(bar.attention, false);
    });

    it('shows percent left when the display mode is left', () => {
        const bar = buildStatusBar(
            buildViewModel({ providers: [healthy], refreshing: false }, now, {
                ...options,
                display: 'left',
            }),
        );
        assert.equal(bar.text, '$(pulse) Codex 66/38%');
        assert.match(bar.tooltip, /percent left/);
    });

    it('marks stale data with a warning and highlights the item', () => {
        const stale: ProviderSnapshot = {
            ...healthy,
            state: { ...healthy.state, error: 'boom' },
        };
        const bar = buildStatusBar(model([stale]));
        assert.equal(bar.text, '$(pulse) Codex 34/62% $(warning)');
        assert.equal(bar.attention, true);
    });

    it('shows a failed provider without hiding the healthy one', () => {
        const failed: ProviderSnapshot = {
            id: 'claude',
            displayName: 'Claude',
            state: { error: 'not found' },
        };
        const bar = buildStatusBar(model([healthy, failed]));
        assert.equal(bar.text, '$(pulse) Codex 34/62%  Claude $(warning)');
        assert.equal(bar.attention, true);
    });

    it('handles missing windows, loading and no providers', () => {
        const partial: ProviderSnapshot = {
            id: 'codex',
            displayName: 'Codex',
            state: { data: { fetchedAt: now, weekly: { usedPercent: 10 } }, lastSuccessAt: now },
        };
        assert.equal(buildStatusBar(model([partial])).text, '$(pulse) Codex –/10%');
        const loading: ProviderSnapshot = { id: 'codex', displayName: 'Codex', state: {} };
        assert.equal(buildStatusBar(model([loading], true)).text, '$(pulse) Codex …');
        assert.equal(buildStatusBar(model([])).text, '$(pulse) AI Usage');
    });

    it('puts the detailed view with bars and 24 h resets in the tooltip', () => {
        const { tooltip } = buildStatusBar(model([healthy]));
        assert.match(tooltip, /^```text\nAI USAGE/);
        assert.match(tooltip, /5h {6}███░░░░░░░ {2}34%/);
        assert.match(tooltip, /5h reset: 14:20/);
        assert.doesNotMatch(tooltip, /[AP]M/);
    });
});

describe('details drawer', () => {
    it('lists headings, bars, reset times and notices per provider', () => {
        const stale: ProviderSnapshot = {
            ...healthy,
            state: { ...healthy.state, error: 'codex-cli-usage failed: boom' },
        };
        const failed: ProviderSnapshot = {
            id: 'claude',
            displayName: 'Claude',
            state: { error: 'ccusage not found' },
        };
        const entries = buildDrawerEntries(model([stale, failed]));
        const labels = entries.map((e) => e.label);

        assert.deepEqual(entries[0], {
            heading: true,
            label: '$(pulse) CODEX',
            description: 'STALE',
        });
        const fiveHour = entries.find((e) => e.label.startsWith('5h'));
        assert.equal(fiveHour?.label, '5h   ▰▰▰▱▱▱▱▱▱▱   34%');
        assert.equal(fiveHour?.description, '5h reset 14:20');
        assert.ok(labels.includes('$(warning) ⚠ Last refresh failed'));
        assert.ok(labels.includes('$(pulse) CLAUDE'));
        assert.ok(labels.includes('$(circle-slash) Usage unavailable'));
        assert.ok(labels.includes('$(error) ccusage not found'));
        assert.equal(labels.at(-1), '$(history) Updated 13:12');
    });
});
