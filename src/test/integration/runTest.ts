import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

function defaultExecutable(): string | undefined {
    const candidates = [
        process.env.LOCALAPPDATA &&
            path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
        '/usr/share/code/code',
        '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
    ];
    return candidates.find((c): c is string => !!c && fs.existsSync(c));
}

/**
 * Launches a real VS Code with this extension and runs `suite.ts` inside the extension host.
 * Uses `VSCODE_EXECUTABLE`, else a VS Code found in its default install location, else downloads stable and throwaway user-data/extension
 * directories so it never touches the developer's own profile.
 */
async function main(): Promise<void> {
    const vscodeExecutablePath = process.env.VSCODE_EXECUTABLE ?? defaultExecutable();
    // When started from a VS Code terminal these would attach the new window to the running one
    // or make Code.exe behave like plain Node.
    for (const key of Object.keys(process.env)) {
        if (key === 'ELECTRON_RUN_AS_NODE' || key.startsWith('VSCODE_')) {
            delete process.env[key];
        }
    }
    const extensionDevelopmentPath = path.resolve(__dirname, '..', '..', '..');
    const extensionTestsPath = path.resolve(__dirname, 'suite');
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-usage-it-'));

    await runTests({
        ...(vscodeExecutablePath ? { vscodeExecutablePath } : {}), // else: download stable
        extensionDevelopmentPath,
        extensionTestsPath,
        launchArgs: [
            '--user-data-dir',
            path.join(scratch, 'user'),
            '--extensions-dir',
            path.join(scratch, 'ext'),
            '--disable-extensions',
            '--disable-workspace-trust',
        ],
    });
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
