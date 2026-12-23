/**
 * File: assets/js/editor/editor-core.js
 * Description: Composition root for the editor: element actions, clipboard, shortcuts, page buttons.
 */

const Editor = {
    canvas: null,

    init() {
        AppState.init(window.Morson.slide, window.Morson.meta);
        this.canvas = new CanvasManager();
        ElementToolbar.init();
        SlideSettings.init();
        this.bindButtons();
        this.bindKeys();
        this.refresh();
        this.updateHistoryButtons();
        GlobalUI.showStatus('Saved', 'success');
    },

    /** Redraw everything after the data was replaced (undo, conflict). */
    refresh() {
        this.canvas.editing = null;
        this.canvas.render();
        this.canvas.select([...this.canvas.selection]);
        SlideSettings.sync();
    },

    /** Call after changing elements: redraw, then record one undo step. */
    changed() {
        this.canvas.render();
        AppState.commit();
        ElementToolbar.render();
    },

    updateHistoryButtons() {
        document.getElementById('undoBtn').disabled = !AppState.canUndo;
        document.getElementById('redoBtn').disabled = !AppState.canRedo;
    },

    // --- ADDING ---

    defaults(type) {
        const ink = '#16181d', accent = AppState.meta.accentColor;
        const card = { backgroundColor: '#ffffff', borderRadius: '16px', padding: '32px' };
        return {
            text: { width: 700, height: 80, content: 'Add your text', styles: { fontSize: '40px', color: ink, padding: '10px', lineHeight: '1.4' } },
            image: { width: 640, height: 480, src: '', styles: { objectFit: 'cover' } },
            chart: {
                width: 860, height: 500, chartType: 'bar', styles: { ...card, fontSize: '28px' },
                chartData: { labels: ['Q1', 'Q2', 'Q3', 'Q4'], datasets: [{ label: 'Series 1', data: [12, 19, 15, 24], backgroundColor: accent, borderColor: accent }] },
                chartOptions: { title: 'Chart title', titleColor: ink, legendColor: '#5b6270', axisColor: '#5b6270', showLegend: false }
            },
            metric: { width: 480, height: 300, label: 'Label', value: '100', delta: '+5%', styles: { ...card, fontSize: '96px', color: ink } },
            shape: { width: 400, height: 240, shape: 'rect', styles: { backgroundColor: accent } },
            clock: { width: 480, height: 140, format: 'time', styles: { fontSize: '96px', fontWeight: '600', color: ink } }
        }[type];
    },

    add(type, overrides = {}) {
        const el = { id: Utils.generateId(), type, ...this.defaults(type), ...overrides };
        el.x ??= Math.round((STAGE.width - el.width) / 2);
        el.y ??= Math.round((STAGE.height - el.height) / 2);
        // Do not bury a new element exactly under an identical older one.
        while (AppState.slide.elements.some(o => o.x === el.x && o.y === el.y)) { el.x += 32; el.y += 32; }
        el.styles.zIndex = this.topLayer();
        AppState.slide.elements.push(el);
        this.canvas.finishEditing();
        this.canvas.render();
        this.canvas.select([el.id]);
        AppState.commit();
        return el;
    },

    topLayer() {
        return Math.max(0, ...AppState.slide.elements.map(e => parseInt(e.styles?.zIndex ?? 10, 10))) + 1;
    },

    async addFromToolbar(type) {
        if (type === 'image') {
            const src = await UI.pickImage();
            if (src) await this.addImage(src);
            return;
        }
        const el = this.add(type);
        if (type === 'text') this.canvas.startEditing(el);
    },

    /** Place an image at its own proportions. */
    async addImage(src, at) {
        const img = new Image();
        img.src = src;
        await img.decode().catch(() => {});
        const ratio = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 4 / 3;
        const width = Math.round(Math.min(img.naturalWidth || 800, 1000, 700 * ratio));
        const height = Math.round(width / ratio);
        this.add('image', { src, width, height, ...(at ? { x: Math.round(at.x - width / 2), y: Math.round(at.y - height / 2) } : {}) });
    },

    async addImageFiles(files, at) {
        const done = UI.toast(files.length > 1 ? `Uploading ${files.length} images…` : 'Uploading image…', { duration: 0 });
        try {
            for (const file of files) await this.addImage(await Api.uploadImage(file), at);
        } catch (error) {
            UI.error(error);
        }
        done();
    },

    async chooseImage(el) {
        const src = await UI.pickImage();
        if (src) ElementToolbar.set(el, 'src', src);
    },

    /** Double-click or Enter: open whatever "the content" is for this type. */
    editContent(el) {
        if (SlideRenderer.isText(el)) this.canvas.startEditing(el);
        else if (el.type === 'chart') ChartDataModal.open(el);
        else if (el.type === 'image') this.chooseImage(el);
        else if (el.type === 'metric') ElementToolbar.openMetric(document.querySelector('#contextToolbar .ctx-btn'), el);
    },

    // --- ACTIONS ON THE SELECTION ---

    deleteSelected() {
        const ids = new Set(this.canvas.selected.filter(el => !el.locked).map(el => el.id));
        if (!ids.size) return;
        AppState.slide.elements = AppState.slide.elements.filter(el => !ids.has(el.id));
        this.changed();
    },

    toggleLock() {
        const items = this.canvas.selected;
        const lock = !items.every(el => el.locked);
        items.forEach(el => { el.locked = lock; });
        this.changed();
    },

    insertCopies(elements, offset = 32) {
        const base = this.topLayer();
        const copies = SlideRenderer.sorted(elements).map((el, i) => {
            const copy = { ...Utils.clone(el), id: Utils.generateId(), x: el.x + offset, y: el.y + offset, locked: false };
            copy.styles = { ...copy.styles, zIndex: base + i };
            return copy;
        });
        AppState.slide.elements.push(...copies);
        this.canvas.render();
        this.canvas.select(copies.map(c => c.id));
        AppState.commit();
    },

    duplicate() {
        if (this.canvas.selected.length) this.insertCopies(this.canvas.selected);
    },

    nudge(dx, dy) {
        const items = this.canvas.selected.filter(el => !el.locked);
        items.forEach(el => { el.x += dx; el.y += dy; });
        this.canvas.render();
        // Holding an arrow key is one undo step, not fifty.
        (this._commitNudge ||= Utils.debounce(() => AppState.commit(), 400))();
    },

    // --- CLIPBOARD (works between slides and tabs) ---

    CLIP: 'morson/elements:',

    onCopy(e, cut) {
        if (this.typing(e) || !this.canvas.selection.size) return;
        e.preventDefault();
        e.clipboardData.setData('text/plain', this.CLIP + JSON.stringify(this.canvas.selected));
        this._pastes = 0;
        if (cut) this.deleteSelected();
    },

    onPaste(e) {
        if (this.typing(e)) return;
        const images = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
        const text = e.clipboardData.getData('text/plain');
        if (images.length) {
            e.preventDefault();
            this.addImageFiles(images);
        } else if (text.startsWith(this.CLIP)) {
            e.preventDefault();
            try {
                const elements = JSON.parse(text.slice(this.CLIP.length));
                const samePlace = elements.some(el => AppState.element(el.id));
                this._pastes = (this._pastes || 0) + 1;
                this.insertCopies(elements, samePlace ? 32 * this._pastes : 0);
            } catch { UI.toast('That could not be pasted.', { type: 'error' }); }
        } else if (text.trim()) {
            e.preventDefault();
            this.add('text', { content: h('div', {}, text.trim()).innerHTML.replace(/\n/g, '<br>') });
        }
    },

    typing(e) {
        return !!document.querySelector('dialog[open]') || !!e.target.closest?.('input, textarea, select, [contenteditable="true"]');
    },

    // --- INPUT ---

    contextMenu(point) {
        const items = this.canvas.selected;
        if (!items.length) {
            return UI.menu(point, [
                { label: 'Select all', icon: 'select_all', shortcut: `${this.mod}A`, run: () => this.selectAll() },
                { label: 'Slide settings', icon: 'tune', run: () => SlideSettings.open() }
            ]);
        }
        const locked = items.every(el => el.locked);
        UI.menu(point, [
            { label: 'Edit', icon: 'edit', shortcut: 'Enter', disabled: locked || items.length > 1 || ['shape', 'clock'].includes(items[0].type), run: () => this.editContent(items[0]) },
            { label: 'Duplicate', icon: 'content_copy', shortcut: `${this.mod}D`, run: () => this.duplicate() },
            { label: locked ? 'Unlock' : 'Lock', icon: locked ? 'lock_open' : 'lock', run: () => this.toggleLock() },
            '-',
            { label: 'Bring to front', icon: 'vertical_align_top', shortcut: ']', run: () => LayoutTools.layer('front') },
            { label: 'Send to back', icon: 'vertical_align_bottom', shortcut: '[', run: () => LayoutTools.layer('back') },
            '-',
            { label: 'Delete', icon: 'delete', shortcut: 'Del', danger: true, disabled: locked, run: () => this.deleteSelected() }
        ]);
    },

    selectAll() {
        this.canvas.select(AppState.slide.elements.filter(el => !el.locked).map(el => el.id));
    },

    mod: /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+',

    bindButtons() {
        const on = (id, run) => document.getElementById(id).addEventListener('click', e => run(e.currentTarget));
        document.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => this.addFromToolbar(b.dataset.add)));
        on('undoBtn', () => { this.canvas.finishEditing(); AppState.undo(); });
        on('redoBtn', () => AppState.redo());
        on('zoomInBtn', () => this.canvas.zoomTo(this.canvas.zoom * 1.25));
        on('zoomOutBtn', () => this.canvas.zoomTo(this.canvas.zoom / 1.25));
        on('zoomFitBtn', () => this.canvas.fit());
        on('layersBtn', b => LayoutTools.openLayers(b));
        on('helpBtn', () => this.showHelp());
        document.getElementById('saveBtn')?.addEventListener('click', () => this.saveNow());
        on('previewBtn', async () => {
            // Open first: browsers block windows that appear after a wait.
            const tab = window.open('about:blank', '_blank');
            this.canvas.finishEditing();
            if (!AppState.dirty || await AppState.save()) tab.location = `dashboard_preview.php?slide=${AppState.slide.id}`;
            else tab.close();
        });

        // Finish saving before leaving through a link on the page.
        document.addEventListener('click', async e => {
            const link = e.target.closest('a[href]');
            if (!link || link.target || e.metaKey || e.ctrlKey) return;
            this.canvas.finishEditing();
            if (!AppState.dirty || !AppState.meta.autoSave) return;
            e.preventDefault();
            if (await AppState.save()) location.href = link.href;
        });
    },

    saveNow() {
        this.canvas.finishEditing();
        return AppState.save();
    },

    bindKeys() {
        document.addEventListener('copy', e => this.onCopy(e, false));
        document.addEventListener('cut', e => this.onCopy(e, true));
        document.addEventListener('paste', e => this.onPaste(e));
        document.addEventListener('keyup', e => {
            if (e.code === 'Space') { this.canvas.spaceHeld = false; this.canvas.viewport.classList.remove('panning'); }
        });
        document.addEventListener('keydown', e => {
            const mod = e.metaKey || e.ctrlKey;
            const key = e.key.toLowerCase();
            if (mod && key === 's') { e.preventDefault(); this.saveNow(); return; }
            if (this.typing(e)) return;

            const act = run => { e.preventDefault(); run(); };
            if (mod && key === 'z') return act(() => e.shiftKey ? AppState.redo() : AppState.undo());
            if (mod && key === 'y') return act(() => AppState.redo());
            if (mod && key === 'd') return act(() => this.duplicate());
            if (mod && key === 'a') return act(() => this.selectAll());
            if (mod && (key === '=' || key === '+')) return act(() => this.canvas.zoomTo(this.canvas.zoom * 1.25));
            if (mod && key === '-') return act(() => this.canvas.zoomTo(this.canvas.zoom / 1.25));
            if (mod && key === '0') return act(() => this.canvas.fit());
            if (mod || e.altKey) return;

            if (e.code === 'Space' && !e.target.closest('button, a')) return act(() => { this.canvas.spaceHeld = true; this.canvas.viewport.classList.add('panning'); });
            if (key === '?') return act(() => this.showHelp());
            if (key === 'escape') return act(() => { if (!this.canvas.cancelGesture()) this.canvas.select([]); });
            if (key === 't') return act(() => this.addFromToolbar('text'));
            if (!this.canvas.selection.size) return;

            const step = e.shiftKey ? 10 : 1;
            const arrow = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key];
            if (arrow) return act(() => this.nudge(...arrow));
            if (key === 'delete' || key === 'backspace') return act(() => this.deleteSelected());
            if (key === ']') return act(() => LayoutTools.layer('front'));
            if (key === '[') return act(() => LayoutTools.layer('back'));
            if (key === 'enter' && !e.target.closest('button, a') && this.canvas.selected.length === 1 && !this.canvas.selected[0].locked) {
                return act(() => this.editContent(this.canvas.selected[0]));
            }
        });
    },

    showHelp() {
        const m = this.mod;
        const rows = [
            ['Edit the selected element', 'Enter or double-click'], ['Add text', 'T'], ['Duplicate', `${m}D`],
            ['Copy, cut, paste (also between slides)', `${m}C  ${m}X  ${m}V`], ['Undo, redo', `${m}Z  ⇧${m}Z`], ['Select several', 'Shift-click, or drag a box'],
            ['Move by 1 or 10', 'Arrows, Shift+arrows'], ['Move without snapping', 'Alt while dragging'], ['Move in a straight line', 'Shift while dragging'],
            ['Keep proportions', 'Shift while resizing'], ['To front, to back', ']  ['], ['Pan', 'Scroll, or Space and drag'], ['Zoom, fit', `${m}scroll  ${m}0`], ['Save now', `${m}S`]
        ];
        UI.dialog({
            title: 'Keyboard shortcuts', size: 'medium',
            body: h('dl', { class: 'shortcut-list' }, rows.flatMap(([what, keys]) => [h('dt', {}, what), h('dd', {}, keys)]))
        });
    },

    async deleteSlide() {
        const ok = await UI.confirm({
            title: 'Delete this slide?',
            message: 'It stops showing on screens. You can bring it back from Settings for 30 days.',
            confirmLabel: 'Delete slide'
        });
        if (!ok) return;
        try {
            AppState.autoSave.cancel();
            await Api.post('delete_slides', { ids: [AppState.slide.id] });
            AppState.dirty = false;
            location.href = 'dashboard.php';
        } catch (error) { UI.error(error); }
    }
};

window.Editor = Editor;
document.addEventListener('DOMContentLoaded', () => Editor.init());
