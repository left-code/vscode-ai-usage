import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { UsageService } from '../services/usageService';
import { currentViewModel } from './currentModel';
import { DisplayMode } from './viewModel';

/** Re-render cadence so ages/stale warnings keep up even when no refresh happens. */
const RERENDER_MS = 30_000;

export interface ViewCallbacks {
    /** The view became visible (also fires for the first resolve). */
    onVisible(): void;
    onRefreshRequested(): void;
    /** The "Used | Left" switch in the view was clicked. */
    onDisplayRequested(mode: DisplayMode): void;
}

export class AiUsageViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
    static readonly viewType = 'aiUsage.view';

    /** Counters for integration tests: proves the webview resolved and its script ran. */
    readonly stats = { resolved: 0, ready: 0, renders: 0 };

    private view: vscode.WebviewView | undefined;
    private ticker: NodeJS.Timeout | undefined;
    private readonly disposables: vscode.Disposable[] = [];

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly service: UsageService,
        private readonly getStaleAfterMs: () => number,
        private readonly callbacks: ViewCallbacks,
    ) {
        this.disposables.push({ dispose: service.onDidChange(() => this.render()).dispose });
    }

    resolveWebviewView(view: vscode.WebviewView): void {
        this.view = view;
        this.stats.resolved++;
        const mediaRoot = vscode.Uri.joinPath(this.extensionUri, 'media');
        view.webview.options = { enableScripts: true, localResourceRoots: [mediaRoot] };
        view.webview.html = this.html(view.webview, mediaRoot);

        const subscriptions = [
            view.webview.onDidReceiveMessage((message: unknown) => {
                if (isMessage(message, 'refresh')) {
                    this.callbacks.onRefreshRequested();
                } else if (isMessage(message, 'display')) {
                    const mode = (message as { mode?: unknown }).mode;
                    if (mode === 'used' || mode === 'left') {
                        this.callbacks.onDisplayRequested(mode);
                    }
                } else if (isMessage(message, 'ready')) {
                    this.stats.ready++;
                    this.render();
                }
            }),
            view.onDidChangeVisibility(() => {
                if (view.visible) {
                    this.render();
                    this.startTicker();
                    this.callbacks.onVisible();
                } else {
                    this.stopTicker();
                }
            }),
            view.onDidDispose(() => {
                this.stopTicker();
                subscriptions.forEach((s) => s.dispose());
                if (this.view === view) {
                    this.view = undefined;
                }
            }),
        ];

        this.startTicker();
        this.callbacks.onVisible();
    }

    render(): void {
        const view = this.view;
        if (!view || !view.visible) {
            return;
        }
        const model = currentViewModel(this.service, this.getStaleAfterMs());
        this.stats.renders++;
        void view.webview.postMessage({ type: 'render', model });
    }

    dispose(): void {
        this.stopTicker();
        this.disposables.forEach((d) => d.dispose());
        this.view = undefined;
    }

    private startTicker(): void {
        this.stopTicker();
        this.ticker = setInterval(() => this.render(), RERENDER_MS);
    }

    private stopTicker(): void {
        clearInterval(this.ticker);
        this.ticker = undefined;
    }

    private html(webview: vscode.Webview, mediaRoot: vscode.Uri): string {
        const nonce = crypto.randomBytes(16).toString('base64');
        const script = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'main.js'));
        const style = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'main.css'));
        const csp = [
            "default-src 'none'",
            `style-src ${webview.cspSource}`,
            `script-src 'nonce-${nonce}'`,
        ].join('; ');
        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="stylesheet" href="${style}">
    <title>AI Usage</title>
</head>
<body>
    <main id="root" aria-live="polite"><p class="muted">Loading…</p></main>
    <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
    }
}

function isMessage(value: unknown, type: string): boolean {
    return (
        typeof value === 'object' && value !== null && (value as { type?: unknown }).type === type
    );
}
