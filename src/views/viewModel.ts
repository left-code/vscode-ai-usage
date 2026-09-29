import { ProviderSnapshot, UsageSnapshot, UsageWindow } from '../models/usage';
import { classifyState, ProviderStatus } from '../services/usageService';
import { clampPercent, formatPercent } from '../utils/percentage';
import {
    FormatOptions,
    formatAge,
    formatClock,
    formatShortReset,
    formatWeeklyReset,
} from '../utils/time';

/** Everything the webview needs, already formatted. The webview holds no logic about limits. */
export interface ViewModel {
    providers: ProviderViewModel[];
    footer: { text: string; tooltip: string; refreshing: boolean };
}

export interface ProviderViewModel {
    id: string;
    name: string;
    status: ProviderStatus;
    /** Shown instead of bars when there is no data. */
    headline?: string;
    windows: WindowViewModel[];
    resets: { label: string; value: string }[];
    notices: { level: 'warning' | 'error' | 'info'; text: string }[];
}

export interface WindowViewModel {
    label: string;
    /** Always 0..100 when defined. */
    percent?: number;
    text: string;
}

export interface ViewModelOptions extends FormatOptions {
    staleAfterMs: number;
}

function windowRow(label: string, window: UsageWindow | undefined): WindowViewModel {
    const percent = clampPercent(window?.usedPercent);
    return { label, percent, text: formatPercent(percent) };
}

function providerViewModel(
    provider: ProviderSnapshot,
    refreshing: boolean,
    now: Date,
    options: ViewModelOptions,
): ProviderViewModel {
    const { state } = provider;
    const status = classifyState(state, now, options.staleAfterMs);
    const vm: ProviderViewModel = {
        id: provider.id,
        name: provider.displayName.toUpperCase(),
        status,
        windows: [],
        resets: [],
        notices: [],
    };

    if (status === 'loading') {
        vm.headline = refreshing ? 'Loading…' : 'No data yet';
        return vm;
    }
    if (!state.data) {
        vm.headline = 'Usage unavailable';
        vm.notices.push({ level: 'error', text: state.error ?? 'Unknown error' });
        return vm;
    }

    const { data } = state;
    vm.windows.push(windowRow('5h', data.fiveHour), windowRow('Weekly', data.weekly));
    vm.resets.push(
        { label: '5h reset', value: formatShortReset(data.fiveHour?.resetsAt, now, options) },
        { label: 'Weekly reset', value: formatWeeklyReset(data.weekly?.resetsAt, options) },
    );

    if (data.error) {
        vm.notices.push({ level: 'info', text: data.error });
    }
    if (status === 'stale') {
        const since = state.lastSuccessAt ?? data.fetchedAt;
        const ageText = formatAge(now.getTime() - since.getTime());
        vm.notices.push({
            level: 'warning',
            text: state.error ? '⚠ Last refresh failed' : `⚠ Data is out of date (${ageText})`,
        });
        if (state.error) {
            vm.notices.push({ level: 'warning', text: state.error });
        }
        vm.notices.push({
            level: 'warning',
            text: `Last successful update: ${formatClock(since, now, options)} (${ageText})`,
        });
    }
    return vm;
}

export function buildViewModel(
    snapshot: UsageSnapshot,
    now: Date,
    options: ViewModelOptions,
): ViewModel {
    const providers = snapshot.providers.map((p) =>
        providerViewModel(p, snapshot.refreshing, now, options),
    );

    let lastSuccess: Date | undefined;
    let lastAttempt: Date | undefined;
    for (const { state } of snapshot.providers) {
        if (state.lastSuccessAt && (!lastSuccess || state.lastSuccessAt > lastSuccess)) {
            lastSuccess = state.lastSuccessAt;
        }
        if (state.lastAttemptAt && (!lastAttempt || state.lastAttemptAt > lastAttempt)) {
            lastAttempt = state.lastAttemptAt;
        }
    }

    const text = snapshot.refreshing
        ? 'Refreshing…'
        : lastSuccess
          ? `Updated ${formatClock(lastSuccess, now, options)}`
          : 'Not updated yet';
    const tooltip = [
        lastSuccess
            ? `Last successful refresh: ${formatClock(lastSuccess, now, options)}`
            : undefined,
        lastAttempt ? `Last attempt: ${formatClock(lastAttempt, now, options)}` : undefined,
        'Click to refresh now',
    ]
        .filter((line): line is string => line !== undefined)
        .join('\n');

    return { providers, footer: { text, tooltip, refreshing: snapshot.refreshing } };
}
