/**
 * File: assets/js/editor/element_properties.js
 * Description: The floating toolbar above the selection, and its Style and Content popovers.
 */

const FONTS = [
    ['Poppins', 'Poppins, sans-serif'], ['Arial', 'Arial, Helvetica, sans-serif'], ['Verdana', 'Verdana, Geneva, sans-serif'],
    ['Georgia', 'Georgia, serif'], ['Times', '"Times New Roman", Times, serif'], ['Courier', '"Courier New", Courier, monospace']
];

const CHART_TYPES = [
    ['bar', 'Columns'], ['bar-h', 'Bars'], ['bar-stacked', 'Stacked columns'], ['line', 'Line'], ['area', 'Area'],
    ['pie', 'Pie'], ['doughnut', 'Doughnut'], ['radar', 'Radar'], ['polarArea', 'Polar area']
];

const ElementToolbar = {
    hidden: false,
    range: null,

    get bar() { return document.getElementById('contextToolbar'); },
    get editing() { return Editor.canvas.editing; },

    init() {
        // Remember the text selection, because using an input in the toolbar takes it away.
        document.addEventListener('selectionchange', () => {
            const s = getSelection();
            if (!this.editing || !s.rangeCount || !this.editing.content.contains(s.anchorNode)) return;
            this.range = s.getRangeAt(0).cloneRange();
            for (const cmd of ['bold', 'italic', 'underline']) {
                this.bar.querySelector(`[data-cmd="${cmd}"]`)?.classList.toggle('active', document.queryCommandState(cmd));
            }
        });
    },

    position() {
        const bar = this.bar, canvas = Editor.canvas;
        const show = canvas && canvas.selection.size > 0 && !this.hidden;
        bar.hidden = !show;
        if (!show) return;
        const b = canvas.bounds(canvas.selected);
        const x = canvas.origin.x + b.x * canvas.scale, top = canvas.origin.y + b.y * canvas.scale;
        const bottom = top + b.h * canvas.scale;
        const { clientWidth: w, clientHeight: height } = canvas.viewport;
        let y = top - bar.offsetHeight - 14;
        if (y < 8) y = bottom + 14;
        y = Utils.clamp(y, 8, Math.max(8, height - bar.offsetHeight - 8));
        bar.style.transform = `translate(${Math.round(Utils.clamp(x, 8, Math.max(8, w - bar.offsetWidth - 8)))}px, ${Math.round(y)}px)`;
    },

    // --- BUILDING BLOCKS ---

    button(icon, title, run, { active = false, cmd = null, danger = false, popup = false } = {}) {
        return h('button', {
            class: `ctx-btn ${active ? 'active' : ''} ${danger ? 'danger' : ''}`, title, 'aria-label': title,
            'aria-haspopup': popup, dataset: cmd ? { cmd } : {},
            onmousedown: e => e.preventDefault(), // keep the text selection
            onclick: e => run(e.currentTarget)
        }, Utils.icon(icon));
    },

    separator: () => h('div', { class: 'ctx-separator' }),

    select(label, value, options, onchange) {
        return h('select', { class: 'ctx-select', 'aria-label': label, title: label, onchange: e => onchange(e.target.value) },
            options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
    },

    color(label, value, set) {
        const { hex, alpha } = Utils.parseColor(value, '#000000');
        const input = h('input', { type: 'color', value: hex, 'aria-label': label });
        const swatch = h('label', { class: 'swatch', title: label, style: { backgroundColor: value || hex } }, input);
        input.addEventListener('input', () => { swatch.style.backgroundColor = input.value; set(input.value, alpha, false); });
        input.addEventListener('change', () => set(input.value, alpha, true));
        return swatch;
    },

    /** Change the selected element. final = false gives live feedback without an undo step. */
    set(el, path, value, final = true) {
        // Undo can replace the data while a popover is open, so always look the element up again.
        const target = AppState.element(el.id);
        if (!target) return;
        const keys = path.split('.');
        const last = keys.pop();
        const owner = keys.reduce((o, k) => (o[k] ||= {}), target);
        owner[last] = value;
        Editor.canvas.render();
        if (final) AppState.commit();
    },

    // --- TOOLBAR ---

    render() {
        const bar = this.bar, selected = Editor.canvas.selected;
        if (!selected.length) return this.position();
        const el = selected[0];
        const parts = [];

        if (selected.length === 1 && !el.locked) {
            if (SlideRenderer.isText(el)) parts.push(...this.textControls(el));
            if (el.type === 'image') parts.push(...this.imageControls(el));
            if (el.type === 'chart') parts.push(...this.chartControls(el));
            if (el.type === 'metric') parts.push(this.button('edit', 'Edit figure', b => this.openMetric(b, el), { popup: true }), this.liveButton(el), ...this.fontControls(el));
            if (el.type === 'clock') parts.push(...this.clockControls(el));
            if (el.type === 'shape') parts.push(
                this.select('Shape', el.shape || 'rect', [['rect', 'Rectangle'], ['ellipse', 'Ellipse']], v => this.set(el, 'shape', v)),
                this.color('Fill', el.styles.backgroundColor, (hex, a, final) => this.set(el, 'styles.backgroundColor', Utils.toRgba(hex, a || 1), final)));
            if (!this.editing) parts.push(this.button('palette', 'Style', b => this.openStyle(b, el), { popup: true }));
        } else if (selected.length > 1) {
            parts.push(h('span', { class: 'ctx-label' }, `${selected.length} selected`));
        }

        if (!this.editing) {
            const locked = selected.every(s => s.locked);
            if (parts.length) parts.push(this.separator());
            if (!locked) parts.push(this.button('layers', 'Arrange', b => UI.menu(b, LayoutTools.arrangeItems()), { popup: true }));
            if (!locked) parts.push(this.button('content_copy', 'Duplicate', () => Editor.duplicate()));
            parts.push(this.button(locked ? 'lock' : 'lock_open', locked ? 'Unlock' : 'Lock', () => Editor.toggleLock(), { active: locked }));
            if (!locked) parts.push(this.button('delete', 'Delete', () => Editor.deleteSelected(), { danger: true }));
        }
        bar.replaceChildren(...parts);
        this.position();
    },

    // --- TEXT ---

    /** While typing, format the highlighted text. Otherwise format the whole box. */
    format(el, command, value, property, objectValue) {
        if (this.editing) {
            const s = getSelection();
            if (this.range) { s.removeAllRanges(); s.addRange(this.range); }
            document.execCommand('styleWithCSS', false, true);
            document.execCommand(command, false, value);
            Editor.canvas.drawOverlay();
            return;
        }
        this.stripInline(el, property);
        this.set(el, `styles.${property}`, objectValue);
        this.render();
    },

    /** Remove formatting inside the text that would override a change to the whole box. */
    stripInline(el, property) {
        const target = AppState.element(el.id);
        if (!target?.content) return;
        const body = new DOMParser().parseFromString(target.content, 'text/html').body;
        const tags = { fontWeight: 'b,strong', fontStyle: 'i,em', textDecoration: 'u' }[property];
        body.querySelectorAll('*').forEach(n => {
            n.style[property] = '';
            if (property === 'color') n.removeAttribute('color');
            if (property === 'fontSize') n.removeAttribute('size');
            if (property === 'fontFamily') n.removeAttribute('face');
            if (!n.getAttribute('style')) n.removeAttribute('style');
        });
        if (tags) body.querySelectorAll(tags).forEach(n => n.replaceWith(...n.childNodes));
        target.content = body.innerHTML;
    },

    fontControls(el) {
        const s = el.styles;
        const family = FONTS.find(([, v]) => v === s.fontFamily)?.[1] || FONTS[0][1];
        const size = h('input', { type: 'number', class: 'ctx-number', min: 6, max: 600, value: parseFloat(s.fontSize) || 16, 'aria-label': 'Font size', title: 'Font size' });
        size.addEventListener('change', () => {
            const px = Utils.clamp(parseFloat(size.value) || 16, 6, 600);
            if (!this.editing) {
                this.stripInline(el, 'fontSize');
                return this.set(el, 'styles.fontSize', `${px}px`);
            }
            // execCommand only knows sizes 1 to 7, so mark the range with 7 and swap in the real size.
            const selection = getSelection();
            if (this.range) { selection.removeAllRanges(); selection.addRange(this.range); }
            document.execCommand('styleWithCSS', false, false);
            document.execCommand('fontSize', false, '7');
            this.editing.content.querySelectorAll('font[size="7"]').forEach(f => { f.removeAttribute('size'); f.style.fontSize = `${px}px`; });
            Editor.canvas.drawOverlay();
        });
        return [
            this.select('Font', family, FONTS.map(([name, v]) => [v, name]), v => this.format(el, 'fontName', v, 'fontFamily', v)),
            size,
            this.color('Text colour', s.color, (hex, _a, final) => {
                if (this.editing) { if (final) this.format(el, 'foreColor', hex); return; }
                if (final) this.stripInline(el, 'color');
                this.set(el, 'styles.color', hex, final);
            })
        ];
    },

    textControls(el) {
        const s = el.styles;
        const toggle = (cmd, icon, title, property, on, off = 'normal') => {
            const active = s[property] === on || (property === 'fontWeight' && parseInt(s[property], 10) >= 600);
            return this.button(icon, title, () => this.format(el, cmd, null, property, active ? off : on), { active, cmd });
        };
        const align = side => this.button(`format_align_${side}`, `Align ${side}`,
            () => this.format(el, `justify${side[0].toUpperCase()}${side.slice(1)}`, null, 'textAlign', side), { active: (s.textAlign || 'left') === side });
        return [
            ...this.fontControls(el),
            this.separator(),
            toggle('bold', 'format_bold', 'Bold', 'fontWeight', 'bold'),
            toggle('italic', 'format_italic', 'Italic', 'fontStyle', 'italic'),
            toggle('underline', 'format_underlined', 'Underline', 'textDecoration', 'underline', 'none'),
            this.separator(),
            align('left'), align('center'), align('right'),
            this.editing ? this.button('format_list_bulleted', 'Bulleted list', () => this.format(el, 'insertUnorderedList')) : null
        ].filter(Boolean);
    },

    // --- OTHER TYPES ---

    imageControls(el) {
        const contain = el.styles.objectFit === 'contain';
        return [
            this.button('add_photo_alternate', 'Choose image', () => Editor.chooseImage(el)),
            this.button(contain ? 'crop_free' : 'crop', contain ? 'Fill the frame' : 'Show the whole image',
                () => { this.set(el, 'styles.objectFit', contain ? 'cover' : 'contain'); this.render(); })
        ];
    },

    chartKind(el) {
        const o = el.chartOptions || {};
        if (el.chartType === 'line') return o.area ? 'area' : 'line';
        if ((el.chartType || 'bar') === 'bar') return o.stacked ? 'bar-stacked' : o.indexAxis === 'y' ? 'bar-h' : 'bar';
        return el.chartType;
    },

    setChartKind(el, kind) {
        const target = AppState.element(el.id);
        const o = target.chartOptions ||= {};
        o.area = kind === 'area';
        o.stacked = kind === 'bar-stacked';
        o.indexAxis = kind === 'bar-h' ? 'y' : 'x';
        target.chartType = kind.startsWith('bar') ? 'bar' : kind === 'area' ? 'line' : kind;
        // Slices need a colour each; bars and lines are fine with one per series.
        if (SlideRenderer.CATEGORICAL.includes(target.chartType)) ChartDataModal.colourByCategory(target);
        Editor.changed();
    },

    chartControls(el) {
        return [
            this.select('Chart type', this.chartKind(el), CHART_TYPES, kind => this.setChartKind(el, kind)),
            this.button('table_chart', 'Edit data', () => ChartDataModal.open(el)),
            this.liveButton(el)
        ];
    },

    liveButton(el) {
        return this.button('sync', el.live ? 'Live data (on)' : 'Live data', () => LiveData.openElement(el), { active: !!el.live });
    },

    clockControls(el) {
        return [
            this.select('Show', el.format || 'time', [['time', 'Time'], ['date', 'Date'], ['datetime', 'Date and time']], v => this.set(el, 'format', v)),
            this.button('schedule', el.hour12 ? 'Use 24-hour clock' : 'Use 12-hour clock', () => { this.set(el, 'hour12', !el.hour12); this.render(); }, { active: !!el.hour12 }),
            ...this.fontControls(el)
        ];
    },

    openMetric(anchor, el) {
        const field = (key, label, placeholder) => h('label', { class: 'field' }, h('span', {}, label),
            h('input', {
                class: 'input', value: el[key] || '', placeholder, disabled: !!(key === 'label' ? '' : el.live?.[key]),
                oninput: e => this.set(el, key, e.target.value, false), onchange: () => AppState.commit()
            }));
        const color = h('select', { class: 'input', onchange: e => this.set(el, 'deltaColor', e.target.value) },
            [['', 'Up is good'], ['inverse', 'Down is good'], ['none', 'No colour']].map(([v, t]) => h('option', { value: v, selected: v === (el.deltaColor || '') }, t)));
        const pop = UI.popover(anchor, [
            field('label', 'Label', 'Revenue'), field('value', 'Value', '£375M'), field('delta', 'Change', '+7.5%'),
            h('label', { class: 'field' }, h('span', {}, 'Change colour'), color),
            el.live ? h('p', { class: 'muted' }, 'Greyed-out values come from live data.') : null
        ], { className: 'form-popover' });
        pop?.querySelector('input').select();
    },

    // --- STYLE POPOVER ---

    openStyle(anchor, el) {
        const s = el.styles;
        const bg = Utils.parseColor(s.backgroundColor || 'transparent');
        const border = Utils.parseColor(s.borderColor, '#000000');

        const slider = (label, value, min, max, unit, apply) => {
            const out = h('output', {}, `${value}${unit}`);
            const input = h('input', { type: 'range', min, max, value });
            input.addEventListener('input', () => { out.textContent = `${input.value}${unit}`; apply(+input.value, false); });
            input.addEventListener('change', () => apply(+input.value, true));
            return h('label', { class: 'slider-row' }, h('span', {}, label), input, out);
        };
        const number = (label, value, apply) => h('label', { class: 'number-field' }, h('span', {}, label),
            h('input', { type: 'number', class: 'input', value, onchange: e => apply(parseFloat(e.target.value) || 0) }));
        const setBg = final => this.set(el, 'styles.backgroundColor', bg.alpha ? Utils.toRgba(bg.hex, bg.alpha) : 'transparent', final);
        const opacity = slider('Opacity', Math.round(bg.alpha * 100), 0, 100, '%', (v, final) => { bg.alpha = v / 100; setBg(final); });

        const focus = (s.objectPosition || '50% 50%').split(' ').map(parseFloat);
        const setFocus = final => this.set(el, 'styles.objectPosition', `${focus[0]}% ${focus[1]}%`, final);

        UI.popover(anchor, [
            h('h3', {}, el.type === 'shape' ? 'Fill' : 'Background'),
            h('div', { class: 'slider-row' }, h('span', {}, 'Colour'), this.color('Background colour', bg.hex, (hex, _a, final) => {
                bg.hex = hex;
                if (!bg.alpha) { bg.alpha = 1; opacity.querySelector('input').value = 100; opacity.querySelector('output').textContent = '100%'; }
                setBg(final);
            })),
            opacity,
            slider('Glass blur', parseInt(String(s.backdropFilter || '').replace(/\D/g, ''), 10) || 0, 0, 40, 'px',
                (v, final) => this.set(el, 'styles.backdropFilter', v ? `blur(${v}px)` : 'none', final)),
            el.type === 'image' ? [
                h('h3', {}, 'Crop position'),
                slider('Across', focus[0], 0, 100, '%', (v, final) => { focus[0] = v; setFocus(final); }),
                slider('Down', focus[1], 0, 100, '%', (v, final) => { focus[1] = v; setFocus(final); })
            ] : null,
            h('h3', {}, 'Border and shape'),
            slider('Corners', parseFloat(s.borderRadius) || 0, 0, 120, 'px', (v, final) => this.set(el, 'styles.borderRadius', `${v}px`, final)),
            slider('Border', parseFloat(s.borderWidth) || 0, 0, 24, 'px', (v, final) => this.set(el, 'styles.borderWidth', v, final)),
            h('div', { class: 'slider-row' }, h('span', {}, 'Border colour'), this.color('Border colour', border.hex, (hex, _a, final) => this.set(el, 'styles.borderColor', hex, final))),
            el.type === 'shape' ? null : slider('Padding', parseFloat(s.padding) || 0, 0, 120, 'px', (v, final) => this.set(el, 'styles.padding', `${v}px`, final)),
            h('label', { class: 'slider-row' }, h('span', {}, 'Shadow'),
                h('select', { class: 'input', onchange: e => this.set(el, 'styles.shadow', e.target.value) },
                    [['', 'None'], ['soft', 'Soft'], ['strong', 'Strong']].map(([v, t]) => h('option', { value: v, selected: v === (s.shadow || '') }, t)))),
            slider('Visibility', Math.round((s.opacity ?? 1) * 100), 5, 100, '%', (v, final) => this.set(el, 'styles.opacity', v / 100, final)),
            h('h3', {}, 'Position and size'),
            h('div', { class: 'number-grid' },
                number('X', el.x, v => this.set(el, 'x', Math.round(v))), number('Y', el.y, v => this.set(el, 'y', Math.round(v))),
                number('Width', el.width, v => this.set(el, 'width', Math.max(2, Math.round(v)))), number('Height', el.height, v => this.set(el, 'height', Math.max(2, Math.round(v)))))
        ].flat().filter(Boolean), { className: 'style-popover' });
    }
};

window.ElementToolbar = ElementToolbar;
