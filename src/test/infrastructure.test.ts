import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { CommandError, ProcessCommandRunner } from '../services/commandRunner';
import { resolveExecutable } from '../services/executableResolver';
import { sanitizeToolOutput } from '../services/logger';
import { intervalMsFromSetting, RefreshScheduler } from '../services/refreshScheduler';

describe('resolveExecutable', () => {
    const posix = { platform: 'linux' as const, env: { PATH: '/opt/bin:/usr/bin' } };

    it('finds a bare name on PATH', () => {
        const found = resolveExecutable('ccusage', {
            ...posix,
            isFile: (p) => p === '/usr/bin/ccusage',
        });
        assert.deepEqual(found, { found: true, path: '/usr/bin/ccusage' });
    });

    it('reports a clear error when not on PATH', () => {
        const result = resolveExecutable('ccusage', { ...posix, isFile: () => false });
        assert.equal(result.found, false);
        assert.match(!result.found ? result.message : '', /not found on PATH/);
    });

    it('accepts an absolute path and rejects relative paths with separators', () => {
        assert.deepEqual(resolveExecutable('/x/tool', { ...posix, isFile: () => true }), {
            found: true,
            path: '/x/tool',
        });
        const rel = resolveExecutable('./tool', { ...posix, isFile: () => true });
        assert.equal(rel.found, false);
    });

    it('does not scan directories that are not on PATH', () => {
        const seen: string[] = [];
        resolveExecutable('ccusage', {
            ...posix,
            isFile: (p) => {
                seen.push(p);
                return false;
            },
        });
        assert.deepEqual(seen, ['/opt/bin/ccusage', '/usr/bin/ccusage']);
    });

    it('on Windows only considers directly spawnable extensions', () => {
        const seen: string[] = [];
        const result = resolveExecutable('ccusage', {
            platform: 'win32',
            env: { Path: 'C:\\Tools' },
            isFile: (p) => {
                seen.push(p);
                return p === 'C:\\Tools\\ccusage.exe';
            },
        });
        assert.deepEqual(result, { found: true, path: 'C:\\Tools\\ccusage.exe' });
        assert.ok(!seen.some((p) => /\.(cmd|bat)$/i.test(p)));
    });

    it('rejects an empty command', () => {
        assert.equal(resolveExecutable('  ', posix).found, false);
    });
});

describe('ProcessCommandRunner', () => {
    const runner = new ProcessCommandRunner();
    const node = process.execPath;

    it('captures stdout, stderr and exit code without failing on non-zero', async () => {
        const result = await runner.run(node, [
            '-e',
            'console.log("out"); console.error("err"); process.exit(3)',
        ]);
        assert.equal(result.stdout.trim(), 'out');
        assert.equal(result.stderr.trim(), 'err');
        assert.equal(result.exitCode, 3);
    });

    it('does not interpret arguments as shell syntax', async () => {
        const marker = path.join(os.tmpdir(), `ai-usage-injection-${process.pid}`);
        const result = await runner.run(node, ['-p', 'process.argv[1]', `x & echo hi > ${marker}`]);
        assert.match(result.stdout, /x & echo hi/);
        assert.equal(fs.existsSync(marker), false);
    });

    it('kills a hung process on timeout', async () => {
        const started = Date.now();
        await assert.rejects(
            runner.run(node, ['-e', 'setInterval(() => {}, 1000)'], { timeoutMs: 300 }),
            (e: unknown) => e instanceof CommandError && e.kind === 'timeout',
        );
        assert.ok(Date.now() - started < 5000);
    });

    it('supports cancellation', async () => {
        const controller = new AbortController();
        const pending = runner.run(node, ['-e', 'setInterval(() => {}, 1000)'], {
            signal: controller.signal,
            timeoutMs: 10_000,
        });
        setTimeout(() => controller.abort(), 100);
        await assert.rejects(
            pending,
            (e: unknown) => e instanceof CommandError && e.kind === 'aborted',
        );
    });

    it('reports a missing executable', async () => {
        await assert.rejects(
            runner.run(path.join(os.tmpdir(), 'no-such-binary-xyz'), []),
            (e: unknown) => e instanceof CommandError && e.kind === 'not-found',
        );
    });

    it('enforces an output limit', async () => {
        await assert.rejects(
            runner.run(node, ['-e', 'process.stdout.write("x".repeat(100000))'], {
                maxOutputBytes: 1000,
            }),
            (e: unknown) => e instanceof CommandError && e.kind === 'output-limit',
        );
    });
});

describe('sanitizeToolOutput', () => {
    it('keeps the first line, redacts secrets and truncates', () => {
        assert.equal(sanitizeToolOutput('\n  first\nsecond'), 'first');
        assert.match(sanitizeToolOutput('token: Bearer abcDEF123.xyz'), /\[redacted\]/);
        assert.doesNotMatch(sanitizeToolOutput('{"access_token": "abc123secret"}'), /abc123secret/);
        assert.equal(sanitizeToolOutput('x'.repeat(500)).length, 200);
    });
});

describe('refresh interval and scheduler', () => {
    it('clamps the interval setting (default 2 min, minimum 30 s)', () => {
        assert.equal(intervalMsFromSetting(2), 120_000);
        assert.equal(intervalMsFromSetting(0.1), 30_000);
        assert.equal(intervalMsFromSetting(0), 30_000);
        assert.equal(intervalMsFromSetting(-4), 30_000);
        assert.equal(intervalMsFromSetting('abc'), 120_000);
        assert.equal(intervalMsFromSetting(undefined), 120_000);
        assert.equal(intervalMsFromSetting(Number.NaN), 120_000);
    });

    it('re-arms only after a refresh completes', async (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let calls = 0;
        const scheduler = new RefreshScheduler(
            {
                lastAttemptAt: undefined,
                refresh: async () => {
                    calls++;
                },
            },
            () => 1000,
        );
        scheduler.start();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(calls, 1);
        t.mock.timers.tick(1000);
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(calls, 2);
        scheduler.stop();
        t.mock.timers.tick(5000);
        await Promise.resolve();
        assert.equal(calls, 2);
    });
});
