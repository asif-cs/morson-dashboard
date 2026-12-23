/**
 * File: assets/js/core/screens.js
 * Description: Which slides go on which screen. A slide without a list goes on every screen.
 */

const Screens = {
    get all() {
        return (window.Morson.data?.meta || window.Morson.meta).screens;
    },

    shows(slide, id) {
        return !slide.screens || slide.screens.includes(id);
    },

    /** The screens a slide is limited to, or null for all of them. Removed screens are ignored. */
    limitedTo(slide) {
        return slide.screens ? this.all.filter(s => slide.screens.includes(s.id)) : null;
    },

    link(id) {
        return new URL(id === 'main' ? 'dashboard_preview.php' : `dashboard_preview.php?screen=${id}`, location.href).href;
    },

    /** Radio pair plus checkboxes. Calls onchange with a list of ids, or null for every screen. */
    picker(value, onchange) {
        const chosen = new Set(value || this.all.map(s => s.id));
        let every = !value;
        const name = Utils.generateId('screens');
        const report = () => onchange(every ? null : this.all.map(s => s.id).filter(id => chosen.has(id)));
        const list = h('div', { class: 'screen-list', hidden: every }, this.all.map(s => h('label', { class: 'check-row' },
            h('input', { type: 'checkbox', checked: chosen.has(s.id), onchange: e => { chosen[e.target.checked ? 'add' : 'delete'](s.id); report(); } }), s.name)));
        const option = (label, on) => h('label', { class: 'check-row' },
            h('input', { type: 'radio', name, checked: every === on, onchange: () => { every = on; list.hidden = on; report(); } }), label);
        return h('div', { class: 'screen-picker' }, option('Every screen, including new ones', true), option('Only these screens', false), list);
    },

    /** Ask for screens, then hand the answer to onSave. */
    choose(title, value, onSave) {
        let next = value;
        const dialog = UI.dialog({
            title, size: 'small', body: this.picker(value, v => { next = v; }),
            footer: [
                h('button', { class: 'btn btn-ghost', onclick: () => dialog.close() }, 'Cancel'),
                h('button', { class: 'btn btn-primary', onclick: () => { dialog.close(); onSave(next); } }, 'Save')
            ]
        });
    }
};

window.Screens = Screens;
