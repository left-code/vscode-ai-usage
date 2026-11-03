import * as vscode from 'vscode';

export interface CommandHandlers {
    refresh(): Promise<void>;
    showSummary(): void;
    showDetails(): Promise<void>;
    showLog(): void;
    enableInAgentsWindow(): Promise<void>;
    toggleDisplay(): Promise<void>;
}

// "AI Usage: Open Codex/Claude Usage" are intentionally not provided: neither the Codex nor the
// Claude Code extension exposes a command that opens a usage screen, and a terminal-injected
// slash command would be guesswork.
export function registerCommands(handlers: CommandHandlers): vscode.Disposable[] {
    return [
        vscode.commands.registerCommand('aiUsage.refresh', () => handlers.refresh()),
        vscode.commands.registerCommand('aiUsage.showSummary', () => handlers.showSummary()),
        vscode.commands.registerCommand('aiUsage.showDetails', () => handlers.showDetails()),
        vscode.commands.registerCommand('aiUsage.showLog', () => handlers.showLog()),
        vscode.commands.registerCommand('aiUsage.enableInAgentsWindow', () =>
            handlers.enableInAgentsWindow(),
        ),
        vscode.commands.registerCommand('aiUsage.toggleDisplay', () => handlers.toggleDisplay()),
    ];
}
