import * as fs from 'node:fs';
import * as path from 'node:path';
import { CommandResult, CommandRunner, RunOptions } from '../services/commandRunner';

/** Fixed "current time" that the fixtures' `updated_at` values are relative to. */
export const NOW = new Date('2026-09-29T11:40:00Z');

export function fixture(name: string): string {
    // Compiled tests live in out/test; fixtures stay in src/test/fixtures.
    return fs.readFileSync(
        path.join(__dirname, '..', '..', 'src', 'test', 'fixtures', name),
        'utf8',
    );
}

export interface RunCall {
    command: string;
    args: readonly string[];
    options?: RunOptions;
}

/** Runner double: returns or throws whatever `behavior` says. */
export class FakeRunner implements CommandRunner {
    readonly calls: RunCall[] = [];

    constructor(private readonly behavior: () => Promise<CommandResult> | CommandResult) {}

    run(command: string, args: readonly string[], options?: RunOptions): Promise<CommandResult> {
        this.calls.push({ command, args, options });
        return Promise.resolve().then(this.behavior);
    }
}

export function ok(stdout: string): CommandResult {
    return { stdout, stderr: '', exitCode: 0, durationMs: 5 };
}

export function deferred<T>(): {
    promise: Promise<T>;
    resolve(value: T): void;
    reject(reason: unknown): void;
} {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}
