/** Clamps to 0..100. Non-finite input yields `undefined` rather than a made-up number. */
export function clampPercent(value: number | undefined | null): number | undefined {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return undefined;
    }
    return Math.min(100, Math.max(0, value));
}

/** Percent left, derived from percent used. */
export function remainingFromUsed(used: number | undefined): number | undefined {
    const clamped = clampPercent(used);
    return clamped === undefined ? undefined : 100 - clamped;
}

/** Rounded percentage label such as `34%`, or `n/a` when unknown. */
export function formatPercent(value: number | undefined): string {
    const clamped = clampPercent(value);
    return clamped === undefined ? 'n/a' : `${Math.round(clamped)}%`;
}
