import * as vscode from 'vscode';
import { UsageService } from '../services/usageService';
import { currentViewModel } from './currentModel';
import { buildDrawerEntries, buildStatusBar } from './statusBar';

/** Keeps age/stale wording current even when no refresh happens. */
const RERENDER_MS = 30_000;

const REFRESH_ACTION = '$(refresh) Refresh now';
const SUMMARY_ACTION = '$(output) Show text summary';
const LOG_ACTION = '$(list-flat) Show log';
const SHOW_LEFT_ACTION = '$(arrow-swap) Show percent left';
const SHOW_USED_ACTION = '$(arrow-swap) Show percent used';

/**
 * Optional status bar item: compact numbers (5h / weekly percent used or left) and a hover with the
 * details. Clicking it opens the drawer, a detail list (bars, resets, stale notes, actions).
 */
export class StatusBarController implements vscode.Disposable {
    private item: vscode.StatusBarItem | undefined;
    private ticker: NodeJS.Timeout | undefined;
    private readonly subscription: { dispose(): void };

    constructor(
        private readonly service: UsageService,
        private readonly getStaleAfterMs: () => number,
    ) {
        this.subscription = service.onDidChange(() => this.update());
    }

    /** Applies the (possibly changed) setting: creates or removes the item. */
    setEnabled(enabled: boolean): void {
        if (!enabled) {
            this.item?.dispose();
            this.item = undefined;
            clearInterval(this.ticker);
            this.ticker = undefined;
            return;
        }
        if (!this.item) {
            this.item = vscode.window.createStatusBarItem(
                'aiUsage.status',
                vscode.StatusBarAlignment.Right,
                100,
            );
            this.item.name = 'AI Usage';
            this.ticker = setInterval(() => this.update(), RERENDER_MS);
        }
        this.item.command = 'aiUsage.showDetails';
        this.update();
        this.item.show();
    }

    update(): void {
        if (!this.item) {
            return;
        }
        const content = buildStatusBar(currentViewModel(this.service, this.getStaleAfterMs()));
        this.item.text = content.text;
        const tooltip = new vscode.MarkdownString(content.tooltip);
        tooltip.supportThemeIcons = true;
        this.item.tooltip = tooltip;
        this.item.backgroundColor = content.attention
            ? new vscode.ThemeColor('statusBarItem.warningBackground')
            : undefined;
    }

    /** The drawer: a detail list that also works from the Command Palette. */
    async showDetails(): Promise<void> {
        const model = currentViewModel(this.service, this.getStaleAfterMs());
        const items: vscode.QuickPickItem[] = buildDrawerEntries(model).map((entry) => ({
            label: entry.label,
            description: entry.description,
        }));
        items.push(
            { label: '', kind: vscode.QuickPickItemKind.Separator },
            { label: REFRESH_ACTION },
            { label: model.display === 'used' ? SHOW_LEFT_ACTION : SHOW_USED_ACTION },
            { label: SUMMARY_ACTION },
            { label: LOG_ACTION },
        );
        const picked = await vscode.window.showQuickPick(items, {
            title: 'AI Usage',
            placeHolder: `Codex and Claude usage (percent ${model.display})`,
        });
        switch (picked?.label) {
            case REFRESH_ACTION:
                await vscode.commands.executeCommand('aiUsage.refresh');
                break;
            case SHOW_LEFT_ACTION:
            case SHOW_USED_ACTION:
                await vscode.commands.executeCommand('aiUsage.toggleDisplay');
                break;
            case SUMMARY_ACTION:
                await vscode.commands.executeCommand('aiUsage.showSummary');
                break;
            case LOG_ACTION:
                await vscode.commands.executeCommand('aiUsage.showLog');
                break;
        }
    }

    dispose(): void {
        this.subscription.dispose();
        clearInterval(this.ticker);
        this.item?.dispose();
        this.item = undefined;
    }
}
