import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { AiUsageApi } from '../../extension';

/** Runs inside the VS Code extension host (entry point required by @vscode/test-electron). */
export async function run(): Promise<void> {
    const extension = vscode.extensions.getExtension<AiUsageApi>('left-code.vscode-ai-usage');
    assert.ok(extension, 'extension is installed in the test host');

    const api = await extension.activate();
    assert.ok(extension.isActive, 'extension activates');

    const commands = await vscode.commands.getCommands(true);
    for (const id of [
        'aiUsage.refresh',
        'aiUsage.showSummary',
        'aiUsage.showLog',
        'aiUsage.enableInAgentsWindow',
    ]) {
        assert.ok(commands.includes(id), `${id} is registered`);
    }
    assert.ok(!commands.includes('aiUsage.openCodexUsage'), 'no invented commands');

    // Opening the container resolves the WebviewView (registered view id must exist).
    await vscode.commands.executeCommand('workbench.view.extension.aiUsage');
    await vscode.commands.executeCommand('aiUsage.refresh');
    await vscode.commands.executeCommand('aiUsage.showSummary');
    await api.refresh();

    // The webview resolved and its script ran under the CSP (it posts `ready` when loaded).
    const deadline = Date.now() + 15_000;
    while (api.getViewStats().ready === 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const stats = api.getViewStats();
    assert.ok(stats.resolved >= 1, 'webview view was resolved');
    assert.ok(stats.ready >= 1, 'webview script loaded and signalled ready');
    assert.ok(stats.renders >= 1, 'a render was posted to the webview');

    const snapshot = api.getSnapshot();
    assert.equal(snapshot.refreshing, false);
    assert.deepEqual(
        snapshot.providers.map((p) => p.id),
        ['codex', 'claude'],
    );
    for (const provider of snapshot.providers) {
        const { state } = provider;
        assert.ok(state.lastAttemptAt, `${provider.id}: attempted`);
        console.log(
            `[integration] ${provider.id}: ` +
                (state.data
                    ? `5h=${state.data.fiveHour?.usedPercent}% weekly=${state.data.weekly?.usedPercent}%`
                    : `error=${state.error}`),
        );
    }

    // The status bar item toggles live; the drawer opens and closes without error.
    const config = vscode.workspace.getConfiguration('aiUsage');
    assert.ok((await vscode.commands.getCommands(true)).includes('aiUsage.showDetails'));
    for (const enabled of [true, false, true]) {
        await config.update('statusBar.enabled', enabled, vscode.ConfigurationTarget.Global);
    }
    const drawer = vscode.commands.executeCommand('aiUsage.showDetails');
    await new Promise((resolve) => setTimeout(resolve, 500));
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    await drawer;
    await config.update('statusBar.enabled', undefined, vscode.ConfigurationTarget.Global);

    // Settings are honoured live.
    await config.update('claude.enabled', false, vscode.ConfigurationTarget.Global);
    assert.deepEqual(
        api.getSnapshot().providers.map((p) => p.id),
        ['codex'],
    );
    await config.update('claude.enabled', undefined, vscode.ConfigurationTarget.Global);
}
