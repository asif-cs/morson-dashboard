/**
 * File: assets/js/editor/canvas-manager.js
 * Description: The editing surface: rendering, selection, drag, resize, snapping, pan and zoom.
 *
 * Selection boxes and guides live in an overlay in screen pixels, so handles keep their size at
 * any zoom and selecting something never changes how the slide itself looks.
 */

class CanvasManager {
    constructor() {
        this.viewport = document.getElementById('canvasViewport');
        this.stage = document.getElementById('slideStage');
        this.overlay = document.getElementById('canvasOverlay');

        this.selection = new Set();
        this.rendered = new Map(); // element id -> { json, node }
        this.editing = null;       // { id, node, content }
        this.gesture = null;
        this.pointers = new Map();
        this.spaceHeld = false;

        this.zoom = 1;             // 1 = fit
        this.pan = { x: 0, y: 0 };
        this.bindEvents();
        this.layout();
    }

    get slide() { return AppState.slide; }
    get selected() { return this.slide.elements.filter(el => this.selection.has(el.id)); }
    node(id) { return this.rendered.get(id)?.node; }

    // --- RENDERING ---

    /** Bring the DOM in line with the data, touching only elements that changed. */
    render() {
        SlideRenderer.paintBackground(this.slide, this.stage);
        const alive = new Set(this.slide.elements.map(el => el.id));
        for (const [id, { node }] of this.rendered) {
            if (alive.has(id)) continue;
            SlideRenderer.destroy(node);
            this.rendered.delete(id);
            this.selection.delete(id);
        }
        for (const el of SlideRenderer.sorted(this.slide.elements)) {
            const json = JSON.stringify(el);
            const old = this.rendered.get(el.id);
            if (this.editing?.id === el.id) {
                SlideRenderer.applyStyles(old.node, el);
                old.json = null;
            } else if (old?.json !== json) {
                const content = ({ x, y, width, height, styles, ...rest }) => JSON.stringify(rest) + (el.type === 'text' || el.type === 'shape' ? '' : JSON.stringify(styles));
                if (old?.json && content(JSON.parse(old.json)) === content(el)) {
                    // Only moved, resized or restyled. Keep the node so charts are not rebuilt mid-drag.
                    SlideRenderer.applyStyles(old.node, el);
                    old.json = json;
                } else {
                    const node = SlideRenderer.createElement(el);
                    if (old) { old.node.before(node); SlideRenderer.destroy(old.node); }
                    else this.stage.append(node);
                    SlideRenderer.mount(node, el);
                    this.rendered.set(el.id, { json, node });
                }
            }
            this.node(el.id).classList.toggle('locked', !!el.locked);
        }
        // DOM order follows layer order; only move nodes when it is actually wrong.
        const order = SlideRenderer.sorted(this.slide.elements).map(el => this.node(el.id));
        if (!this.editing && order.some((node, i) => this.stage.children[i] !== node)) this.stage.append(...order);
        document.getElementById('canvasEmpty').hidden = this.slide.elements.length > 0;
        this.drawOverlay();
    }

    /** Box on the stage. A text panel can be taller than its stored height. */
    box(el) {
        return { x: el.x, y: el.y, w: el.width, h: Math.max(el.height, this.node(el.id)?.offsetHeight || 0) };
    }

    bounds(elements) {
        const boxes = elements.map(el => this.box(el));
        const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
        return { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
    }

    drawOverlay(guides = []) {
        const place = (node, b) => Object.assign(node.style, {
            left: `${this.origin.x + b.x * this.scale}px`, top: `${this.origin.y + b.y * this.scale}px`,
            width: `${b.w * this.scale}px`, height: `${b.h * this.scale}px`
        });
        const parts = [];
        const selected = this.selected;
        for (const el of selected) {
            const box = h('div', { class: `selection-box ${el.locked ? 'locked' : ''} ${this.editing ? 'editing' : ''}` });
            place(box, this.box(el));
            if (selected.length === 1 && !el.locked && !this.editing) {
                box.append(...['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(d => h('div', { class: `resize-handle ${d}`, dataset: { handle: d } })));
            }
            parts.push(box);
        }
        for (const g of guides) {
            const line = h('div', { class: 'guide' });
            place(line, g.axis === 'x' ? { x: g.at, y: 0, w: 0, h: STAGE.height } : { x: 0, y: g.at, w: STAGE.width, h: 0 });
            parts.push(line);
        }
        if (this.gesture?.type === 'marquee' && this.gesture.box) {
            const box = h('div', { class: 'marquee' });
            place(box, this.gesture.box);
            parts.push(box);
        }
        if (AppState.meta.ticker?.enabled) {
            const zone = h('div', { class: 'ticker-zone' }, this.scale > 0.3 ? h('span', {}, 'News ticker covers this area') : null);
            place(zone, { x: 0, y: STAGE.height - 60, w: STAGE.width, h: 60 });
            parts.unshift(zone);
        }
        this.overlay.replaceChildren(...parts);
        ElementToolbar.position();
    }

    // --- VIEW ---

    layout() {
        const { clientWidth: w, clientHeight: h } = this.viewport;
        const margin = w < 700 ? 16 : 48;
        const fit = Math.max(0.05, Math.min((w - margin * 2) / STAGE.width, (h - margin * 2) / STAGE.height));
        this.scale = fit * this.zoom;
        this.origin = {
            x: (w - STAGE.width * this.scale) / 2 + this.pan.x,
            y: (h - STAGE.height * this.scale) / 2 + this.pan.y
        };
        this.stage.style.transform = `translate(${this.origin.x}px, ${this.origin.y}px) scale(${this.scale})`;
        document.getElementById('zoomDisplay').textContent = `${Math.round(this.scale * 100)}%`;
        if (this.slide) this.drawOverlay();
    }

    /** Zoom while keeping the given screen point still. */
    zoomTo(zoom, clientX, clientY) {
        const r = this.viewport.getBoundingClientRect();
        const cx = (clientX ?? r.left + r.width / 2) - r.left, cy = (clientY ?? r.top + r.height / 2) - r.top;
        const before = { x: (cx - this.origin.x) / this.scale, y: (cy - this.origin.y) / this.scale };
        this.zoom = Utils.clamp(zoom, 0.25, 8);
        this.layout();
        this.pan.x += cx - (this.origin.x + before.x * this.scale);
        this.pan.y += cy - (this.origin.y + before.y * this.scale);
        this.layout();
    }

    fit() {
        this.zoom = 1;
        this.pan = { x: 0, y: 0 };
        this.layout();
    }

    toStage(e) {
        const r = this.viewport.getBoundingClientRect();
        return { x: (e.clientX - r.left - this.origin.x) / this.scale, y: (e.clientY - r.top - this.origin.y) / this.scale };
    }

    // --- EVENTS ---

    bindEvents() {
        const v = this.viewport;
        new ResizeObserver(() => this.layout()).observe(v);

        v.addEventListener('pointerdown', e => this.onDown(e));
        v.addEventListener('pointermove', e => this.onMove(e));
        v.addEventListener('pointerup', e => this.onUp(e));
        v.addEventListener('pointercancel', e => this.onUp(e));
        v.addEventListener('dblclick', e => {
            const el = this.hit(e);
            if (el && !el.locked) Editor.editContent(el);
        });
        v.addEventListener('contextmenu', e => {
            if (this.editing || e.target.closest('.floating-toolbar')) return;
            e.preventDefault();
            const el = this.hit(e, true);
            if (el && !this.selection.has(el.id)) this.select([el.id]);
            if (!el) this.select([]);
            Editor.contextMenu({ x: e.clientX, y: e.clientY });
        });
        v.addEventListener('wheel', e => {
            if (e.target.closest('.floating-toolbar')) return;
            e.preventDefault();
            if (e.ctrlKey || e.metaKey) this.zoomTo(this.zoom * Math.exp(-e.deltaY * 0.005), e.clientX, e.clientY);
            else {
                this.pan.x -= e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
                this.pan.y -= e.shiftKey && !e.deltaX ? 0 : e.deltaY;
                this.layout();
            }
        }, { passive: false });

        // Drop image files straight onto the slide.
        v.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
        v.addEventListener('drop', e => {
            const files = [...e.dataTransfer.files];
            if (!files.length) return;
            e.preventDefault();
            Editor.addImageFiles(files, this.toStage(e));
        });
    }

    /** The element under the pointer. Selection handles and boxes do not get in the way. */
    hit(e, includeLocked = false) {
        const node = document.elementsFromPoint(e.clientX, e.clientY)
            .map(n => n.closest('.canvas-element')).find(n => n && this.stage.contains(n) && (includeLocked || !n.classList.contains('locked')));
        return node ? AppState.element(node.dataset.elementId) : null;
    }

    onDown(e) {
        if (e.target.closest('.floating-toolbar')) return;
        if (this.editing) {
            if (this.editing.node.contains(e.target)) return;
            this.finishEditing();
        }
        if (e.button === 2) return;
        document.activeElement?.blur();
        e.preventDefault();
        this.viewport.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (this.pointers.size === 2) {
            this.cancelGesture();
            this.gesture = { type: 'pinch', ...this.pinch(), zoom: this.zoom };
            return;
        }

        const handle = e.target.dataset?.handle;
        const start = this.toStage(e);
        const base = { start, client: { x: e.clientX, y: e.clientY }, moved: false };

        if (e.button === 1 || this.spaceHeld) {
            this.gesture = { ...base, type: 'pan', pan: { ...this.pan } };
        } else if (handle) {
            const el = this.selected[0];
            this.gesture = { ...base, type: 'resize', handle, el, box: { x: el.x, y: el.y, w: el.width, h: this.box(el).h } };
        } else {
            const el = this.hit(e);
            if (el) {
                if (e.shiftKey) {
                    this.selection.has(el.id) ? this.selection.delete(el.id) : this.selection.add(el.id);
                    this.select([...this.selection]);
                } else if (!this.selection.has(el.id)) {
                    this.select([el.id]);
                }
                const moving = this.selected.filter(s => !s.locked);
                if (!moving.length) return;
                this.gesture = { ...base, type: 'drag', hit: el.id, bounds: this.bounds(moving), items: moving.map(s => ({ el: s, x: s.x, y: s.y })) };
            } else if (e.pointerType === 'touch') {
                this.select([]);
                this.gesture = { ...base, type: 'pan', pan: { ...this.pan } };
            } else {
                const keep = e.shiftKey ? [...this.selection] : [];
                this.select(keep);
                this.gesture = { ...base, type: 'marquee', keep };
            }
        }
        ElementToolbar.hidden = true;
        ElementToolbar.position();
    }

    pinch() {
        const [a, b] = [...this.pointers.values()];
        return { distance: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }

    onMove(e) {
        if (!this.pointers.has(e.pointerId)) return;
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const g = this.gesture;
        if (!g) return;

        if (g.type === 'pinch') {
            if (this.pointers.size < 2) return;
            const now = this.pinch();
            this.pan.x += now.cx - g.cx;
            this.pan.y += now.cy - g.cy;
            Object.assign(g, { cx: now.cx, cy: now.cy });
            this.zoomTo(g.zoom * now.distance / g.distance, now.cx, now.cy);
            return;
        }

        const dxClient = e.clientX - g.client.x, dyClient = e.clientY - g.client.y;
        if (!g.moved && Math.hypot(dxClient, dyClient) < 4) return;
        g.moved = true;
        const p = this.toStage(e);
        const dx = p.x - g.start.x, dy = p.y - g.start.y;

        if (g.type === 'pan') {
            this.pan = { x: g.pan.x + dxClient, y: g.pan.y + dyClient };
            this.layout();
        } else if (g.type === 'drag') {
            this.drag(g, dx, dy, e);
        } else if (g.type === 'resize') {
            this.resize(g, dx, dy, e);
        } else if (g.type === 'marquee') {
            g.box = { x: Math.min(g.start.x, p.x), y: Math.min(g.start.y, p.y), w: Math.abs(dx), h: Math.abs(dy) };
            const inside = this.slide.elements.filter(el => {
                const b = this.box(el);
                return !el.locked && b.x < g.box.x + g.box.w && b.x + b.w > g.box.x && b.y < g.box.y + g.box.h && b.y + b.h > g.box.y;
            });
            this.selection = new Set([...g.keep, ...inside.map(el => el.id)]);
            this.drawOverlay();
        }
    }

    onUp(e) {
        this.pointers.delete(e.pointerId);
        const g = this.gesture;
        this.gesture = null;
        ElementToolbar.hidden = false;
        if (!g) return;
        if (g.moved && (g.type === 'drag' || g.type === 'resize')) AppState.commit();
        // A plain click inside a multi-selection narrows it to the element clicked.
        if (g.type === 'drag' && !g.moved && this.selection.size > 1 && !e.shiftKey) this.select([g.hit]);
        else this.select([...this.selection]);
    }

    cancelGesture() {
        const g = this.gesture;
        this.gesture = null;
        if (g?.type === 'drag') g.items.forEach(({ el, x, y }) => Object.assign(el, { x, y }));
        if (g?.type === 'resize') Object.assign(g.el, { x: g.box.x, y: g.box.y, width: g.box.w, height: g.box.h });
        ElementToolbar.hidden = false;
        this.render();
        return !!g;
    }

    // --- MOVE & RESIZE ---

    /** Snap lines: the stage edges and centre, plus the edges and centres of everything not moving. */
    snapTargets(ignore) {
        const x = [0, STAGE.width / 2, STAGE.width], y = [0, STAGE.height / 2, STAGE.height];
        for (const el of this.slide.elements) {
            if (ignore.has(el.id)) continue;
            const b = this.box(el);
            x.push(b.x, b.x + b.w / 2, b.x + b.w);
            y.push(b.y, b.y + b.h / 2, b.y + b.h);
        }
        return { x, y };
    }

    /** Smallest shift that puts one of the edges on a target, or null when none is close. */
    nearest(edges, targets) {
        let best = null;
        for (const edge of edges) for (const at of targets) {
            const shift = at - edge;
            if (Math.abs(shift) < 6 / this.scale && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at };
        }
        return best;
    }

    drag(g, dx, dy, e) {
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0;
        const guides = [];
        if (!e.altKey) {
            const t = this.snapTargets(this.selection), b = g.bounds;
            const sx = this.nearest([b.x + dx, b.x + dx + b.w / 2, b.x + dx + b.w], t.x);
            const sy = this.nearest([b.y + dy, b.y + dy + b.h / 2, b.y + dy + b.h], t.y);
            if (sx) { dx += sx.shift; guides.push({ axis: 'x', at: sx.at }); }
            if (sy) { dy += sy.shift; guides.push({ axis: 'y', at: sy.at }); }
        }
        for (const { el, x, y } of g.items) {
            el.x = Math.round(x + dx);
            el.y = Math.round(y + dy);
        }
        this.render();
        this.drawOverlay(guides);
    }

    resize(g, dx, dy, e) {
        const { handle, box, el } = g;
        const west = handle.includes('w'), east = handle.includes('e'), north = handle.includes('n'), south = handle.includes('s');
        const guides = [];
        const keepRatio = handle.length === 2 && (el.type === 'image') !== e.shiftKey;

        if (!e.altKey && !keepRatio) {
            const t = this.snapTargets(new Set([el.id]));
            const sx = west ? this.nearest([box.x + dx], t.x) : east ? this.nearest([box.x + box.w + dx], t.x) : null;
            const sy = north ? this.nearest([box.y + dy], t.y) : south ? this.nearest([box.y + box.h + dy], t.y) : null;
            if (sx) { dx += sx.shift; guides.push({ axis: 'x', at: sx.at }); }
            if (sy) { dy += sy.shift; guides.push({ axis: 'y', at: sy.at }); }
        }

        const MIN = el.type === 'shape' ? 2 : 20;
        let w = Math.max(MIN, box.w + (east ? dx : west ? -dx : 0));
        let ht = Math.max(MIN, box.h + (south ? dy : north ? -dy : 0));
        if (keepRatio) {
            const k = Math.max(w / box.w, ht / box.h, MIN / box.w, MIN / box.h);
            w = box.w * k;
            ht = box.h * k;
        }
        // The side opposite the handle stays put, even at the minimum size.
        el.x = Math.round(west ? box.x + box.w - w : box.x);
        el.y = Math.round(north ? box.y + box.h - ht : box.y);
        el.width = Math.round(w);
        if (north || south) el.height = Math.round(ht);
        this.render();
        this.drawOverlay(guides);
    }

    // --- SELECTION ---

    select(ids) {
        this.selection = new Set(ids.filter(id => AppState.element(id)));
        ElementToolbar.render();
        this.drawOverlay();
    }

    // --- TEXT EDITING ---

    startEditing(el) {
        this.select([el.id]);
        const node = this.node(el.id);
        const content = node.querySelector('.element-content');
        this.editing = { id: el.id, node, content, before: Utils.cleanHtml(content.innerHTML) };
        node.classList.add('editing');
        content.contentEditable = 'true';
        content.focus();
        getSelection().selectAllChildren(content);

        content.oninput = () => this.drawOverlay();
        content.onkeydown = e => {
            e.stopPropagation();
            if (e.key === 'Escape') this.finishEditing();
        };
        content.onpaste = e => {
            e.preventDefault();
            document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
        };
        ElementToolbar.render();
        this.drawOverlay();
    }

    finishEditing() {
        if (!this.editing) return;
        const { id, node, content, before } = this.editing;
        this.editing = null;
        node.classList.remove('editing');
        content.contentEditable = 'false';
        content.oninput = content.onkeydown = content.onpaste = null;
        getSelection().removeAllRanges();

        const el = AppState.element(id);
        if (el) {
            const typed = Utils.cleanHtml(content.innerHTML);
            if (typed !== before) el.content = typed;
            this.rendered.get(id).json = null;
        }
        this.render();
        AppState.commit();
        ElementToolbar.render();
    }
}

window.CanvasManager = CanvasManager;
