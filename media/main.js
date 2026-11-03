// Webview script. Plain DOM, no framework. All text is set via textContent (never innerHTML).
(function () {
    'use strict';
    const vscode = acquireVsCodeApi();
    const root = document.getElementById('root');

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (text !== undefined) {
            node.textContent = text;
        }
        return node;
    }

    // Fallback for models without `level`: treats `percent` as percent used.
    function level(percent) {
        if (percent === undefined || percent === null) {
            return 'unknown';
        }
        return percent >= 90 ? 'high' : percent >= 70 ? 'medium' : 'low';
    }

    /** Segmented "Used | Left" switch. The host persists the choice and re-renders. */
    function renderToggle(display) {
        const group = el('div', 'toggle');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'Show percent used or left');
        [
            ['used', 'Used'],
            ['left', 'Left'],
        ].forEach(function (option) {
            const mode = option[0];
            const selected = mode === display;
            const button = el('button', selected ? 'selected' : '', option[1]);
            button.type = 'button';
            button.title = 'Show percent ' + mode;
            button.setAttribute('aria-pressed', String(selected));
            button.addEventListener('click', () => {
                if (!selected) {
                    vscode.postMessage({ type: 'display', mode: mode });
                }
            });
            group.appendChild(button);
        });
        return group;
    }

    function renderWindow(w, providerName, display) {
        const row = el('div', 'row');
        row.appendChild(el('span', 'label', w.label));

        const bar = el('div', 'bar ' + (w.level || level(w.percent)));
        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-label', providerName + ' ' + w.label + ' percent ' + display);
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', '100');
        if (typeof w.percent === 'number') {
            const clamped = Math.min(100, Math.max(0, w.percent));
            bar.setAttribute('aria-valuenow', String(Math.round(clamped)));
            bar.setAttribute('aria-valuetext', w.text);
            const fill = el('div', 'fill');
            fill.style.width = clamped + '%';
            bar.appendChild(fill);
        } else {
            bar.setAttribute('aria-valuetext', 'not available');
        }
        row.appendChild(bar);
        row.appendChild(el('span', 'value', w.text));
        return row;
    }

    function renderProvider(p, display) {
        const section = el('section', 'provider status-' + p.status);
        const header = el('h2', undefined, p.name);
        if (p.status === 'stale') {
            header.appendChild(el('span', 'badge', 'STALE'));
        }
        section.appendChild(header);

        if (p.headline) {
            section.appendChild(
                el(
                    'p',
                    p.status === 'error' ? 'headline error-text' : 'headline muted',
                    p.headline,
                ),
            );
        }
        if (p.windows.length) {
            const bars = el('div', 'windows');
            p.windows.forEach((w) => bars.appendChild(renderWindow(w, p.name, display)));
            section.appendChild(bars);
        }
        if (p.resets.length) {
            const list = el('dl', 'resets');
            p.resets.forEach((r) => {
                list.appendChild(el('dt', undefined, r.label));
                list.appendChild(el('dd', undefined, r.value));
            });
            section.appendChild(list);
        }
        p.notices.forEach((n) => section.appendChild(el('p', 'notice ' + n.level, n.text)));
        return section;
    }

    function render(model) {
        const frag = document.createDocumentFragment();
        const display = model.display === 'left' ? 'left' : 'used';
        if (model.providers.length) {
            frag.appendChild(renderToggle(display));
        } else {
            frag.appendChild(
                el(
                    'p',
                    'muted',
                    'No providers enabled. Enable aiUsage.codex.enabled or aiUsage.claude.enabled.',
                ),
            );
        }
        model.providers.forEach((p) => frag.appendChild(renderProvider(p, display)));

        const footer = el('footer', 'footer');
        footer.appendChild(el('span', 'updated', model.footer.text));
        const button = el('button', 'refresh' + (model.footer.refreshing ? ' spinning' : ''), '↻');
        button.type = 'button';
        button.title = model.footer.tooltip;
        button.setAttribute('aria-label', 'Refresh usage');
        button.addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
        footer.appendChild(button);
        frag.appendChild(footer);

        root.replaceChildren(frag);
    }

    window.addEventListener('message', (event) => {
        const message = event.data;
        if (message && message.type === 'render' && message.model) {
            render(message.model);
        }
    });

    vscode.postMessage({ type: 'ready' });
})();
