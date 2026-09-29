import { ProviderSnapshot, ProviderState, UsageSnapshot } from '../models/usage';
import { ProviderError, UsageProvider } from '../providers/usageProvider';
import { Logger, nullLogger } from './logger';

export interface UsageServiceOptions {
    isEnabled?: (providerId: string) => boolean;
    now?: () => Date;
    logger?: Logger;
}

type Listener = (snapshot: UsageSnapshot) => void;

function describeError(error: unknown): string {
    if (error instanceof ProviderError) {
        return error.message;
    }
    return error instanceof Error ? error.message : String(error);
}

/**
 * Owns refresh state for all providers.
 *
 * - A failed refresh records the error but never touches the last good data.
 * - Concurrent `refresh()` calls share one in-flight round (no overlapping tool runs).
 * - Providers are refreshed independently; one failing never blocks another.
 * - Nothing here is persisted: every VS Code window/extension host fetches on its own.
 */
export class UsageService {
    private readonly states = new Map<string, ProviderState>();
    private readonly listeners = new Set<Listener>();
    private readonly now: () => Date;
    private readonly logger: Logger;
    private readonly isEnabled: (providerId: string) => boolean;

    private inFlight: Promise<void> | undefined;
    private controller: AbortController | undefined;
    private refreshedAt: Date | undefined;
    private disposed = false;

    constructor(
        private readonly providers: readonly UsageProvider[],
        options: UsageServiceOptions = {},
    ) {
        this.now = options.now ?? (() => new Date());
        this.logger = options.logger ?? nullLogger;
        this.isEnabled = options.isEnabled ?? (() => true);
    }

    get refreshing(): boolean {
        return this.inFlight !== undefined;
    }

    /** Time of the most recent attempt of any enabled provider. */
    get lastAttemptAt(): Date | undefined {
        let latest: Date | undefined;
        for (const provider of this.providers) {
            const at = this.states.get(provider.id)?.lastAttemptAt;
            if (at && (!latest || at > latest)) {
                latest = at;
            }
        }
        return latest;
    }

    getSnapshot(): UsageSnapshot {
        const providers: ProviderSnapshot[] = this.providers
            .filter((p) => this.isEnabled(p.id))
            .map((p) => ({
                id: p.id,
                displayName: p.displayName,
                state: { ...(this.states.get(p.id) ?? {}) },
            }));
        return { providers, refreshedAt: this.refreshedAt, refreshing: this.refreshing };
    }

    onDidChange(listener: Listener): { dispose(): void } {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
    }

    /** Announces a change that did not come from a refresh (e.g. settings toggled). */
    notifyChanged(): void {
        this.emit();
    }

    /** Refreshes all enabled providers. Concurrent callers get the same in-flight round. */
    refresh(): Promise<void> {
        if (this.disposed) {
            return Promise.resolve();
        }
        if (this.inFlight) {
            return this.inFlight;
        }
        const round = this.runRound().finally(() => {
            this.inFlight = undefined;
            this.controller = undefined;
            this.emit();
        });
        this.inFlight = round;
        this.emit(); // after inFlight is set, so listeners see `refreshing: true`
        return round;
    }

    dispose(): void {
        this.disposed = true;
        this.controller?.abort();
        this.listeners.clear();
    }

    private async runRound(): Promise<void> {
        const controller = new AbortController();
        this.controller = controller;
        const active = this.providers.filter((p) => this.isEnabled(p.id));
        this.logger.info(
            `Refresh started (${active.map((p) => p.id).join(', ') || 'no providers'})`,
        );
        await Promise.all(active.map((p) => this.refreshProvider(p, controller.signal)));
        this.refreshedAt = this.now();
    }

    private async refreshProvider(provider: UsageProvider, signal: AbortSignal): Promise<void> {
        const state = this.states.get(provider.id) ?? {};
        this.states.set(provider.id, state);
        state.lastAttemptAt = this.now();
        try {
            const data = await provider.getUsage(signal);
            state.data = data;
            state.lastSuccessAt = this.now();
            state.error = undefined;
        } catch (error) {
            const message = describeError(error);
            state.error = message;
            this.logger.warn(`${provider.id}: refresh failed: ${message}`);
        }
        this.emit();
    }

    private emit(): void {
        if (this.disposed) {
            return;
        }
        const snapshot = this.getSnapshot();
        for (const listener of [...this.listeners]) {
            try {
                listener(snapshot);
            } catch (error) {
                this.logger.error(`Listener failed: ${describeError(error)}`);
            }
        }
    }
}

export type ProviderStatus = 'loading' | 'ok' | 'stale' | 'error';

/**
 * Classifies a provider for display.
 * - `stale`: we have old data that is either known to be outdated (last attempt failed) or has
 *   simply not been refreshed for longer than `staleAfterMs`.
 * - `error`: no data at all and the last attempt failed.
 */
export function classifyState(
    state: ProviderState,
    now: Date,
    staleAfterMs: number,
): ProviderStatus {
    if (!state.data) {
        return state.error ? 'error' : 'loading';
    }
    if (state.error) {
        return 'stale';
    }
    const reference = state.lastSuccessAt ?? state.data.fetchedAt;
    return now.getTime() - reference.getTime() > staleAfterMs ? 'stale' : 'ok';
}
