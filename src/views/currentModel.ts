import * as vscode from 'vscode';
import { UsageService } from '../services/usageService';
import { buildViewModel, ViewModel } from './viewModel';

/** The view model for "now", formatted for the VS Code display language. */
export function currentViewModel(service: UsageService, staleAfterMs: number): ViewModel {
    return buildViewModel(service.getSnapshot(), new Date(), {
        staleAfterMs,
        locale: vscode.env.language,
    });
}
