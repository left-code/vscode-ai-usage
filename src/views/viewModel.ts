import { ProviderSnapshot, UsageSnapshot, UsageWindow } from '../models/usage';
import { classifyState, ProviderStatus } from '../services/usageService';
import { clampPercent, formatPercent, remainingFromUsed } from '../utils/percentage';
import {
    FormatOptions,
    formatAge,
    formatClock,
    formatShortReset,
    formatWeeklyReset,
} from '../utils/time';

/** Everything the webview needs, already formatted. The webview holds no logic about limits. */
export interface ViewModel {
    /** Whether the percentages are "used" or "left". */
    display: DisplayMode;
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

export type DisplayMode = 'used' | 'left';

/** Severity of a window, always based on percent used, whatever the display mode. */
export type UsageLevel = 'low' | 'medium' | 'high' | 'unknown';

export interface WindowViewModel {
    label: string;
    /** Percent used or left (see `ViewModel.display`). Always 0..100 when defined. */
    percent?: number;
    text: string;
    level?: UsageLevel;
}

export interface ViewModelOptions extends FormatOptions {
    staleAfterMs: number;
    /** Defaults to `used`. */
    display?: DisplayMode;
}

export function toDisplayMode(value: unknown): DisplayMode {
    return value === 'left' ? 'left' : 'used';
}

export function usageLevel(used: number | undefined): UsageLevel {
    if (used === undefined) {
        return 'unknown';
    }
    return used >= 90 ? 'high' : used >= 70 ? 'medium' : 'low';
}

function windowRow(
    label: string,
    window: UsageWindow | undefined,
    display: DisplayMode,
): WindowViewModel {
    const used = clampPercent(window?.usedPercent);
    const percent =
        display === 'left'
            ? (remainingFromUsed(used) ?? clampPercent(window?.remainingPercent))
            : used;
    return { label, percent, text: formatPercent(percent), level: usageLevel(used) };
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
    const display = options.display ?? 'used';
    vm.windows.push(
        windowRow('5h', data.fiveHour, display),
        windowRow('Weekly', data.weekly, display),
    );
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

    return {
        display: options.display ?? 'used',
        providers,
        footer: { text, tooltip, refreshing: snapshot.refreshing },
    };
}
