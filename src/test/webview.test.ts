import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { describe, it } from 'node:test';
import { buildViewModel, ViewModel } from '../views/viewModel';

/** Just enough DOM for media/main.js. */
class FakeNode {
    children: FakeNode[] = [];
    attributes = new Map<string, string>();
    style: Record<string, string> = {};
    listeners = new Map<string, () => void>();
    className = '';
    textContent = '';
    title = '';
    type = '';
    constructor(readonly tag: string) {}
    appendChild(child: FakeNode): FakeNode {
        this.children.push(child);
        return child;
    }
    replaceChildren(...nodes: FakeNode[]): void {
        this.children = nodes.flatMap((n) => (n.tag === '#fragment' ? n.children : [n]));
    }
    setAttribute(name: string, value: string): void {
        this.attributes.set(name, value);
    }
    addEventListener(name: string, listener: () => void): void {
        this.listeners.set(name, listener);
    }
    find(predicate: (n: FakeNode) => boolean): FakeNode[] {
        return [
            ...(predicate(this) ? [this] : []),
            ...this.children.flatMap((c) => c.find(predicate)),
        ];
    }
}

function loadWebview() {
    const root = new FakeNode('main');
    const posted: unknown[] = [];
    let onMessage: ((event: { data: unknown }) => void) | undefined;
    const context = {
        acquireVsCodeApi: () => ({ postMessage: (m: unknown) => posted.push(m) }),
        document: {
            getElementById: () => root,
            createElement: (tag: string) => new FakeNode(tag),
            createDocumentFragment: () => new FakeNode('#fragment'),
        },
        window: {
            addEventListener: (_: string, l: typeof onMessage) => {
                onMessage = l;
            },
        },
    };
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'media', 'main.js'), 'utf8');
    vm.runInNewContext(source, context);
    return {
        root,
        posted,
        send: (model: ViewModel) => onMessage?.({ data: { type: 'render', model } }),
    };
}

const now = new Date('2026-09-29T13:12:00Z');

describe('webview script (media/main.js)', () => {
    it('announces readiness and renders bars, resets, notices and a refresh button', () => {
        const web = loadWebview();
        assert.equal(JSON.stringify(web.posted[0]), '{"type":"ready"}');

        const model = buildViewModel(
            {
                refreshing: false,
                providers: [
                    {
                        id: 'codex',
                        displayName: 'Codex',
                        state: {
                            data: {
                                fiveHour: { usedPercent: 34 },
                                weekly: { usedPercent: 62 },
                                fetchedAt: now,
                            },
                            lastSuccessAt: now,
                            error: 'boom',
                        },
                    },
                    { id: 'claude', displayName: 'Claude', state: { error: 'ccusage not found' } },
                ],
            },
            now,
            { locale: 'en-GB', timeZone: 'UTC', staleAfterMs: 300000 },
        );
        web.send(model);

        const sections = web.root.find((n) => n.tag === 'section');
        assert.equal(sections.length, 2);
        assert.match(sections[0]!.className, /status-stale/);

        const bars = web.root.find((n) => n.attributes.get('role') === 'progressbar');
        assert.equal(bars.length, 2, 'only the provider with data has bars');
        assert.equal(bars[0]!.attributes.get('aria-valuenow'), '34');
        assert.equal(bars[1]!.attributes.get('aria-valuenow'), '62');
        assert.equal(bars[0]!.children[0]!.style.width, '34%');

        const texts = web.root.find(() => true).map((n) => n.textContent);
        assert.ok(texts.includes('STALE'));
        assert.ok(texts.includes('Usage unavailable'));
        assert.ok(texts.includes('ccusage not found'));
        assert.ok(texts.includes('⚠ Last refresh failed'));

        const button = web.root.find((n) => n.className.startsWith('refresh'))[0]!;
        button.listeners.get('click')?.();
        assert.equal(JSON.stringify(web.posted.at(-1)), '{"type":"refresh"}');
    });

    it('renders a Used | Left switch that asks the host to change the mode', () => {
        const web = loadWebview();
        const model = buildViewModel(
            {
                refreshing: false,
                providers: [
                    {
                        id: 'codex',
                        displayName: 'Codex',
                        state: {
                            data: {
                                fiveHour: { usedPercent: 95 },
                                weekly: { usedPercent: 20 },
                                fetchedAt: now,
                            },
                            lastSuccessAt: now,
                        },
                    },
                ],
            },
            now,
            { locale: 'en-GB', timeZone: 'UTC', staleAfterMs: 300000, display: 'left' },
        );
        web.send(model);

        const toggle = web.root.find((n) => n.className === 'toggle')[0]!;
        const [used, left] = toggle.children;
        assert.equal(left!.attributes.get('aria-pressed'), 'true');
        assert.equal(used!.attributes.get('aria-pressed'), 'false');

        const bars = web.root.find((n) => n.attributes.get('role') === 'progressbar');
        assert.equal(bars[0]!.attributes.get('aria-valuenow'), '5');
        assert.match(bars[0]!.className, /high/, 'colour follows percent used');
        assert.match(bars[1]!.className, /low/);

        left!.listeners.get('click')?.();
        assert.equal(web.posted.length, 1, 'clicking the active mode sends nothing');
        used!.listeners.get('click')?.();
        assert.equal(JSON.stringify(web.posted.at(-1)), '{"type":"display","mode":"used"}');
    });

    it('re-renders by replacing the previous content and never trusts HTML in text', () => {
        const web = loadWebview();
        const model: ViewModel = {
            display: 'used',
            providers: [
                {
                    id: 'x',
                    name: '<img src=x onerror=alert(1)>',
                    status: 'ok',
                    windows: [{ label: '5h', percent: 500, text: '100%' }],
                    resets: [],
                    notices: [],
                },
            ],
            footer: { text: 'Updated 13:12', tooltip: '', refreshing: false },
        };
        web.send(model);
        web.send(model);
        assert.equal(web.root.find((n) => n.tag === 'section').length, 1);
        const header = web.root.find((n) => n.tag === 'h2')[0]!;
        assert.equal(header.textContent, '<img src=x onerror=alert(1)>');
        const fill = web.root.find((n) => n.className === 'fill')[0]!;
        assert.equal(fill.style.width, '100%', 'width is clamped even if the model is wrong');
    });
});
