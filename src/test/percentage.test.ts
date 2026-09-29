import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clampPercent, formatPercent, remainingFromUsed } from '../utils/percentage';

describe('percentage handling', () => {
    it('clamps negative values to 0', () => {
        assert.equal(clampPercent(-5), 0);
        assert.equal(clampPercent(-0.001), 0);
    });

    it('keeps 0', () => assert.equal(clampPercent(0), 0));

    it('keeps values between 0 and 100', () => {
        assert.equal(clampPercent(34), 34);
        assert.equal(clampPercent(62.5), 62.5);
    });

    it('keeps 100', () => assert.equal(clampPercent(100), 100));

    it('clamps values above 100 to 100', () => {
        assert.equal(clampPercent(100.1), 100);
        assert.equal(clampPercent(250), 100);
    });

    it('treats non-numbers as unknown, not zero', () => {
        assert.equal(clampPercent(undefined), undefined);
        assert.equal(clampPercent(null), undefined);
        assert.equal(clampPercent(Number.NaN), undefined);
        assert.equal(clampPercent(Number.POSITIVE_INFINITY), undefined);
        assert.equal(clampPercent('50' as unknown as number), undefined);
    });

    it('derives remaining from used using the clamped value', () => {
        assert.equal(remainingFromUsed(30), 70);
        assert.equal(remainingFromUsed(140), 0);
        assert.equal(remainingFromUsed(-10), 100);
        assert.equal(remainingFromUsed(undefined), undefined);
    });

    it('formats labels', () => {
        assert.equal(formatPercent(33.6), '34%');
        assert.equal(formatPercent(999), '100%');
        assert.equal(formatPercent(-3), '0%');
        assert.equal(formatPercent(undefined), 'n/a');
    });
});
