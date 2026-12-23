/**
 * File: assets/js/core/live-data.js
 * Description: Connecting to web APIs, and choosing which of their numbers a chart or key figure shows.
 * The server does all fetching and filling in, so a preview is exactly what screens will get.
 */

const LiveData = {
    get sources() { return window.Morson.sources; },

    find(id) {
        return this.sources.find(s => s.id === id);
    },

    // --- SOURCES ---

    /** Add an API, or edit one. Resolves to the saved source, or null if cancelled. */
    editSource(source = null) {
        return new Promise(resolve => {
            let saved = null;
            const input = (name, props = {}) => h('input', { class: 'input', type: 'text', name, value: source?.[name] ?? '', autocomplete: 'off', spellcheck: 'false', ...props });
            const field = (label, control, hint) => h('label', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
            const message = h('p', { class: 'form-message', role: 'status' });
            const save = h('button', { class: 'btn btn-primary', type: 'submit', form: 'sourceForm' }, source ? 'Save' : 'Connect');
            const form = h('form', { id: 'sourceForm', class: 'form-section', novalidate: true },
                field('API address', input('url', { type: 'url', maxlength: 2000, placeholder: 'https://api.example.com/sales' }), 'It must answer with JSON.'),
                field('Name', input('name', { maxlength: 80, placeholder: 'Sales figures' })),
                h('div', { class: 'two-col' },
                    field('Key header (if it needs one)', input('header', { maxlength: 100, placeholder: 'X-API-Key' })),
                    field('Key', input('key', { type: 'password', maxlength: 4000, value: '', autocomplete: 'new-password', placeholder: source?.hasKey ? 'Saved. Leave empty to keep' : '' }))),
                field('Check for new data every (minutes)', input('minutes', { type: 'number', min: 1, max: 1440, value: source?.minutes ?? 15 })),
                message);
            form.addEventListener('submit', async e => {
                e.preventDefault();
                save.disabled = true;
                message.className = 'form-message';
                message.textContent = 'Asking the API…';
                try {
                    saved = (await Api.post('save_source', { source: { id: source?.id, ...Object.fromEntries(new FormData(form)) } })).source;
                    const i = this.sources.findIndex(s => s.id === saved.id);
                    if (i < 0) this.sources.push(saved); else this.sources[i] = saved;
                    dialog.close();
                } catch (error) {
                    message.className = 'form-message error';
                    message.textContent = error.message;
                    save.disabled = false;
                }
            });
            const dialog = UI.dialog({
                title: source ? 'Edit API' : 'Connect an API', body: form,
                footer: [h('button', { class: 'btn btn-ghost', onclick: () => dialog.close() }, 'Cancel'), save],
                onClose: () => resolve(saved)
            });
            form.elements.url.focus();
        });
    },

    /** Dropdown of APIs, ending with a way to add one. */
    sourceSelect(value, onchange, { none = null } = {}) {
        const NEW = '+';
        const select = h('select', { class: 'input', 'aria-label': 'API' });
        const draw = current => select.replaceChildren(
            ...(none !== null ? [h('option', { value: '' }, none)] : []),
            ...(current && !this.find(current) ? [h('option', { value: current }, 'Removed API')] : []),
            ...this.sources.map(s => h('option', { value: s.id }, s.name)),
            h('option', { value: NEW }, 'Connect another API…'));
        const set = v => { value = v; draw(v); select.value = v; };
        set(value);
        select.addEventListener('change', async () => {
            if (select.value !== NEW) { value = select.value; return onchange(value); }
            select.value = value;
            const source = await this.editSource();
            if (source) { set(source.id); onchange(source.id); }
        });
        return select;
    },

    // --- FIELD BUTTONS ---

    /** Buttons that insert {field} into whichever text box was used last. */
    fieldButtons(fields, inputs, filter = true) {
        let target = inputs[0];
        inputs.forEach(i => i.addEventListener('focus', () => { target = i; }));
        const list = h('div', { class: 'field-chips' }, fields.map(({ name, example }) => h('button', {
            type: 'button', title: `Add {${name}}`, dataset: { find: `${name} ${example}`.toLowerCase() },
            onclick: () => {
                target.setRangeText(`{${name}}`, target.selectionStart, target.selectionEnd, 'end');
                target.focus();
                target.dispatchEvent(new Event('input', { bubbles: true }));
                target.dispatchEvent(new Event('change', { bubbles: true }));
            }
        }, h('strong', {}, name), example)));
        if (!filter || fields.length < 12) return list;
        const search = h('input', { class: 'input', type: 'search', placeholder: `Search ${fields.length} values`, 'aria-label': 'Search values' });
        search.addEventListener('input', () => [...list.children].forEach(b => { b.hidden = !b.dataset.find.includes(search.value.toLowerCase()); }));
        return h('div', { class: 'field-search' }, search, list);
    },

    // --- CHARTS AND KEY FIGURES ---

    async openElement(element) {
        if (!this.sources.length && !await this.editSource()) return;
        const draft = Utils.clone(element);
        const chart = draft.type === 'chart';
        draft.live ||= { source: this.sources[0].id };

        const settings = h('div', { class: 'form-section' });
        const preview = h('div', { class: chart ? 'chart-preview' : 'metric-preview' });
        const message = h('p', { class: 'form-message', role: 'status' });
        const done = h('button', { class: 'btn btn-primary', disabled: true }, 'Use live data');
        let request = 0;

        const fail = text => { message.className = 'form-message error'; message.textContent = text; done.disabled = true; };
        const refresh = async () => {
            const mine = ++request;
            done.disabled = true;
            try {
                const { element: filled } = await Api.post('preview_element', { element: draft });
                if (mine !== request) return;
                Object.assign(draft, chart ? { chartData: filled.chartData } : { value: filled.value, delta: filled.delta });
                message.textContent = '';
                if (chart) ChartDataModal.renderPreview(draft, preview);
                else preview.replaceChildren(SlideRenderer.metric(draft));
                done.disabled = chart ? !draft.live.series?.length : !draft.live.value;
            } catch (error) { if (mine === request) fail(error.message); }
        };
        const refreshSoon = Utils.debounce(refresh, 300);

        const load = async () => {
            const mine = ++request;
            done.disabled = true;
            message.className = 'form-message';
            message.textContent = 'Asking the API…';
            settings.replaceChildren();
            try {
                const found = await Api.post('inspect_source', { id: draft.live.source });
                if (mine !== request) return;
                message.textContent = '';
                if (chart && !found.tables.length) return fail('This API has no list with numbers in it, so there is nothing to draw. A key figure can still use its single values.');
                settings.replaceChildren(...(chart ? this.chartSettings(draft, found.tables, refreshSoon) : this.metricSettings(draft, found.fields, refreshSoon)));
                refresh();
            } catch (error) { if (mine === request) fail(error.message); }
        };

        done.addEventListener('click', () => {
            const target = AppState.element(element.id);
            if (target) {
                Object.assign(target, chart ? { live: draft.live, chartData: draft.chartData, chartOptions: draft.chartOptions || {} } : { live: draft.live, value: draft.value, delta: draft.delta });
                Editor.changed();
            }
            dialog.close();
        });
        const dialog = UI.dialog({
            title: chart ? 'Live data for this chart' : 'Live data for this figure', size: 'medium',
            body: [
                h('label', { class: 'field' }, h('span', {}, 'API'), this.sourceSelect(draft.live.source, id => { draft.live = { source: id }; load(); })),
                settings, message, preview
            ],
            footer: [
                element.live ? h('button', {
                    class: 'btn btn-ghost', onclick: () => {
                        delete AppState.element(element.id)?.live;
                        Editor.changed();
                        dialog.close();
                        UI.toast('Live data stopped. The current numbers stay and can be edited.');
                    }
                }, 'Stop live data') : null,
                h('span', { class: 'spacer' }),
                h('button', { class: 'btn btn-ghost', onclick: () => dialog.close() }, 'Cancel'), done
            ].filter(Boolean),
            onClose: () => { request++; preview.querySelector('canvas')?.chart?.destroy(); }
        });
        load();
    },

    metricSettings(draft, fields, changed) {
        const live = draft.live;
        live.value ??= '';
        live.delta ??= '';
        const input = (key, label, placeholder, hint) => {
            const box = h('input', { class: 'input', name: key, value: live[key], placeholder, autocomplete: 'off', oninput: () => { live[key] = box.value; changed(); } });
            return [box, h('label', { class: 'field' }, h('span', {}, label), box, hint ? h('small', {}, hint) : null)];
        };
        const [value, valueField] = input('value', 'Value', 'Click a value below');
        const [delta, deltaField] = input('delta', 'Change (optional)', draft.delta || '');
        return [
            h('div', { class: 'two-col top' }, valueField, deltaField),
            h('p', { class: 'muted' }, 'You can add your own text around a value, such as £{sales}M. Add :1 for one decimal, as in {sales:1}.'),
            this.fieldButtons(fields, [value, delta])
        ];
    },

    chartSettings(draft, tables, changed) {
        const live = draft.live;
        const out = h('div', { class: 'form-section' });
        const select = (label, value, options, set) => h('label', { class: 'field' }, h('span', {}, label),
            h('select', { class: 'input', onchange: e => { set(e.target.value); changed(); } }, options.map(([v, text]) => h('option', { value: v, selected: v === value }, text))));

        const pickTable = path => {
            const table = tables.find(t => t.path === path) || tables[0];
            if (live.path !== table.path || !live.series) {
                const label = table.fields.find(f => !f.numeric) || table.fields[0];
                // Ids are numbers too, but nobody wants them drawn.
                const numeric = table.fields.filter(f => f.numeric && f !== label);
                const first = numeric.find(f => !/(^|[._])id$/i.test(f.name)) || numeric[0] || table.fields.find(f => f.numeric);
                Object.assign(live, { path: table.path, label: label.name, series: [{ field: first.name, name: this.title(first.name) }], limit: live.limit || 12, take: live.take || 'first', reverse: !!live.reverse });
            }
            drawTable(table);
        };
        const drawTable = table => {
            const rows = table.fields.filter(f => f.numeric).map(f => {
                const now = live.series.find(s => s.field === f.name);
                const name = h('input', { class: 'input', value: now?.name || this.title(f.name), 'aria-label': `Name for ${f.name}`, disabled: !now });
                const pick = h('input', { type: 'checkbox', checked: !!now });
                const apply = () => {
                    name.disabled = !pick.checked;
                    const rest = live.series.filter(s => s.field !== f.name);
                    const mine = live.series.find(s => s.field === f.name);
                    if (mine && pick.checked) mine.name = name.value || f.name;
                    else {
                        // Two series cannot be told apart without a legend.
                        if (pick.checked && live.series.length === 1) (draft.chartOptions ||= {}).showLegend = true;
                        live.series = pick.checked ? [...rest, { field: f.name, name: name.value || f.name }] : rest;
                    }
                    changed();
                };
                pick.addEventListener('change', apply);
                name.addEventListener('input', apply);
                return h('div', { class: 'series-row' }, h('label', { class: 'check-row' }, pick, h('span', {}, f.name), h('small', {}, f.example)), name);
            });
            const limit = h('input', { class: 'input', type: 'number', min: 1, max: 100, value: live.limit, oninput: () => { live.limit = Utils.clamp(parseInt(limit.value, 10) || 12, 1, 100); changed(); } });
            out.replaceChildren(
                h('div', { class: 'field' }, h('span', {}, 'Numbers to draw'), h('div', { class: 'series-list' }, rows)),
                select('Labels', live.label, table.fields.map(f => [f.name, `${f.name} (${f.example})`]), v => { live.label = v; }),
                h('div', { class: 'two-col' },
                    select('Use the', live.take, [['first', 'First rows'], ['last', 'Last rows']], v => { live.take = v; }),
                    h('label', { class: 'field' }, h('span', {}, `Number of rows (${table.count} available)`), limit)),
                h('label', { class: 'check-row' }, h('input', { type: 'checkbox', checked: live.reverse, onchange: e => { live.reverse = e.target.checked; changed(); } }), 'Reverse the order (for lists that start with the newest)'));
        };
        pickTable(live.path);
        return [
            tables.length > 1 ? select('List', live.path, tables.map(t => [t.path, `${t.path || 'Whole response'} (${t.count} rows)`]), pickTable) : null,
            out
        ].filter(Boolean);
    },

    /** "net_sales" -> "Net sales" */
    title(name) {
        const text = name.split('.').pop().replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
        return text === 'value' ? 'Value' : text[0].toUpperCase() + text.slice(1);
    }
};

window.LiveData = LiveData;
