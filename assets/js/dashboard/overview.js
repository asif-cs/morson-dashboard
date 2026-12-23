/**
 * File: assets/js/dashboard/overview.js
 * Description: The slide grid: previews, ordering, selection and bulk actions.
 */

const DashboardOverview = {
    slides: [],
    selected: new Set(),
    lastPicked: null,

    init() {
        this.slides = window.Morson.data.slides;
        this.grid = document.getElementById('slideGrid');
        this.observer = new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
            if (!isIntersecting) return;
            this.observer.unobserve(target);
            SlideRenderer.mountThumbnail(this.find(target.closest('.slide-card').dataset.slideId), target);
        }), { rootMargin: '300px' });

        new Sortable(this.grid, '.slide-card', { onReorder: ids => this.reorder(ids) });
        const on = (id, run) => document.getElementById(id).addEventListener('click', run);
        on('bulkAll', () => { this.selected = new Set(this.visible.map(s => s.id)); this.updateSelection(); });
        on('bulkClear', () => this.clearSelection());
        on('bulkDelete', () => this.remove([...this.selected]));
        on('bulkDuplicate', () => this.duplicate([...this.selected]));
        on('bulkHide', () => this.setHidden([...this.selected]));
        on('bulkScreens', () => this.chooseScreens([...this.selected]));
        this.initFilter();
        document.getElementById('bulkDuration').addEventListener('submit', e => {
            e.preventDefault();
            this.update([...this.selected], { duration: Utils.clamp(parseInt(e.target.elements.seconds.value, 10) || 10, 1, 86400) });
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.selected.size && !document.querySelector('dialog[open]')) this.clearSelection(); });
        this.render();
    },

    find(id) {
        return this.slides.find(s => s.id === id);
    },

    // --- ONE SCREEN AT A TIME ---

    screen: '',

    /** The slides in the grid: all of them, or those of the chosen screen. */
    get visible() {
        return this.screen ? this.slides.filter(s => Screens.shows(s, this.screen)) : this.slides;
    },

    initFilter() {
        const select = document.getElementById('screenFilter');
        const many = Screens.all.length > 1;
        select.hidden = document.getElementById('bulkScreens').hidden = !many;
        if (!many) return;
        select.replaceChildren(h('option', { value: '' }, 'All slides'), ...Screens.all.map(s => h('option', { value: s.id }, s.name)));
        const wanted = new URLSearchParams(location.hash.slice(1)).get('screen');
        this.screen = Screens.all.some(s => s.id === wanted) ? wanted : '';
        select.value = this.screen;
        select.addEventListener('change', () => {
            this.screen = select.value;
            history.replaceState(null, '', this.screen ? `#screen=${this.screen}` : location.pathname);
            this.selected.clear();
            this.render();
        });
    },

    status(slide) {
        const status = Utils.slideStatus(slide);
        return status === 'live' && Screens.limitedTo(slide)?.length === 0 ? 'nowhere' : status;
    },

    chooseScreens(ids) {
        const current = ids.map(id => JSON.stringify(Screens.limitedTo(this.find(id))?.map(s => s.id) ?? null));
        const value = new Set(current).size === 1 ? JSON.parse(current[0]) : null;
        Screens.choose(ids.length === 1 ? `Screens for "${this.find(ids[0]).name}"` : `Screens for ${ids.length} slides`, value, screens => this.update(ids, { screens }));
    },

    // --- GRID ---

    render() {
        const slides = this.visible;
        this.grid.replaceChildren(...slides.map((slide, i) => this.card(slide, i)));
        document.getElementById('gridEmpty').hidden = this.slides.length > 0;
        this.selected = new Set([...this.selected].filter(id => this.find(id)));
        this.updateSelection();

        const live = slides.filter(s => this.status(s) === 'live');
        const loop = live.reduce((sum, s) => sum + Number(s.duration || 0), 0);
        // With several screens, the length of a loop only means something for one of them.
        const time = this.screen || Screens.all.length === 1 ? `, ${Utils.formatDuration(loop)} loop` : '';
        document.getElementById('deckSummary').textContent = slides.length ? `${live.length} of ${slides.length} slides showing${time}`
            : this.slides.length ? 'No slides on this screen' : '';
    },

    card(slide, index) {
        const status = this.status(slide);
        const limited = Screens.all.length > 1 ? Screens.limitedTo(slide) : null;
        const badge = {
            hidden: ['Hidden', 'visibility_off'],
            scheduled: [`From ${Utils.formatDate(slide.showFrom)}`, 'event'],
            ended: ['Ended', 'event_busy'],
            nowhere: ['On no screen', 'tv_off']
        }[status];
        const preview = h('div', { class: 'slide-preview' });
        this.observer.observe(preview);

        const pick = h('input', { type: 'checkbox', 'aria-label': `Select ${slide.name}` });
        pick.addEventListener('click', e => this.pick(slide.id, pick.checked, e.shiftKey));

        return h('article', { class: `slide-card ${status}`, dataset: { slideId: slide.id, slideName: slide.name } },
            h('a', { class: 'slide-link-area', href: `dashboard.php?view=slide_editor&slide_id=${slide.id}`, draggable: false },
                preview,
                h('div', { class: 'slide-info' },
                    h('span', { class: 'slide-number' }, String(index + 1)),
                    h('span', { class: 'slide-name', title: slide.name }, slide.name),
                    limited?.length ? h('span', { class: 'slide-screens', title: `Only on ${limited.map(s => s.name).join(', ')}` }, Utils.icon('tv'), limited.length === 1 ? limited[0].name : `${limited.length} screens`) : null,
                    h('span', { class: 'slide-duration' }, Utils.formatDuration(slide.duration)))),
            badge ? h('span', { class: 'slide-badge' }, Utils.icon(badge[1]), badge[0]) : null,
            Sortable.grip(slide.name, index + 1, this.visible.length),
            h('label', { class: 'slide-pick' }, pick),
            h('button', { class: 'icon-btn slide-menu', 'aria-label': `Actions for ${slide.name}`, 'aria-haspopup': true, onclick: e => this.menu(e.currentTarget, slide, index) }, Utils.icon('more_vert')));
    },

    menu(anchor, slide, index) {
        UI.menu(anchor, [
            { label: 'Preview', icon: 'play_arrow', run: () => window.open(`dashboard_preview.php?slide=${slide.id}`, '_blank') },
            { label: 'Duplicate', icon: 'content_copy', run: () => this.duplicate([slide.id]) },
            { label: slide.hidden ? 'Show on screens' : 'Hide from screens', icon: slide.hidden ? 'visibility' : 'visibility_off', run: () => this.setHidden([slide.id]) },
            ...(Screens.all.length > 1 ? [{ label: 'Choose screens…', icon: 'tv', run: () => this.chooseScreens([slide.id]) }] : []),
            '-',
            { label: 'Move earlier', icon: 'arrow_back', disabled: index === 0, run: () => this.move(index, -1) },
            { label: 'Move later', icon: 'arrow_forward', disabled: index === this.visible.length - 1, run: () => this.move(index, 1) },
            '-',
            { label: 'Delete', icon: 'delete', danger: true, run: () => this.remove([slide.id]) }
        ]);
    },

    // --- SELECTION ---

    pick(id, on, range) {
        const order = this.visible.map(s => s.id);
        const ids = range && this.lastPicked
            ? order.slice(Math.min(order.indexOf(id), order.indexOf(this.lastPicked)), Math.max(order.indexOf(id), order.indexOf(this.lastPicked)) + 1)
            : [id];
        ids.forEach(i => on ? this.selected.add(i) : this.selected.delete(i));
        this.lastPicked = id;
        this.updateSelection();
    },

    clearSelection() {
        this.selected.clear();
        this.updateSelection();
    },

    updateSelection() {
        const n = this.selected.size;
        this.grid.classList.toggle('selecting', n > 0);
        this.grid.querySelectorAll('.slide-card').forEach(card => {
            const on = this.selected.has(card.dataset.slideId);
            card.classList.toggle('selected', on);
            card.querySelector('input').checked = on;
        });
        document.getElementById('bulkBar').hidden = !n;
        document.getElementById('bulkCount').textContent = `${n} selected`;
        document.getElementById('bulkHide').lastChild.textContent = this.allHidden([...this.selected]) ? 'Show' : 'Hide';
    },

    allHidden(ids) {
        return ids.length > 0 && ids.every(id => this.find(id)?.hidden);
    },

    // --- ACTIONS ---

    /** Send a change, then redraw from what the server now holds. */
    async run(action, fields) {
        try {
            const result = await Api.post(action, fields);
            this.slides = (await Api.post('get_slides')).slides;
            this.render();
            return result;
        } catch (error) {
            UI.error(error);
            this.render(); // put cards back where they were
            return null;
        }
    },

    /** ids are the slides in the grid. Slides of other screens keep their places around them. */
    reorder(ids) {
        const moved = new Set(ids), queue = [...ids];
        return this.run('reorder_slides', { ids: this.slides.map(s => moved.has(s.id) ? queue.shift() : s.id) });
    },

    move(index, step) {
        const ids = this.visible.map(s => s.id);
        ids.splice(index + step, 0, ids.splice(index, 1)[0]);
        return this.reorder(ids);
    },

    duplicate(ids) {
        return this.run('duplicate_slides', { ids });
    },

    async update(ids, changes) {
        if (await this.run('update_slides', { ids, changes })) this.clearSelection();
    },

    setHidden(ids) {
        return this.update(ids, { hidden: !this.allHidden(ids) });
    },

    /** Deleting is undoable, so it does not ask first. */
    async remove(ids) {
        const name = ids.length === 1 ? `"${this.find(ids[0]).name}"` : `${ids.length} slides`;
        if (!await this.run('delete_slides', { ids })) return;
        UI.toast(`Deleted ${name}`, { action: 'Undo', onAction: () => this.run('undelete_slides', { ids }) });
    }
};

document.addEventListener('DOMContentLoaded', () => DashboardOverview.init());
