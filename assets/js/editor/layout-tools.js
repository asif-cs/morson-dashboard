/**
 * File: assets/js/editor/layout-tools.js
 * Description: Align, distribute, layer order, and the layers list.
 */

const LayoutTools = {
    /** One element aligns to the slide; several align to each other. */
    align(edge) {
        const canvas = Editor.canvas;
        const items = canvas.selected.filter(el => !el.locked);
        if (!items.length) return;
        const area = items.length > 1 ? canvas.bounds(items) : { x: 0, y: 0, w: STAGE.width, h: STAGE.height };
        for (const el of items) {
            const { w, h: height } = canvas.box(el);
            if (edge === 'left') el.x = area.x;
            if (edge === 'center') el.x = Math.round(area.x + (area.w - w) / 2);
            if (edge === 'right') el.x = area.x + area.w - w;
            if (edge === 'top') el.y = area.y;
            if (edge === 'middle') el.y = Math.round(area.y + (area.h - height) / 2);
            if (edge === 'bottom') el.y = area.y + area.h - height;
        }
        Editor.changed();
    },

    /** Equal gaps between three or more elements. */
    distribute(axis) {
        const canvas = Editor.canvas;
        const size = axis === 'x' ? 'w' : 'h';
        const items = canvas.selected.filter(el => !el.locked).sort((a, b) => a[axis] - b[axis]);
        if (items.length < 3) return;
        const area = canvas.bounds(items);
        const gap = (area[size] - items.reduce((sum, el) => sum + canvas.box(el)[size], 0)) / (items.length - 1);
        let at = area[axis];
        for (const el of items) {
            el[axis] = Math.round(at);
            at += canvas.box(el)[size] + gap;
        }
        Editor.changed();
    },

    /** action: front | forward | backward | back */
    layer(action) {
        const order = SlideRenderer.sorted(AppState.slide.elements);
        const chosen = Editor.canvas.selection;
        if (action === 'front' || action === 'back') {
            const moving = order.filter(el => chosen.has(el.id)), rest = order.filter(el => !chosen.has(el.id));
            order.splice(0, order.length, ...(action === 'front' ? [...rest, ...moving] : [...moving, ...rest]));
        } else {
            const up = action === 'forward';
            const indexes = order.map((_, i) => i);
            for (const i of up ? indexes.reverse() : indexes) {
                const j = up ? i + 1 : i - 1;
                if (chosen.has(order[i].id) && order[j] && !chosen.has(order[j].id)) [order[i], order[j]] = [order[j], order[i]];
            }
        }
        order.forEach((el, i) => { (el.styles ||= {}).zIndex = i + 1; });
        Editor.changed();
    },

    arrangeItems() {
        const count = Editor.canvas.selection.size;
        const item = (label, icon, run, extra = {}) => ({ label, icon, run, ...extra });
        return [
            item('Bring to front', 'vertical_align_top', () => this.layer('front'), { shortcut: ']' }),
            item('Bring forward', 'arrow_upward', () => this.layer('forward')),
            item('Send backward', 'arrow_downward', () => this.layer('backward')),
            item('Send to back', 'vertical_align_bottom', () => this.layer('back'), { shortcut: '[' }),
            '-',
            item('Align left', 'align_horizontal_left', () => this.align('left')),
            item('Align centre', 'align_horizontal_center', () => this.align('center')),
            item('Align right', 'align_horizontal_right', () => this.align('right')),
            item('Align top', 'align_vertical_top', () => this.align('top')),
            item('Align middle', 'align_vertical_center', () => this.align('middle')),
            item('Align bottom', 'align_vertical_bottom', () => this.align('bottom')),
            ...(count > 2 ? ['-',
                item('Space evenly across', 'horizontal_distribute', () => this.distribute('x')),
                item('Space evenly down', 'vertical_distribute', () => this.distribute('y'))] : [])
        ];
    },

    // --- LAYERS LIST ---

    describe(el) {
        const text = html => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.replace(/\*\*/g, '').trim();
        if (SlideRenderer.isText(el)) return [text(el.content) || 'Empty text', 'text_fields'];
        return {
            image: ['Image', 'image'],
            chart: [el.chartOptions?.title || 'Chart', 'bar_chart'],
            metric: [el.label || 'Key figure', 'speed'],
            clock: ['Clock', 'schedule'],
            shape: [el.shape === 'ellipse' ? 'Ellipse' : 'Rectangle', 'category']
        }[el.type] || [el.type, 'widgets'];
    },

    openLayers(anchor) {
        const list = h('div', { class: 'layer-list' });
        const draw = () => {
            const elements = SlideRenderer.sorted(AppState.slide.elements).reverse();
            list.replaceChildren(...(elements.length ? elements.map(el => {
                const [label, icon] = this.describe(el);
                return h('div', { class: `layer-row ${Editor.canvas.selection.has(el.id) ? 'selected' : ''}` },
                    h('button', {
                        class: 'layer-name',
                        onclick: e => { Editor.canvas.select(e.shiftKey ? [...Editor.canvas.selection, el.id] : [el.id]); draw(); }
                    }, Utils.icon(icon), h('span', {}, label)),
                    h('button', {
                        class: 'icon-btn small', title: el.locked ? 'Unlock' : 'Lock', 'aria-label': `${el.locked ? 'Unlock' : 'Lock'} ${label}`,
                        onclick: () => { el.locked = !el.locked; Editor.changed(); draw(); }
                    }, Utils.icon(el.locked ? 'lock' : 'lock_open')));
            }) : [h('p', { class: 'muted' }, 'Nothing on this slide yet.')]));
        };
        draw();
        UI.popover(anchor, [h('h3', {}, 'Layers'), list], { className: 'layers-popover' });
    }
};

window.LayoutTools = LayoutTools;
