import * as vscode from 'vscode';
import { registerCommands } from './commands/registerCommands';
import { UsageSnapshot } from './models/usage';
import { ClaudeUsageProvider } from './providers/claudeUsageProvider';
import { CodexUsageProvider } from './providers/codexUsageProvider';
import { ProcessCommandRunner } from './services/commandRunner';
import { Logger } from './services/logger';
import { intervalMsFromSetting, RefreshScheduler } from './services/refreshScheduler';
import { UsageService } from './services/usageService';
import { AiUsageViewProvider } from './views/aiUsageViewProvider';
import { StatusBarController } from './views/statusBarController';
import { SummaryChannel } from './views/summaryChannel';
import { DisplayMode, toDisplayMode } from './views/viewModel';

const SECTION = 'aiUsage';
/** Data older than this many refresh intervals (and at least 5 min) is flagged as stale. */
const STALE_INTERVALS = 2.5;
const MIN_STALE_AFTER_MS = 5 * 60_000;

function config(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration(SECTION);
}

function createLogger(channel: vscode.OutputChannel): Logger {
    const write = (level: string, message: string): void =>
        channel.appendLine(`${new Date().toISOString()} [${level}] ${message}`);
    return {
        info: (m) => write('info', m),
        warn: (m) => write('warn', m),
        error: (m) => write('error', m),
        debug: (m) => {
            if (config().get<boolean>('debug', false)) {
                write('debug', m);
            }
        },
    };
}

/** Exposed to integration tests; not a supported public API. */
export interface AiUsageApi {
    getSnapshot(): UsageSnapshot;
    refresh(): Promise<void>;
    getViewStats(): { resolved: number; ready: number; renders: number };
}

export function activate(context: vscode.ExtensionContext): AiUsageApi {
    const channel = vscode.window.createOutputChannel('AI Usage');
    const logger = createLogger(channel);
    const runner = new ProcessCommandRunner();
    const debug = (): boolean => config().get<boolean>('debug', false);

    const providers = [
        new CodexUsageProvider(
            () => config().get<string>('codex.command', 'codex-cli-usage'),
            runner,
            logger,
            debug,
        ),
        new ClaudeUsageProvider(
            () => config().get<string>('claude.command', 'ccusage'),
            runner,
            logger,
            debug,
        ),
    ];

    const service = new UsageService(providers, {
        logger,
        isEnabled: (id) => config().get<boolean>(`${id}.enabled`, true),
    });

    const intervalMs = (): number => intervalMsFromSetting(config().get('refreshIntervalMinutes'));
    const staleAfterMs = (): number => Math.max(MIN_STALE_AFTER_MS, intervalMs() * STALE_INTERVALS);
    const scheduler = new RefreshScheduler(service, intervalMs);

    const view = new AiUsageViewProvider(context.extensionUri, service, staleAfterMs, {
        onVisible: () => scheduler.refreshIfDue(),
        onRefreshRequested: () => void service.refresh(),
        onDisplayRequested: (mode) => void setDisplay(mode),
    });

    const summary = new SummaryChannel(service, staleAfterMs);
    const statusBar = new StatusBarController(service, staleAfterMs);
    const applyStatusBar = (): void =>
        statusBar.setEnabled(config().get<boolean>('statusBar.enabled', false) === true);
    applyStatusBar();

    context.subscriptions.push(
        channel,
        service,
        view,
        summary,
        statusBar,
        { dispose: () => scheduler.stop() },
        vscode.window.registerWebviewViewProvider(AiUsageViewProvider.viewType, view),
        ...registerCommands({
            refresh: () => service.refresh(),
            showSummary: () => summary.show(),
            showDetails: () => statusBar.showDetails(),
            showLog: () => channel.show(true),
            enableInAgentsWindow: () => enableInAgentsWindow(context, logger),
            toggleDisplay: () =>
                setDisplay(toDisplayMode(config().get('display')) === 'used' ? 'left' : 'used'),
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration(SECTION)) {
                scheduler.reschedule();
                applyStatusBar();
                service.notifyChanged();
                if (
                    event.affectsConfiguration(`${SECTION}.codex`) ||
                    event.affectsConfiguration(`${SECTION}.claude`)
                ) {
                    scheduler.refreshIfDue();
                }
            }
        }),
    );

    logger.info(`Activated (${vscode.env.appName}, ${vscode.version})`);
    scheduler.start();

    return {
        getSnapshot: () => service.getSnapshot(),
        refresh: () => service.refresh(),
        getViewStats: () => ({ ...view.stats }),
    };
}

/** Persists the display mode; the configuration listener then re-renders every surface. */
async function setDisplay(mode: DisplayMode): Promise<void> {
    const inspected = config().inspect('display');
    // Write where the effective value comes from, so a workspace value cannot shadow the change.
    const target =
        inspected?.workspaceFolderValue !== undefined
            ? vscode.ConfigurationTarget.WorkspaceFolder
            : inspected?.workspaceValue !== undefined
              ? vscode.ConfigurationTarget.Workspace
              : vscode.ConfigurationTarget.Global;
    await config().update('display', mode, target);
}

/**
 * The Agents window only runs extensions that are opted in via `extensions.supportAgentsWindow`
 * (a user setting keyed by extension id). Sets that entry, leaving other entries untouched.
 */
async function enableInAgentsWindow(
    context: vscode.ExtensionContext,
    logger: Logger,
): Promise<void> {
    const id = context.extension.id.toLowerCase();
    const settings = vscode.workspace.getConfiguration('extensions');
    const current = settings.get<Record<string, boolean>>('supportAgentsWindow') ?? {};
    if (current[id] === true) {
        void vscode.window.showInformationMessage(
            'AI Usage is already enabled for the Agents window.',
        );
        return;
    }
    await settings.update(
        'supportAgentsWindow',
        { ...current, [id]: true },
        vscode.ConfigurationTarget.Global,
    );
    logger.info(`Enabled ${id} for the Agents window (extensions.supportAgentsWindow)`);
    void vscode.window.showInformationMessage(
        'AI Usage is enabled for the Agents window. Reopen the Agents window to load it. There, use "AI Usage: Show Summary" or the Output panel ("AI Usage Summary").',
    );
}

export function deactivate(): void {
    // Everything is disposed through context.subscriptions; the service aborts any running tool.
}
