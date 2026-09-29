/** A single rate-limit window, normalized from whatever the provider tool reports. */
export interface UsageWindow {
    /** 0..100 */
    usedPercent?: number;
    /** 0..100 */
    remainingPercent?: number;
    resetsAt?: Date;
}

export interface ProviderUsage {
    fiveHour?: UsageWindow;
    weekly?: UsageWindow;

    /** When the provider tool says the numbers were fetched from the service. */
    fetchedAt: Date;

    /** Non-fatal problem with otherwise usable data (e.g. one window missing). */
    error?: string;
}

export type ProviderId = 'codex' | 'claude';

export interface ProviderState {
    /** Last successfully fetched data. Never overwritten by a failure. */
    data?: ProviderUsage;
    lastAttemptAt?: Date;
    lastSuccessAt?: Date;
    /** Error of the most recent attempt; cleared by the next success. */
    error?: string;
}

export interface ProviderSnapshot {
    id: string;
    displayName: string;
    state: ProviderState;
}

export interface UsageSnapshot {
    providers: readonly ProviderSnapshot[];
    /** Completion time of the most recent refresh round, if any. */
    refreshedAt?: Date;
    refreshing: boolean;
}
