import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatSummary } from '../views/summary';
import { buildViewModel } from '../views/viewModel';

const now = new Date('2026-09-29T13:12:00Z');
const options = { locale: 'en-GB', timeZone: 'UTC', staleAfterMs: 300000 };

describe('text summary', () => {
    it('renders healthy, stale and failed providers', () => {
        const model = buildViewModel(
            {
                refreshing: false,
                providers: [
                    {
                        id: 'codex',
                        displayName: 'Codex',
                        state: {
                            data: {
                                fiveHour: {
                                    usedPercent: 34,
                                    resetsAt: new Date('2026-09-29T14:20:00Z'),
                                },
                                weekly: { usedPercent: 62 },
                                fetchedAt: now,
                            },
                            lastSuccessAt: new Date('2026-09-29T13:08:00Z'),
                            error: 'codex-cli-usage failed: boom',
                        },
                    },
                    { id: 'claude', displayName: 'Claude', state: { error: 'ccusage not found' } },
                ],
            },
            now,
            options,
        );
        const text = formatSummary(model);
        assert.match(text, /^AI USAGE \(percent used\)\n\nCODEX {2}\[STALE\]\n/);
        assert.match(text, /5h {7}34% {3}5h reset: 14:20/);
        assert.match(text, /Weekly {3}62% {3}Weekly reset: unknown/);
        assert.match(text, /⚠ Last refresh failed/);
        assert.match(text, /Last successful update: 13:08/);
        assert.match(text, /CLAUDE\n {2}Usage unavailable\n {2}ccusage not found/);
        assert.match(text, /Updated 13:08$/);
    });

    it('handles no providers', () => {
        const text = formatSummary(
            buildViewModel({ refreshing: false, providers: [] }, now, options),
        );
        assert.match(text, /No providers enabled\./);
    });
});
