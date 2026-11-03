import { formatSummary, textBar } from './summary';
import { ProviderViewModel, ViewModel } from './viewModel';

export interface StatusBarContent {
    /** Status bar label; may contain `$(codicon)` references. */
    text: string;
    /** Markdown for the hover. Always the detailed view, in both modes. */
    tooltip: string;
    /** True when any provider is stale or failed: the item is highlighted. */
    attention: boolean;
}

function shortName(provider: ProviderViewModel): string {
    return provider.name.charAt(0) + provider.name.slice(1).toLowerCase();
}

function figure(percent: number | undefined): string {
    return percent === undefined ? '–' : String(Math.round(percent));
}

/** `Codex 34/62%` = 5-hour / weekly percent used (or left, see `ViewModel.display`). */
function providerLabel(provider: ProviderViewModel): string {
    const name = shortName(provider);
    switch (provider.status) {
        case 'loading':
            return `${name} …`;
        case 'error':
            return `${name} $(warning)`;
        default: {
            const [fiveHour, weekly] = provider.windows;
            const warn = provider.status === 'stale' ? ' $(warning)' : '';
            return `${name} ${figure(fiveHour?.percent)}/${figure(weekly?.percent)}%${warn}`;
        }
    }
}

export function buildStatusBar(model: ViewModel): StatusBarContent {
    const labels = model.providers.map(providerLabel);
    const text = `$(pulse) ${labels.length ? labels.join('  ') : 'AI Usage'}`;
    const attention = model.providers.some((p) => p.status === 'stale' || p.status === 'error');
    const details = formatSummary(model, { bars: true });
    const tooltip = [
        '```text',
        details,
        '```',
        '',
        `_5h / weekly percent ${model.display}. Click for details._`,
    ].join('\n');
    return { text, tooltip, attention };
}

export interface DrawerEntry {
    label: string;
    description?: string;
    /** Marks a provider heading row (as opposed to a value or notice row). */
    heading?: boolean;
}

/** Bars for the drawer: it uses a proportional font, where `▰▱` line up better than `█░`. */
const DRAWER_GLYPHS = ['▰', '▱'] as const;

const NOTICE_ICON = { warning: '$(warning)', error: '$(error)', info: '$(info)' } as const;

/** Everything the drawer (a quick pick) lists, per provider, ahead of the action items. */
export function buildDrawerEntries(model: ViewModel): DrawerEntry[] {
    const entries: DrawerEntry[] = [];
    for (const provider of model.providers) {
        entries.push({
            heading: true,
            label: `$(pulse) ${provider.name}`,
            description: provider.status === 'stale' ? 'STALE' : undefined,
        });
        if (provider.headline) {
            entries.push({ label: `$(circle-slash) ${provider.headline}` });
        }
        provider.windows.forEach((window, index) => {
            const reset = provider.resets[index];
            entries.push({
                label: `${window.label}   ${textBar(window.percent, 10, DRAWER_GLYPHS)}   ${window.text}`,
                description: reset ? `${reset.label} ${reset.value}` : undefined,
            });
        });
        for (const notice of provider.notices) {
            entries.push({ label: `${NOTICE_ICON[notice.level]} ${notice.text}` });
        }
    }
    entries.push({ label: `$(history) ${model.footer.text}` });
    return entries;
}
