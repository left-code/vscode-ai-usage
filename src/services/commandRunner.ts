import { spawn, execFile } from 'node:child_process';

export interface RunOptions {
    /** Kill the process (and its children) after this long. Default 30 s. */
    timeoutMs?: number;
    signal?: AbortSignal;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    /** Combined stdout+stderr cap; exceeding it kills the process. Default 4 MiB. */
    maxOutputBytes?: number;
}

export interface CommandResult {
    stdout: string;
    stderr: string;
    /** Exit code; `-1` if the process ended by signal. */
    exitCode: number;
    durationMs: number;
}

export type CommandErrorKind = 'not-found' | 'timeout' | 'aborted' | 'output-limit' | 'spawn';

/** Thrown when a process could not run to completion. A non-zero exit is NOT an error here. */
export class CommandError extends Error {
    constructor(
        readonly kind: CommandErrorKind,
        message: string,
    ) {
        super(message);
        this.name = 'CommandError';
    }
}

export interface CommandRunner {
    run(command: string, args: readonly string[], options?: RunOptions): Promise<CommandResult>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_OUTPUT = 4 * 1024 * 1024;

function killTree(pid: number | undefined): void {
    if (pid === undefined) {
        return;
    }
    if (process.platform === 'win32') {
        // Console-script shims (uv/pipx) spawn the real interpreter as a child.
        execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
        return;
    }
    try {
        process.kill(-pid, 'SIGKILL');
    } catch {
        try {
            process.kill(pid, 'SIGKILL');
        } catch {
            // already gone
        }
    }
}

/** Runs a program directly (never through a shell), so arguments cannot be interpreted. */
export class ProcessCommandRunner implements CommandRunner {
    run(
        command: string,
        args: readonly string[],
        options: RunOptions = {},
    ): Promise<CommandResult> {
        const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        const maxOutput = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
        const started = Date.now();

        return new Promise<CommandResult>((resolve, reject) => {
            if (options.signal?.aborted) {
                reject(new CommandError('aborted', 'Cancelled before start'));
                return;
            }

            const child = spawn(command, [...args], {
                cwd: options.cwd,
                env: options.env,
                shell: false,
                windowsHide: true,
                detached: process.platform !== 'win32',
                stdio: ['ignore', 'pipe', 'pipe'],
            });

            let stdout = '';
            let stderr = '';
            let bytes = 0;
            let settled = false;

            const finish = (action: () => void): void => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                options.signal?.removeEventListener('abort', onAbort);
                action();
            };
            const abortWith = (error: CommandError): void => {
                finish(() => {
                    killTree(child.pid);
                    reject(error);
                });
            };
            const onAbort = (): void => abortWith(new CommandError('aborted', 'Cancelled'));
            const timer = setTimeout(
                () => abortWith(new CommandError('timeout', `Timed out after ${timeoutMs} ms`)),
                timeoutMs,
            );
            options.signal?.addEventListener('abort', onAbort, { once: true });

            const collect = (target: 'out' | 'err') => (chunk: string) => {
                bytes += Buffer.byteLength(chunk);
                if (bytes > maxOutput) {
                    abortWith(new CommandError('output-limit', 'Output limit exceeded'));
                    return;
                }
                if (target === 'out') {
                    stdout += chunk;
                } else {
                    stderr += chunk;
                }
            };
            child.stdout.setEncoding('utf8').on('data', collect('out'));
            child.stderr.setEncoding('utf8').on('data', collect('err'));

            child.on('error', (error: NodeJS.ErrnoException) => {
                finish(() =>
                    reject(
                        error.code === 'ENOENT'
                            ? new CommandError('not-found', `${command} was not found`)
                            : new CommandError(
                                  'spawn',
                                  `Could not start ${command}: ${error.code ?? error.message}`,
                              ),
                    ),
                );
            });
            child.on('close', (code) => {
                finish(() =>
                    resolve({
                        stdout,
                        stderr,
                        exitCode: code ?? -1,
                        durationMs: Date.now() - started,
                    }),
                );
            });
        });
    }
}
