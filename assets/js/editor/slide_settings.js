/**
 * File: assets/js/editor/slide_settings.js
 * Description: Slide name, duration, schedule and background.
 */

const SlideSettings = {
    init() {
        const name = document.getElementById('slideNameInput');
        name.addEventListener('input', () => {
            AppState.slide.name = name.value;
            const link = document.querySelector('.slide-link.active');
            link.querySelector('.slide-link-name').textContent = link.parentElement.dataset.slideName = name.value || 'Untitled slide';
        });
        name.addEventListener('change', () => AppState.commit());
        name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });
        this.initList();
        document.getElementById('slideSettingsBtn').addEventListener('click', () => this.open());
    },

    /** Rearranging the deck from the editor's sidebar. The slide being edited is not touched. */
    initList() {
        const list = document.getElementById('slideList');
        const rows = () => [...list.querySelectorAll('.slide-row')];
        const number = () => rows().forEach((row, i, all) => {
            row.querySelector('.slide-link-number').textContent = i + 1;
            row.querySelector('.drag-grip')?.remove();
            row.append(Sortable.grip(row.dataset.slideName, i + 1, all.length));
        });
        number();
        new Sortable(list, '.slide-row', {
            vertical: true,
            onReorder: async ids => {
                try { await Api.post('reorder_slides', { ids }); }
                catch (error) { UI.error(error); return false; }
                number();
                return true;
            }
        });
        list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
    },

    sync() {
        const name = document.getElementById('slideNameInput');
        if (document.activeElement !== name) name.value = AppState.slide.name;
    },

    open() {
        const slide = () => AppState.slide; // undo replaces the object
        const apply = final => { Editor.canvas.render(); if (final) AppState.commit(); };

        const color = ElementToolbar.color('Background colour', Utils.parseColor(slide().backgroundColor).hex, (hex, _a, final) => {
            slide().backgroundColor = hex;
            apply(final);
        });
        const thumb = h('div', { class: 'bg-thumb' });
        const removeImage = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { slide().backgroundImage = ''; showImage(); apply(true); } }, 'Remove');
        const showImage = () => {
            const url = SlideRenderer.safeUrl(slide().backgroundImage);
            thumb.style.backgroundImage = url ? `url("${url}")` : 'none';
            removeImage.hidden = !url;
        };
        showImage();

        const when = (key, label) => h('label', { class: 'field' }, h('span', {}, label),
            h('input', {
                type: 'datetime-local', class: 'input', value: Utils.toLocalInput(slide()[key]),
                onchange: e => { slide()[key] = Utils.fromLocalInput(e.target.value); AppState.commit(); }
            }));

        const dialog = UI.dialog({
            title: 'Slide settings',
            body: [
                h('section', { class: 'form-section' },
                    h('h3', {}, 'On screen'),
                    h('label', { class: 'field' }, h('span', {}, 'Seconds on screen'),
                        h('input', {
                            type: 'number', class: 'input', min: 1, max: 86400, value: slide().duration,
                            onchange: e => { slide().duration = e.target.value = Utils.clamp(parseInt(e.target.value, 10) || 10, 1, 86400); AppState.commit(); }
                        })),
                    h('label', { class: 'check-row' },
                        h('input', { type: 'checkbox', checked: !!slide().hidden, onchange: e => { slide().hidden = e.target.checked; AppState.commit(); } }), 'Hide from screens'),
                    h('div', { class: 'two-col' }, when('showFrom', 'Show from'), when('showUntil', 'Show until')),
                    h('p', { class: 'muted' }, 'Leave the dates empty to always show this slide.')),
                Screens.all.length > 1 ? h('section', { class: 'form-section' },
                    h('h3', {}, 'Screens'),
                    Screens.picker(Screens.limitedTo(slide())?.map(s => s.id) ?? null, ids => {
                        if (ids) slide().screens = ids; else delete slide().screens;
                        AppState.commit();
                    })) : '',
                h('section', { class: 'form-section' },
                    h('h3', {}, 'Background'),
                    h('div', { class: 'bg-row' }, color, h('span', {}, 'Colour')),
                    h('div', { class: 'bg-row' }, thumb,
                        h('button', {
                            class: 'btn btn-secondary btn-sm', onclick: async () => {
                                const url = await UI.pickImage();
                                if (url) { slide().backgroundImage = url; showImage(); apply(true); }
                            }
                        }, 'Choose image'), removeImage))
            ],
            footer: [
                h('button', { class: 'btn btn-danger-quiet', onclick: () => { dialog.close(); Editor.deleteSlide(); } }, Utils.icon('delete'), 'Delete slide'),
                h('span', { class: 'spacer' }),
                h('button', { class: 'btn btn-primary', onclick: () => dialog.close() }, 'Done')
            ]
        });
    }
};

window.SlideSettings = SlideSettings;
