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

    function level(percent) {
        if (percent === undefined || percent === null) {
            return 'unknown';
        }
        return percent >= 90 ? 'high' : percent >= 70 ? 'medium' : 'low';
    }

    function renderWindow(w, providerName) {
        const row = el('div', 'row');
        row.appendChild(el('span', 'label', w.label));

        const bar = el('div', 'bar ' + level(w.percent));
        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-label', providerName + ' ' + w.label + ' usage');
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

    function renderProvider(p) {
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
            p.windows.forEach((w) => bars.appendChild(renderWindow(w, p.name)));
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
        if (!model.providers.length) {
            frag.appendChild(
                el(
                    'p',
                    'muted',
                    'No providers enabled. Enable aiUsage.codex.enabled or aiUsage.claude.enabled.',
                ),
            );
        }
        model.providers.forEach((p) => frag.appendChild(renderProvider(p)));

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
