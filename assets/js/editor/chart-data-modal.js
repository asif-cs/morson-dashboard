/**
 * File: assets/js/editor/chart-data-modal.js
 * Description: Spreadsheet editor for chart data, with a live preview, paste from Excel or
 * Google Sheets, and drag-to-reorder rows and columns. The slide changes only on Done.
 */

const ChartDataModal = {
    PALETTE: ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'],
    el: null,
    drag: null,

    open(element) {
        this.el = Utils.clone(element);
        const d = this.el.chartData ||= { labels: [], datasets: [] };
        this.el.chartOptions ||= {};
        for (const ds of d.datasets) ds.data = d.labels.map((_, i) => ds.data?.[i] ?? null);

        this.table = h('div', { class: 'sheet-wrap' });
        this.preview = h('div', { class: 'chart-preview' });
        const dialog = UI.dialog({
            title: 'Chart data',
            size: 'large',
            body: h('div', { class: `chart-editor ${this.el.live ? 'is-live' : ''}` },
                h('div', { class: 'chart-editor-main' },
                    this.el.live ? h('p', { class: 'muted' }, 'These numbers come from live data. You can still change the colours, series names and options.') : h('div', { class: 'sheet-toolbar' },
                        h('button', { class: 'btn btn-secondary btn-sm', onclick: () => this.addRow() }, Utils.icon('add'), 'Row'),
                        h('button', { class: 'btn btn-secondary btn-sm', onclick: () => this.addSeries() }, Utils.icon('add'), 'Series'),
                        h('span', { class: 'muted' }, 'Paste cells from Excel or Google Sheets. Drag the grips to reorder.')),
                    this.table),
                h('div', { class: 'chart-editor-side' }, this.preview, this.options())),
            footer: [
                h('button', { class: 'btn btn-ghost', onclick: () => dialog.close() }, 'Cancel'),
                h('button', {
                    class: 'btn btn-primary', onclick: () => {
                        Object.assign(AppState.element(this.el.id), { chartData: this.el.chartData, chartOptions: this.el.chartOptions, ...(this.el.live ? { live: this.el.live } : {}) });
                        dialog.close();
                        Editor.changed();
                    }
                }, 'Done')
            ],
            onClose: () => this.preview.querySelector('canvas')?.chart?.destroy()
        });
        this.draw();
    },

    get data() { return this.el.chartData; },
    get byCategory() {
        return SlideRenderer.CATEGORICAL.includes(this.el.chartType) || (this.data.datasets.length === 1 && Array.isArray(this.data.datasets[0].backgroundColor) && new Set(this.data.datasets[0].backgroundColor).size > 1);
    },

    colourByCategory(el) {
        const d = el.chartData;
        d.datasets.forEach(ds => {
            const now = [].concat(ds.backgroundColor);
            const varied = new Set(now).size > 1;
            ds.backgroundColor = d.labels.map((_, i) => (varied && now[i]) || this.PALETTE[i % this.PALETTE.length]);
        });
    },

    // --- TABLE ---

    draw() {
        this.drawTable();
        this.drawPreview();
    },

    drawPreview() {
        this.renderPreview(this.el, this.preview);
    },

    /** Draw a chart element at dialog size inside host. */
    renderPreview(el, host) {
        host.querySelector('canvas')?.chart?.destroy();
        const s = el.styles || {};
        const frame = h('div', { style: { fontSize: '14px', height: '100%' } }, h('canvas'));
        // White text on glass would vanish here, so sit the preview on something like the slide.
        host.style.background = Utils.parseColor(s.backgroundColor || 'transparent').alpha > 0.5 ? s.backgroundColor
            : AppState.slide.backgroundImage ? '#8b90a0' : AppState.slide.backgroundColor;
        host.replaceChildren(frame);
        const k = 380 / el.width;
        const o = el.chartOptions || {};
        const scaled = {
            ...el,
            styles: { ...s, fontSize: Math.max(9, (parseFloat(s.fontSize) || 16) * k * 1.2) },
            chartOptions: { ...o, axisFontSize: o.axisFontSize ? Math.max(8, o.axisFontSize * k * 1.2) : null, legendFontSize: o.legendFontSize ? Math.max(8, o.legendFontSize * k * 1.2) : null }
        };
        SlideRenderer.mount(frame, scaled);
    },

    drawTable() {
        const d = this.data, byCategory = this.byCategory;
        const swatch = (label, value, set) => {
            const input = h('input', { type: 'color', value: Utils.parseColor(value, this.PALETTE[0]).hex, 'aria-label': label });
            const node = h('label', { class: 'swatch small', style: { backgroundColor: input.value } }, input);
            input.addEventListener('input', () => { node.style.backgroundColor = input.value; set(input.value); this.drawPreview(); });
            return node;
        };
        const remove = (label, run) => h('button', { class: 'icon-btn small', 'aria-label': label, title: label, onclick: run }, Utils.icon('close'));
        const grip = () => h('span', { class: 'grip', 'aria-hidden': 'true' }, Utils.icon('drag_indicator'));
        const head = (kind, index, ...children) => {
            const cell = h('th', { scope: kind === 'series' ? 'col' : 'row' }, h('div', { class: 'head-cell' }, children));
            this.makeSortable(cell, kind, index);
            return cell;
        };

        const header = h('tr', {}, h('td', { class: 'corner' }), d.datasets.map((ds, c) => head('series', c,
            grip(),
            byCategory ? null : swatch(`Colour of ${ds.label}`, [].concat(ds.borderColor || ds.backgroundColor)[0], v => { ds.backgroundColor = v; ds.borderColor = v; }),
            this.cell(ds.label || '', -1, c, v => { ds.label = v; if (this.el.live) this.el.live.series[c].name = v; }, 'Series name'),
            d.datasets.length > 1 ? remove(`Remove ${ds.label}`, () => { d.datasets.splice(c, 1); this.draw(); }) : null)));

        const rows = d.labels.map((label, r) => h('tr', {},
            head('row', r,
                grip(),
                byCategory && d.datasets[0] ? swatch(`Colour of ${label}`, [].concat(d.datasets[0].backgroundColor)[r], v => {
                    d.datasets.forEach(ds => { ds.backgroundColor = d.labels.map((_, i) => i === r ? v : [].concat(ds.backgroundColor)[i] || this.PALETTE[i % this.PALETTE.length]); });
                }) : null,
                this.cell(label, r, -1, v => { d.labels[r] = v; }, 'Label'),
                d.labels.length > 1 ? remove(`Remove ${label}`, () => this.removeRow(r)) : null),
            d.datasets.map((ds, c) => h('td', {}, this.cell(ds.data[r] ?? '', r, c, v => { ds.data[r] = this.number(v); }, `${ds.label}, ${label}`, true)))));

        this.table.replaceChildren(h('table', { class: 'sheet' }, h('thead', {}, header), h('tbody', {}, rows)));
    },

    cell(value, r, c, set, label, numeric = false) {
        const input = h('input', { value: String(value), 'aria-label': label, inputmode: numeric ? 'decimal' : null, dataset: { r, c }, class: numeric ? 'numeric' : '' });
        input.addEventListener('input', () => {
            set(input.value);
            input.classList.toggle('invalid', numeric && input.value.trim() !== '' && this.number(input.value) === null);
            this.drawPreview();
        });
        input.addEventListener('focus', () => input.select());
        if (this.el.live) {
            input.readOnly = r >= 0;
            return input;
        }
        input.addEventListener('paste', e => this.paste(e, r, c));
        input.addEventListener('keydown', e => {
            const step = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!step) return;
            e.preventDefault();
            if (e.key === 'Enter' && r === this.data.labels.length - 1) this.addRow();
            this.focus(r + step, c);
        });
        return input;
    },

    focus(r, c) {
        this.table.querySelector(`input[data-r="${r}"][data-c="${c}"]`)?.focus();
    },

    /** "£1,250.5", "12%" and "(40)" all become numbers. Blank or unreadable becomes a gap. */
    number(text) {
        const t = String(text).trim();
        const n = parseFloat(t.replace(/[^\d.\-]/g, ''));
        if (!/\d/.test(t) || Number.isNaN(n)) return null;
        return /^\(.*\)$/.test(t) ? -Math.abs(n) : n;
    },

    // --- PASTE ---

    paste(e, r, c) {
        const text = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '');
        if (!/[\t\n]/.test(text)) return; // a single value: normal paste
        e.preventDefault();
        const rows = text.split('\n').map(line => line.split('\t'));
        const d = this.data;

        // A block with a header row and a label column replaces the whole table.
        const whole = rows.length > 1 && rows[0].length > 1
            && rows[0].slice(1).every(v => this.number(v) === null) && rows.slice(1).some(row => this.number(row[1]) !== null);
        if (whole) {
            const old = d.datasets;
            d.labels = rows.slice(1).map(row => row[0] || '');
            d.datasets = rows[0].slice(1).map((label, i) => ({
                ...(old[i] ? { ...old[i], backgroundColor: [].concat(old[i].backgroundColor)[0], borderColor: [].concat(old[i].borderColor)[0] } : this.series(i)),
                label, data: rows.slice(1).map(row => this.number(row[i + 1] ?? ''))
            }));
            if (SlideRenderer.CATEGORICAL.includes(this.el.chartType)) this.colourByCategory(this.el);
            this.draw();
            return;
        }

        rows.forEach((row, i) => row.forEach((value, j) => {
            const rr = r + i, cc = c + j;
            while (cc >= d.datasets.length) d.datasets.push(this.series(d.datasets.length));
            while (rr >= d.labels.length) this.pushRow();
            if (rr === -1 && cc >= 0) d.datasets[cc].label = value;
            else if (rr >= 0 && cc === -1) d.labels[rr] = value;
            else if (rr >= 0) d.datasets[cc].data[rr] = this.number(value);
        }));
        this.draw();
        this.focus(r, c);
    },

    // --- ROWS & SERIES ---

    series(i) {
        const color = this.PALETTE[i % this.PALETTE.length];
        return { label: `Series ${i + 1}`, data: this.data.labels.map(() => null), backgroundColor: color, borderColor: color };
    },

    pushRow() {
        const d = this.data, i = d.labels.length;
        const varied = this.byCategory;
        d.labels.push(`Item ${i + 1}`);
        d.datasets.forEach(ds => {
            ds.data.push(null);
            for (const key of ['backgroundColor', 'borderColor']) {
                if (Array.isArray(ds[key])) ds[key].push(varied ? this.PALETTE[i % this.PALETTE.length] : ds[key][0]);
            }
        });
    },

    addRow() {
        this.pushRow();
        this.draw();
        this.focus(this.data.labels.length - 1, -1);
    },

    addSeries() {
        this.data.datasets.push(this.series(this.data.datasets.length));
        this.draw();
        this.focus(-1, this.data.datasets.length - 1);
    },

    /** Every list that has one entry per row: labels, values and per-row colours. */
    rowLists() {
        const d = this.data;
        return [d.labels, ...d.datasets.flatMap(ds => [ds.data, ds.backgroundColor, ds.borderColor].filter(Array.isArray))];
    },

    removeRow(r) {
        this.rowLists().forEach(list => list.splice(r, 1));
        this.draw();
    },

    makeSortable(cell, kind, index) {
        const grip = cell.querySelector('.grip');
        grip.addEventListener('pointerdown', () => { cell.draggable = true; });
        grip.addEventListener('pointerup', () => { cell.draggable = false; });
        cell.addEventListener('dragstart', e => {
            this.drag = { kind, index };
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', '');
        });
        cell.addEventListener('dragend', () => { this.drag = null; cell.draggable = false; });
        cell.addEventListener('dragover', e => {
            if (this.drag?.kind !== kind) return;
            e.preventDefault();
            cell.classList.add('drop-target');
        });
        cell.addEventListener('dragleave', () => cell.classList.remove('drop-target'));
        cell.addEventListener('drop', e => {
            if (this.drag?.kind !== kind) return;
            e.preventDefault();
            const from = this.drag.index;
            const lists = kind === 'row' ? this.rowLists() : [this.data.datasets];
            lists.forEach(list => list.splice(index, 0, list.splice(from, 1)[0]));
            this.draw();
        });
    },

    // --- OPTIONS ---

    options() {
        const o = this.el.chartOptions;
        const set = (key, value) => { o[key] = value; this.drawPreview(); };
        const text = (key, label, placeholder = '') => h('label', { class: 'field' }, h('span', {}, label),
            h('input', { class: 'input', value: o[key] || '', placeholder, oninput: e => set(key, e.target.value) }));
        const check = (label, checked, apply) => h('label', { class: 'check-row' },
            h('input', { type: 'checkbox', checked, onchange: e => apply(e.target.checked) }), label);
        const color = (key, label, fallback) => h('div', { class: 'color-field' },
            ElementToolbar.color(label, o[key] || fallback, hex => set(key, hex)), h('span', {}, label));
        const shown = o.showLegend !== false && o.legendPosition !== 'hidden';

        return h('div', { class: 'chart-options' },
            text('title', 'Title'),
            h('div', { class: 'two-col' }, text('valuePrefix', 'Before values', '£'), text('valueSuffix', 'After values', 'M')),
            check('Show values on the chart', !!o.showValues, v => set('showValues', v)),
            check('Show legend', shown, v => { o.legendPosition = v && o.legendPosition === 'hidden' ? 'top' : o.legendPosition; set('showLegend', v); }),
            h('div', { class: 'two-col' },
                h('label', { class: 'field' }, h('span', {}, 'Legend position'),
                    h('select', { class: 'input', onchange: e => set('legendPosition', e.target.value) },
                        ['top', 'bottom', 'left', 'right'].map(v => h('option', { value: v, selected: v === (o.legendPosition || 'top') }, v[0].toUpperCase() + v.slice(1))))),
                h('label', { class: 'field' }, h('span', {}, 'Label size'),
                    h('input', {
                        class: 'input', type: 'number', min: 8, max: 96, placeholder: 'Auto', value: o.axisFontSize || '',
                        oninput: e => { o.legendFontSize = e.target.value; set('axisFontSize', e.target.value); }
                    }))),
            h('div', { class: 'color-fields' }, color('titleColor', 'Title', '#000000'), color('legendColor', 'Legend', '#000000'), color('axisColor', 'Labels', '#666666')));
    }
};

window.ChartDataModal = ChartDataModal;
