/**
 * File: assets/js/core/sortable.js
 * Description: Rearranging slides, in the grid and in the editor's sidebar. Drag with a mouse from
 * anywhere on an item, by touch from its grip, or focus the grip and use the arrow keys.
 */

class Sortable {
    /**
     * Items need data-slide-id and a .drag-grip button. onReorder(ids) runs after a change and may
     * return a promise; if it resolves to false, the old order comes back.
     */
    constructor(container, itemSelector, { vertical = false, onReorder }) {
        Object.assign(this, { container, itemSelector, vertical, onReorder, drag: null, busy: false });
        container.addEventListener('pointerdown', e => this.press(e));
        container.addEventListener('dragstart', e => e.preventDefault()); // links and images have a drag of their own
        container.addEventListener('keydown', e => this.key(e));
        container.addEventListener('click', e => { if (e.target.closest('.drag-grip')) e.preventDefault(); });
    }

    get items() { return [...this.container.querySelectorAll(this.itemSelector)]; }

    order() { return this.items.map(el => el.dataset.slideId); }

    /** Put items in this order. Anything else in the container, such as "New slide", stays last. */
    arrange(ids) {
        const byId = new Map(this.items.map(el => [el.dataset.slideId, el]));
        this.container.prepend(...ids.map(id => byId.get(id)).filter(Boolean));
    }

    // --- POINTER ---

    press(e) {
        const item = e.target.closest(this.itemSelector);
        const grip = e.target.closest('.drag-grip');
        if (!item || e.button !== 0 || this.drag || this.busy) return;
        // On a touch screen a swipe anywhere else has to keep scrolling the page.
        if (!grip && (e.pointerType !== 'mouse' || e.target.closest('button, input, label'))) return;

        const drag = this.drag = { item, id: e.pointerId, x: e.clientX, y: e.clientY, before: this.order(), started: false };
        const listen = new AbortController();
        const on = (type, run) => addEventListener(type, run, { signal: listen.signal, capture: true });
        const finish = keep => {
            listen.abort();
            cancelAnimationFrame(drag.frame);
            this.drag = null;
            if (!drag.started) return;
            drag.label.remove();
            item.classList.remove('dragging');
            document.documentElement.classList.remove('is-sorting');
            // Letting go over the item also clicks it, which would open the slide.
            const swallow = click => { click.preventDefault(); click.stopPropagation(); };
            addEventListener('click', swallow, { capture: true, once: true });
            const stop = () => setTimeout(() => removeEventListener('click', swallow, { capture: true }), 0);
            // After Esc the button is still down, and the click comes when it is let go.
            if (keep) stop();
            else addEventListener('pointerup', stop, { capture: true, once: true });
            if (keep) this.commit(drag.before);
            else this.arrange(drag.before);
        };

        on('pointermove', move => {
            if (move.pointerId !== drag.id) return;
            Object.assign(drag, { x2: move.clientX, y2: move.clientY });
            if (!drag.started) {
                if (Math.hypot(drag.x2 - drag.x, drag.y2 - drag.y) < 6) return;
                this.start(drag);
            }
            move.preventDefault();
            this.follow(drag);
        });
        on('pointerup', up => { if (up.pointerId === drag.id) finish(true); });
        on('pointercancel', () => finish(false));
        on('blur', event => { if (event.target === window) finish(false); });
        on('keydown', event => {
            if (event.key !== 'Escape' || !drag.started) return;
            event.preventDefault();
            event.stopPropagation();
            finish(false);
        });
    }

    start(drag) {
        drag.started = true;
        getSelection().removeAllRanges();
        drag.item.classList.add('dragging');
        document.documentElement.classList.add('is-sorting');
        drag.label = h('div', { class: 'drag-label' }, drag.item.dataset.slideName);
        document.body.append(drag.label);
        drag.scroller = this.scroller();
        const scroll = () => {
            const box = drag.scroller === document.scrollingElement ? { top: 0, bottom: innerHeight } : drag.scroller.getBoundingClientRect();
            const edge = 60, up = box.top + edge - drag.y2, down = drag.y2 - (box.bottom - edge);
            if (up > 0) drag.scroller.scrollTop -= Math.min(up, edge) / 4;
            else if (down > 0) drag.scroller.scrollTop += Math.min(down, edge) / 4;
            if (up > 0 || down > 0) this.follow(drag);
            drag.frame = requestAnimationFrame(scroll);
        };
        drag.frame = requestAnimationFrame(scroll);
    }

    scroller() {
        for (let el = this.container; el; el = el.parentElement) {
            if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el;
        }
        return document.scrollingElement;
    }

    follow(drag) {
        drag.label.style.transform = `translate(${drag.x2 + 14}px, ${drag.y2 + 14}px)`;
        const target = document.elementFromPoint(drag.x2, drag.y2)?.closest(this.itemSelector);
        if (!target || target === drag.item || !this.container.contains(target)) return;
        const r = target.getBoundingClientRect();
        const after = this.vertical ? drag.y2 > r.top + r.height / 2 : drag.x2 > r.left + r.width / 2;
        const place = after ? target.nextElementSibling : target;
        if (place !== drag.item && place !== drag.item.nextElementSibling) this.container.insertBefore(drag.item, place);
    }

    // --- KEYBOARD ---

    async key(e) {
        const grip = e.target.closest('.drag-grip');
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!grip || !step) return;
        e.preventDefault();
        e.stopPropagation(); // in the editor, arrows also nudge elements
        if (this.busy || this.drag) return;
        const id = grip.closest(this.itemSelector).dataset.slideId;
        const before = this.order(), ids = [...before], i = ids.indexOf(id);
        if (i + step < 0 || i + step >= ids.length) return;
        ids.splice(i + step, 0, ids.splice(i, 1)[0]);
        this.arrange(ids);
        await this.commit(before);
        // The list may have been redrawn, and moving an item drops its focus.
        this.items.find(el => el.dataset.slideId === id)?.querySelector('.drag-grip').focus();
    }

    async commit(before) {
        const ids = this.order();
        if (ids.join() === before.join()) return;
        this.busy = true;
        try { if (await this.onReorder(ids) === false) this.arrange(before); }
        finally { this.busy = false; }
    }

    /** The button to grab an item by. */
    static grip(name, position, total) {
        return h('button', { type: 'button', class: 'drag-grip', title: 'Drag to rearrange, or use the arrow keys', 'aria-label': `Move ${name}, position ${position} of ${total}` }, Utils.icon('drag_indicator'));
    }
}

window.Sortable = Sortable;
