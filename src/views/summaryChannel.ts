import * as vscode from 'vscode';
import { UsageService } from '../services/usageService';
import { formatSummary } from './summary';
import { currentViewModel } from './currentModel';

/** Keeps a read-only "AI Usage Summary" output channel in sync with the usage service. */
export class SummaryChannel implements vscode.Disposable {
    private readonly channel = vscode.window.createOutputChannel('AI Usage Summary');
    private readonly subscription: { dispose(): void };

    constructor(
        private readonly service: UsageService,
        private readonly getStaleAfterMs: () => number,
    ) {
        this.subscription = service.onDidChange(() => this.update());
        this.update();
    }

    show(): void {
        this.update();
        this.channel.show(true);
    }

    update(): void {
        const model = currentViewModel(this.service, this.getStaleAfterMs());
        this.channel.replace(formatSummary(model));
    }

    dispose(): void {
        this.subscription.dispose();
        this.channel.dispose();
    }
}
