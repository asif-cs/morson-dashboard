/**
 * File: assets/js/core/ui.js
 * Description: Shared interface pieces: toasts, dialogs, menus, popovers and the image picker.
 */

const UI = {
    // --- TOASTS ---

    toast(message, { type = 'info', action = null, onAction = null, duration = action ? 8000 : 4000 } = {}) {
        let region = document.getElementById('toastRegion');
        if (!region) {
            region = h('div', { id: 'toastRegion', class: 'toast-region', role: 'status', 'aria-live': 'polite' });
        }
        // Re-append, so toasts sit above a dialog when one is open.
        (document.querySelector('dialog[open]') || document.body).append(region);

        const toast = h('div', { class: `toast ${type}` }, h('span', {}, message));
        const close = () => toast.remove();
        if (action) toast.append(h('button', { class: 'toast-action', onclick: () => { close(); onAction(); } }, action));
        toast.append(h('button', { class: 'icon-btn small', 'aria-label': 'Dismiss', onclick: close }, Utils.icon('close')));
        region.append(toast);
        if (duration) setTimeout(close, duration);
        return close;
    },

    error(error) {
        console.error(error);
        this.toast(error.message || String(error), { type: 'error', duration: 8000 });
    },

    // --- DIALOGS ---

    /** Open a modal. Returns the <dialog>; it removes itself when closed. */
    dialog({ title, body, footer = [], size = '', onClose = null }) {
        const dialog = h('dialog', { class: `modal ${size}`, 'aria-label': title, tabindex: -1 },
            h('header', { class: 'modal-header' },
                h('h2', {}, title),
                h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => dialog.close() }, Utils.icon('close'))),
            h('div', { class: 'modal-body' }, body),
            footer.length ? h('footer', { class: 'modal-footer' }, footer) : null);
        dialog.addEventListener('close', () => {
            const toasts = dialog.querySelector('#toastRegion');
            if (toasts) document.body.append(toasts);
            dialog.remove();
            onClose?.(dialog.returnValue);
        });
        // Close on a press that starts on the backdrop, not on a drag that ends there.
        dialog.addEventListener('pointerdown', e => { if (e.target === dialog) dialog.close(); });
        document.body.append(dialog);
        dialog.showModal();
        dialog.focus();
        return dialog;
    },

    /** Ask before something hard to undo. Resolves true or false. */
    confirm({ title, message, confirmLabel, danger = true }) {
        return new Promise(resolve => {
            const dialog = this.dialog({
                title,
                size: 'small',
                body: h('p', { class: 'modal-message' }, message),
                footer: [
                    h('button', { class: 'btn btn-ghost', onclick: () => dialog.close() }, 'Cancel'),
                    h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => dialog.close('yes') }, confirmLabel)
                ],
                onClose: value => resolve(value === 'yes')
            });
        });
    },

    // --- POPOVERS & MENUS ---

    _popover: null,

    /** Show content next to an element, or at a point { x, y }. Only one is open at a time. */
    popover(anchor, content, { className = '', onClose = null } = {}) {
        const reopening = anchor instanceof Element && this._popover?.anchor === anchor;
        this.closePopover();
        if (reopening) return null;

        const el = h('div', { class: `popover ${className}` }, content);
        document.body.append(el);

        const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
        const gap = anchor instanceof Element ? 8 : 0;
        const left = Utils.clamp(r.left, 8, Math.max(8, innerWidth - el.offsetWidth - 8));
        const below = r.bottom + gap;
        const top = below + el.offsetHeight <= innerHeight - 8 ? below : Math.max(8, r.top - gap - el.offsetHeight);
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;

        const outside = e => {
            if (!el.contains(e.target) && !(anchor instanceof Element && anchor.contains(e.target))) this.closePopover();
        };
        const escape = e => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            this.closePopover();
            if (anchor instanceof Element) anchor.focus();
        };
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('keydown', escape, true);
        if (anchor instanceof Element) anchor.setAttribute('aria-expanded', 'true');

        this._popover = {
            anchor, el,
            close: () => {
                document.removeEventListener('pointerdown', outside, true);
                document.removeEventListener('keydown', escape, true);
                if (anchor instanceof Element) anchor.setAttribute('aria-expanded', 'false');
                el.remove();
                onClose?.();
            }
        };
        return el;
    },

    closePopover() {
        const open = this._popover;
        this._popover = null;
        open?.close();
    },

    /** items: { label, icon, shortcut, danger, disabled, run } or '-' for a divider. */
    menu(anchor, items) {
        const list = h('div', { class: 'menu', role: 'menu' }, items.map(item => item === '-'
            ? h('div', { class: 'menu-divider', role: 'separator' })
            : h('button', {
                class: `menu-item ${item.danger ? 'danger' : ''}`, role: 'menuitem', disabled: item.disabled,
                onclick: () => { this.closePopover(); item.run(); }
            }, Utils.icon(item.icon), h('span', {}, item.label), item.shortcut ? h('kbd', {}, item.shortcut) : null)));

        list.addEventListener('keydown', e => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!step) return;
            e.preventDefault();
            const buttons = [...list.querySelectorAll('button:not(:disabled)')];
            const next = (buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length;
            buttons[next].focus();
        });
        if (this.popover(anchor, list, { className: 'menu-popover' })) list.querySelector('button:not(:disabled)')?.focus();
    },

    // --- IMAGES ---

    /** Choose an existing upload, add a new one, or paste an address. Resolves to a URL or null. */
    pickImage() {
        return new Promise(resolve => {
            let chosen = null;
            const choose = url => { chosen = url; dialog.close(); };
            const upload = async file => {
                if (!file) return;
                drop.classList.add('busy');
                try { choose(await Api.uploadImage(file)); }
                catch (error) { drop.classList.remove('busy'); this.error(error); }
            };

            const input = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', onchange: () => upload(input.files[0]) });
            const drop = h('label', { class: 'drop-zone' }, input, Utils.icon('add_photo_alternate'),
                h('span', {}, 'Choose an image, or drop one here'));
            drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
            drop.addEventListener('dragleave', () => drop.classList.remove('over'));
            drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files[0]); });

            const address = h('input', { type: 'url', class: 'input', placeholder: 'https://', 'aria-label': 'Image address' });
            const grid = h('div', { class: 'media-grid' });
            const dialog = this.dialog({
                title: 'Choose an image',
                size: 'medium',
                body: [drop, grid,
                    h('form', { class: 'inline-form', onsubmit: e => { e.preventDefault(); if (address.value) choose(address.value); } },
                        address, h('button', { class: 'btn btn-secondary' }, 'Use address'))],
                onClose: () => resolve(chosen)
            });

            Api.post('list_media').then(({ files }) => {
                grid.append(...files.map(f => h('button', { class: 'media-item', title: Utils.formatBytes(f.size), onclick: () => choose(f.url) },
                    h('img', { src: f.url, alt: `Uploaded ${Utils.formatDate(f.time * 1000)}`, loading: 'lazy' }))));
            }).catch(error => this.error(error));
        });
    }
};

window.UI = UI;
