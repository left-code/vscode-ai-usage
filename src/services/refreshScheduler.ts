/** Minimum time between automatic refreshes triggered by the view becoming visible. */
const VISIBLE_REFRESH_MIN_GAP_MS = 10_000;

export const MIN_INTERVAL_MINUTES = 0.5;
export const DEFAULT_INTERVAL_MINUTES = 2;
const MAX_INTERVAL_MINUTES = 24 * 60;

/** Turns the raw setting into a safe interval in ms (30 s minimum). */
export function intervalMsFromSetting(minutes: unknown): number {
    const value =
        typeof minutes === 'number' && Number.isFinite(minutes)
            ? minutes
            : DEFAULT_INTERVAL_MINUTES;
    return Math.round(
        Math.min(MAX_INTERVAL_MINUTES, Math.max(MIN_INTERVAL_MINUTES, value)) * 60_000,
    );
}

export interface Refreshable {
    refresh(): Promise<void>;
    readonly lastAttemptAt: Date | undefined;
}

/**
 * Re-arms a timer only after the previous refresh finished, so slow tools cannot pile up and a
 * suspended machine does not fire a burst of catch-up refreshes.
 */
export class RefreshScheduler {
    private timer: NodeJS.Timeout | undefined;
    private running = false;
    private stopped = true;

    constructor(
        private readonly target: Refreshable,
        private readonly getIntervalMs: () => number,
        private readonly now: () => Date = () => new Date(),
    ) {}

    /** Refreshes immediately, then keeps refreshing on the configured interval. */
    start(): void {
        this.stopped = false;
        void this.tick();
    }

    /** Applies a changed interval setting. */
    reschedule(): void {
        if (!this.stopped && !this.running) {
            this.arm();
        }
    }

    /** Refresh because the view became visible, unless one just happened. */
    refreshIfDue(): void {
        if (this.stopped || this.running) {
            return;
        }
        const last = this.target.lastAttemptAt;
        if (!last || this.now().getTime() - last.getTime() >= VISIBLE_REFRESH_MIN_GAP_MS) {
            void this.tick();
        }
    }

    stop(): void {
        this.stopped = true;
        clearTimeout(this.timer);
        this.timer = undefined;
    }

    private async tick(): Promise<void> {
        clearTimeout(this.timer);
        this.running = true;
        try {
            await this.target.refresh();
        } finally {
            this.running = false;
            if (!this.stopped) {
                this.arm();
            }
        }
    }

    private arm(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.tick(), this.getIntervalMs());
    }
}
