import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatClock, formatShortReset, formatWeeklyReset } from '../utils/time';

const now = new Date('2026-09-29T15:12:00Z');

describe('24-hour time', () => {
    // en-US, en-AU and en-IN normally default to 12-hour clocks with AM/PM.
    for (const locale of ['en-US', 'en-AU', 'en-IN', 'en-GB', 'de', 'fr']) {
        it(`never uses AM/PM (${locale})`, () => {
            const options = { locale, timeZone: 'UTC' };
            const afternoon = new Date('2026-09-29T15:05:00Z');
            assert.equal(formatClock(afternoon, now, options), '15:05');
            assert.equal(formatShortReset(afternoon, now, options), '15:05');
            assert.match(formatWeeklyReset(afternoon, options), /15:05$/);
            assert.doesNotMatch(formatWeeklyReset(afternoon, options), /[AaPp]\.?[Mm]/);
        });
    }

    it('shows midnight as 00:xx, not 24:xx or 12:xx', () => {
        const options = { locale: 'en-US', timeZone: 'UTC' };
        const midnight = new Date('2026-09-29T00:07:00Z');
        assert.equal(formatClock(midnight, midnight, options), '00:07');
    });

    it('prefixes the weekday when the moment is not today', () => {
        const options = { locale: 'en-US', timeZone: 'UTC' };
        assert.equal(formatClock(new Date('2026-10-02T13:30:00Z'), now, options), 'Friday 13:30');
    });
});
