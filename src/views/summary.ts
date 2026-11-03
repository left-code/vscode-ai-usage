import { ViewModel } from './viewModel';

/** `███░░░░░░░` for 30 %. Unknown values render as an empty bar. */
export function textBar(
    percent: number | undefined,
    width = 10,
    glyphs: readonly [full: string, empty: string] = ['█', '░'],
): string {
    const filled =
        percent === undefined ? 0 : Math.round((Math.min(100, Math.max(0, percent)) / 100) * width);
    return glyphs[0].repeat(filled) + glyphs[1].repeat(width - filled);
}

export interface SummaryOptions {
    /** Draw `███░░░` bars next to the percentages. */
    bars?: boolean;
}

/**
 * Plain-text rendering of the view model, for surfaces that cannot host the webview
 * (the Agents window only exposes shared containers such as the Output panel).
 */
export function formatSummary(model: ViewModel, options: SummaryOptions = {}): string {
    const lines: string[] = [`AI USAGE (percent ${model.display})`, ''];

    for (const provider of model.providers) {
        lines.push(provider.name + (provider.status === 'stale' ? '  [STALE]' : ''));
        if (provider.headline) {
            lines.push(`  ${provider.headline}`);
        }
        provider.windows.forEach((window, index) => {
            const reset = provider.resets[index];
            const resetText = reset ? `   ${reset.label}: ${reset.value}` : '';
            const bar = options.bars ? ` ${textBar(window.percent)}` : '';
            lines.push(`  ${window.label.padEnd(7)}${bar} ${window.text.padStart(4)}${resetText}`);
        });
        for (const notice of provider.notices) {
            lines.push(`  ${notice.text}`);
        }
        lines.push('');
    }

    if (model.providers.length === 0) {
        lines.push('No providers enabled.', '');
    }
    lines.push(model.footer.text);
    return lines.join('\n');
}
