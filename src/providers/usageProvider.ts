import { ProviderUsage } from '../models/usage';

export interface UsageProvider {
    readonly id: string;
    readonly displayName: string;

    /** Resolves with normalized usage or rejects with a {@link ProviderError}. */
    getUsage(signal?: AbortSignal): Promise<ProviderUsage>;
}

export type ProviderErrorKind =
    | 'not-found'
    | 'timeout'
    | 'cancelled'
    | 'exit'
    | 'parse'
    | 'auth'
    | 'unavailable'
    | 'stale'
    | 'no-data';

/** A provider failure with a message that is safe to show to the user. */
export class ProviderError extends Error {
    constructor(
        readonly kind: ProviderErrorKind,
        message: string,
    ) {
        super(message);
        this.name = 'ProviderError';
    }
}
