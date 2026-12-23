/**
 * File: assets/js/settings/main.js
 * Description: Settings page. Every control saves by itself, sending only what changed.
 */

const SettingsManager = {
    init() {
        this.meta = window.Morson.data.meta;
        this.pending = {};
        this.flush = Utils.debounce(() => this.send(), 500);
        addEventListener('beforeunload', e => { if (Object.keys(this.pending).length) e.preventDefault(); });

        this.initTabs();
        this.initFields();
        this.initBranding();
        this.initTicker();
        this.initTickerLive();
        this.initScreens();
        this.initSources();
        this.initAccount();
        this.initSystem();
    },

    $(id) { return document.getElementById(id); },

    // --- SAVING ---

    save(changes) {
        if (changes.ticker) changes.ticker = { ...this.pending.ticker, ...changes.ticker };
        Object.assign(this.pending, changes);
        GlobalUI.showStatus('Saving…', 'pending');
        this.flush();
    },

    async send() {
        const changes = this.pending;
        this.pending = {};
        try {
            this.meta = (await Api.post('save_meta', { changes })).meta;
            if (!Object.keys(this.pending).length) GlobalUI.showStatus('Saved', 'success');
        } catch (error) {
            this.pending = { ...changes, ...this.pending };
            GlobalUI.showStatus('Not saved', 'error');
            UI.toast(error.message, { type: 'error', action: 'Try again', onAction: () => this.send(), duration: 0 });
        }
    },

    // --- TABS ---

    initTabs() {
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const show = name => {
            const tab = tabs.find(t => t.dataset.tab === name) || tabs[0];
            tabs.forEach(t => {
                const on = t === tab;
                t.setAttribute('aria-selected', on);
                t.tabIndex = on ? 0 : -1;
                this.$(`tab-${t.dataset.tab}`).hidden = !on;
            });
            if (tab.dataset.tab === 'system' && !this._systemLoaded) {
                this._systemLoaded = true;
                this.loadSystem();
            }
        };
        tabs.forEach((tab, i) => {
            tab.addEventListener('click', () => { history.replaceState(null, '', `#${tab.dataset.tab}`); show(tab.dataset.tab); });
            tab.addEventListener('keydown', e => {
                const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                if (!step) return;
                const next = tabs[(i + step + tabs.length) % tabs.length];
                next.focus();
                next.click();
            });
        });
        show(location.hash.slice(1));
        addEventListener('hashchange', () => show(location.hash.slice(1)));
    },

    // --- GENERAL ---

    initFields() {
        document.querySelectorAll('[data-meta]').forEach(input => {
            const key = input.dataset.meta;
            const read = () => input.type === 'checkbox' ? input.checked : input.type === 'number' ? Utils.clamp(parseInt(input.value, 10) || 10, 1, 86400) : input.value;
            const live = input.type === 'text';
            input.addEventListener(live ? 'input' : 'change', () => {
                if (live && !input.value.trim()) return; // wait for a real name
                this.save({ [key]: read() });
                if (key === 'appName') document.querySelectorAll('.brand-text').forEach(n => { n.textContent = input.value; });
            });
        });
    },

    // --- BRANDING ---

    initBranding() {
        const picker = this.$('accentPicker');
        const setAccent = (hex, save) => {
            picker.value = hex;
            picker.parentElement.style.backgroundColor = hex;
            const root = document.documentElement.style;
            root.setProperty('--color-primary', hex);
            const lin = i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
            root.setProperty('--on-primary', 1.05 / (0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5) + 0.05) >= 3.6 ? '#ffffff' : '#16181d');
            if (save) this.save({ accentColor: hex });
        };
        picker.addEventListener('input', () => setAccent(picker.value, false));
        picker.addEventListener('change', () => setAccent(picker.value, true));
        document.querySelectorAll('[data-accent]').forEach(b => b.addEventListener('click', () => setAccent(b.dataset.accent, true)));

        const showLogo = url => {
            this.$('logoPreview').replaceChildren(url ? h('img', { src: url, alt: 'Current logo' }) : Utils.icon('image'));
            this.$('logoRemove').hidden = !url;
            document.querySelectorAll('.brand-logo').forEach(n => n.replaceChildren(url ? h('img', { src: url, alt: '' }) : Utils.icon('slideshow')));
        };
        this.$('logoChoose').addEventListener('click', async () => {
            const url = await UI.pickImage();
            if (url) { showLogo(url); this.save({ appLogo: url }); }
        });
        this.$('logoRemove').addEventListener('click', () => { showLogo(''); this.save({ appLogo: '' }); });
    },

    // --- TICKER ---

    initTicker() {
        const t = this.meta.ticker;
        this.items = [...t.content];
        this.$('tickerEnabled').addEventListener('change', e => { this.save({ ticker: { enabled: e.target.checked } }); this.tickerPreview(); });
        // Stored as seconds per loop, where more is slower. The slider reads the natural way round.
        this.$('tickerSpeed').addEventListener('input', e => { this.save({ ticker: { speed: 210 - e.target.value } }); });

        for (const [id, key] of [['tickerBg', 'backgroundColor'], ['tickerText', 'textColor']]) {
            this.$(id).addEventListener('input', e => {
                e.target.parentElement.style.backgroundColor = e.target.value;
                this.meta.ticker[key] = e.target.value;
                this.tickerPreview();
                this.save({ ticker: { [key]: e.target.value } });
            });
        }
        this.$('tickerAdd').addEventListener('click', () => { this.items.push(''); this.drawItems(); this.$('tickerItems').lastElementChild.querySelector('[contenteditable]').focus(); });
        this.drawItems();
    },

    saveItems() {
        this.save({ ticker: { content: this.items.filter(i => i.trim()) } });
        this.tickerPreview();
    },

    drawItems() {
        const last = this.items.length - 1;
        const swap = (i, j) => { [this.items[i], this.items[j]] = [this.items[j], this.items[i]]; this.drawItems(); this.saveItems(); };
        this.$('tickerItems').replaceChildren(...this.items.map((item, i) => {
            const text = h('div', { class: 'input ticker-text', contenteditable: 'true', role: 'textbox', 'aria-label': `News item ${i + 1}` });
            text.innerHTML = Utils.cleanHtml(item);
            text.addEventListener('input', () => { this.items[i] = text.textContent.trim() ? Utils.cleanHtml(text.innerHTML) : ''; this.saveItems(); });
            text.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.$('tickerAdd').click(); } });
            text.addEventListener('paste', e => {
                e.preventDefault();
                document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' '));
            });
            const button = (icon, label, disabled, run) => h('button', { class: 'icon-btn small', 'aria-label': label, title: label, disabled, onclick: run }, Utils.icon(icon));
            return h('li', { class: 'ticker-row' }, text,
                button('arrow_upward', 'Move up', i === 0, () => swap(i, i - 1)),
                button('arrow_downward', 'Move down', i === last, () => swap(i, i + 1)),
                button('delete', 'Remove', false, () => { this.items.splice(i, 1); this.drawItems(); this.saveItems(); }));
        }));
        this.tickerPreview();
    },

    tickerPreview() {
        const bar = this.$('tickerPreview'), t = this.meta.ticker;
        Object.assign(bar.style, { backgroundColor: t.backgroundColor, color: t.textColor, opacity: this.$('tickerEnabled').checked ? 1 : 0.4 });
        const spans = this.items.filter(i => i.trim()).map(i => { const span = h('span'); span.innerHTML = Utils.cleanHtml(i); return span; });
        spans.push(...(this.liveItems || []).map(i => h('span', {}, i)));
        bar.replaceChildren(...(spans.length ? spans : [h('span', {}, 'Your news appears here')]));
        this.$('tickerNone').hidden = spans.length > 0;
    },

    // --- TICKER ITEMS FROM AN API ---

    initTickerLive() {
        this.live = this.meta.ticker.live || null;
        const set = (key, read) => e => {
            this.live[key] = read(e.target);
            this.loadLive();
            // Half-typed text stays off the screens: it is saved on Enter or when leaving the box.
            if (e.type === 'change') this.save({ ticker: { live: this.live } });
        };
        const text = input => input.value;
        for (const [id, key, read] of [['liveTemplate', 'template', text], ['livePath', 'path', text], ['liveLimit', 'limit', i => Utils.clamp(parseInt(i.value, 10) || 10, 1, 50)]]) {
            this.$(id).addEventListener('input', set(key, read));
            this.$(id).addEventListener('change', set(key, read));
        }
        this.loadLive = Utils.debounce(() => this.previewLive(), 300);
        this.drawTickerSource();
    },

    drawTickerSource() {
        this.$('tickerSource').replaceChildren(LiveData.sourceSelect(this.live?.source || '', id => {
            this.live = id ? { source: id, template: '', path: '', limit: 10 } : null;
            this.save({ ticker: { live: this.live } });
            this.drawTickerSource();
        }, { none: 'None' }));
        this.$('tickerLive').hidden = !this.live;
        this.liveItems = [];
        this.$('liveFields').replaceChildren();
        if (!this.live) return this.tickerPreview();
        this.$('liveTemplate').value = this.live.template;
        this.$('livePath').value = this.live.path;
        this.$('liveLimit').value = this.live.limit;
        this.previewLive();
    },

    async previewLive() {
        const live = this.live, asked = JSON.stringify(live);
        if (!live) return;
        const say = (text, type = '') => { this.$('liveMessage').textContent = text; this.$('liveMessage').className = `form-message ${type}`; };
        let result = null, problem = '';
        try { result = await Api.post('preview_ticker', { live }); }
        catch (error) { problem = error.message; }
        if (JSON.stringify(this.live) !== asked) return; // changed again meanwhile
        this.liveItems = result?.items || [];
        this.tickerPreview();
        if (!result) return say(problem, 'error');

        const key = JSON.stringify(result.fields.map(f => f.name));
        if (this.$('liveFields').dataset.key !== key || !this.$('liveFields').firstChild) {
            this.$('liveFields').dataset.key = key;
            this.$('liveFields').replaceChildren(LiveData.fieldButtons(result.fields, [this.$('liveTemplate')]));
        }
        const n = result.items.length;
        if (n) say(`${n} ${n === 1 ? 'item' : 'items'}${result.path ? ` from "${result.path}"` : ''}, shown at the top of this page.`);
        else if (result.found) say('The text came out empty. Click a value above to use it.', 'error');
        else say('The API answered with an empty list.');
    },

    // --- SCREENS ---

    initScreens() {
        const change = async (action, fields) => {
            try { this.meta.screens = window.Morson.data.meta.screens = (await Api.post(action, fields)).screens; this.drawScreens(); return true; }
            catch (error) { UI.error(error); this.drawScreens(); return false; }
        };
        this.changeScreens = change;
        this.$('screenForm').addEventListener('submit', async e => {
            e.preventDefault();
            if (await change('add_screen', { name: e.target.elements.name.value })) e.target.reset();
        });
        this.drawScreens();
    },

    drawScreens() {
        this.$('screenList').replaceChildren(...Screens.all.map(s => {
            const link = Screens.link(s.id);
            return h('li', { class: 'screen-row' },
                h('div', {},
                    h('input', { class: 'input', value: s.name, maxlength: 60, 'aria-label': `Name of ${s.name}`, onchange: e => this.changeScreens('rename_screen', { id: s.id, name: e.target.value }) }),
                    h('small', {}, link)),
                h('button', {
                    class: 'icon-btn', title: 'Copy link', 'aria-label': `Copy the link for ${s.name}`, onclick: async () => {
                        try { await navigator.clipboard.writeText(link); UI.toast('Link copied', { type: 'success' }); }
                        catch { UI.toast(`Copy this link: ${link}`, { duration: 0 }); } // clipboard needs HTTPS or localhost
                    }
                }, Utils.icon('content_copy')),
                h('a', { class: 'icon-btn', href: link, target: '_blank', title: 'Open', 'aria-label': `Open ${s.name}` }, Utils.icon('open_in_new')),
                h('button', { class: 'icon-btn', title: 'Remove', 'aria-label': `Remove ${s.name}`, disabled: s.id === 'main', onclick: () => this.removeScreen(s) }, Utils.icon('delete')));
        }));
    },

    async removeScreen(screen) {
        const others = Screens.all.filter(s => s.id !== screen.id).map(s => s.id);
        const stranded = window.Morson.onlyScreens.filter(list => list.includes(screen.id) && !list.some(id => others.includes(id))).length;
        if (await UI.confirm({
            title: `Remove ${screen.name}?`,
            message: 'Its link stops showing slides.' + (stranded ? ` ${stranded === 1 ? 'One slide is' : `${stranded} slides are`} only on this screen and will not show anywhere until you choose another.` : ''),
            confirmLabel: 'Remove screen'
        })) this.changeScreens('remove_screen', { id: screen.id });
    },

    // --- APIS ---

    initSources() {
        this.$('sourceAdd').addEventListener('click', async () => { if (await LiveData.editSource()) this.sourcesChanged(); });
        this.drawSources();
    },

    sourcesChanged() {
        this.drawSources();
        this.drawTickerSource();
    },

    drawSources() {
        const row = s => {
            const uses = window.Morson.usage[s.id] || 0;
            return h('li', { class: 'data-row' },
                h('div', {}, h('strong', {}, s.name), h('small', { class: 'source-url' }, s.url),
                    s.error ? h('small', { class: 'bad' }, `Last check failed: ${s.error}`) : null,
                    h('small', {}, `Updated ${Utils.formatDate(s.fetchedAt * 1000)}, every ${s.minutes} min while a screen uses it`)),
                h('div', { class: 'button-row nowrap' },
                    h('button', { class: 'btn btn-secondary btn-sm', onclick: async () => { if (await LiveData.editSource(s)) this.sourcesChanged(); } }, 'Edit'),
                    h('button', {
                        class: 'btn btn-secondary btn-sm', onclick: async () => {
                            if (!await UI.confirm({
                                title: `Remove ${s.name}?`,
                                message: `The address and key are deleted.${uses ? ' Charts and figures that use it keep their last saved numbers and stop updating.' : ''}`, confirmLabel: 'Remove API'
                            })) return;
                            try {
                                await Api.post('remove_source', { id: s.id });
                                window.Morson.sources = LiveData.sources.filter(x => x.id !== s.id);
                                if (this.live?.source === s.id) { this.live = null; this.save({ ticker: { live: null } }); }
                                this.sourcesChanged();
                            } catch (error) { UI.error(error); }
                        }
                    }, 'Remove')));
        };
        this.$('sourceList').replaceChildren(...(LiveData.sources.length ? LiveData.sources.map(row) : [h('li', { class: 'muted' }, 'None connected yet.')]));
    },

    // --- ACCOUNT ---

    initAccount() {
        const form = this.$('passwordForm');
        form.addEventListener('submit', async e => {
            e.preventDefault();
            const f = form.elements, message = this.$('passwordMessage');
            const say = (text, type) => { message.textContent = text; message.className = `form-message ${type}`; };
            if (f.new.value !== f.repeat.value) return say('The two new passwords do not match.', 'error');
            try {
                await Api.post('change_password', { current: f.current.value, new: f.new.value });
                form.reset();
                say('Password changed. Other devices have been signed out.', 'success');
                this.$('passwordWarning')?.remove();
            } catch (error) { say(error.message, 'error'); }
        });
    },

    // --- SYSTEM ---

    initSystem() {
        const reloadAfter = async (action, fields) => {
            try { await Api.post(action, fields); location.reload(); }
            catch (error) { UI.error(error); }
        };
        this.reloadAfter = reloadAfter;

        const file = this.$('restoreFile');
        this.$('restoreBtn').addEventListener('click', () => file.click());
        file.addEventListener('change', async () => {
            const chosen = file.files[0];
            file.value = '';
            if (chosen && await UI.confirm({
                title: 'Replace all slides and settings?',
                message: `Everything will be replaced with the contents of ${chosen.name}. The current version is kept as a restore point.`,
                confirmLabel: 'Replace everything'
            })) reloadAfter('restore_config', { backup_file: chosen });
        });

        this.$('resetBtn').addEventListener('click', async () => {
            if (await UI.confirm({
                title: 'Reset everything?',
                message: 'All slides and settings go back to a fresh install, and screens go blank. Your password stays the same. The current version is kept as a restore point, except for connected APIs, which have to be set up again.',
                confirmLabel: 'Reset everything'
            })) reloadAfter('factory_reset');
        });

        this.$('cleanupBtn').addEventListener('click', async () => {
            if (!await UI.confirm({
                title: 'Delete unused images?',
                message: 'This frees the space for good. Images used by a slide, a deleted slide or a restore point are kept, and so is anything uploaded in the last hour.',
                confirmLabel: 'Delete unused images'
            })) return;
            try {
                const { deleted } = await Api.post('cleanup_storage');
                UI.toast(`Deleted ${deleted} unused ${deleted === 1 ? 'image' : 'images'}`, { type: 'success' });
                this.loadStorage();
            } catch (error) { UI.error(error); }
        });
    },

    loadSystem() {
        this.loadRestorePoints();
        this.loadStorage();
        this.loadHealth();
    },

    async loadRestorePoints() {
        try {
            const { snapshots, deleted } = await Api.post('list_restore_points');
            const row = (title, detail, run) => h('li', { class: 'data-row' }, h('div', {}, h('strong', {}, title), h('span', { class: 'muted' }, detail)),
                h('button', { class: 'btn btn-secondary btn-sm', onclick: run }, 'Restore'));

            this.$('snapshotList').replaceChildren(...(snapshots.length ? snapshots.map(s => row(Utils.formatDate(s.createdAt * 1000),
                `${s.reason === 'Daily' ? 'Before that day\u2019s first edit' : s.reason}, ${s.slides} slides`, async () => {
                    if (await UI.confirm({
                        title: 'Go back to this version?', danger: false,
                        message: `All slides and settings return to how they were on ${Utils.formatDate(s.createdAt * 1000)}. The current version is kept as a restore point.`,
                        confirmLabel: 'Go back'
                    })) this.reloadAfter('restore_snapshot', { id: s.id });
                })) : [h('li', { class: 'muted' }, 'None yet. One is saved before the first edit of each day.')]));

            this.$('deletedList').replaceChildren(...(deleted.length ? deleted.map(d => row(d.name, `Deleted ${Utils.formatDate(d.deletedAt * 1000)}`, async () => {
                try {
                    await Api.post('undelete_slides', { ids: [d.id] });
                    UI.toast(`Restored "${d.name}"`, { type: 'success' });
                    this.loadRestorePoints();
                } catch (error) { UI.error(error); }
            })) : [h('li', { class: 'muted' }, 'No deleted slides.')]));
        } catch (error) { UI.error(error); }
    },

    async loadStorage() {
        try {
            const s = await Api.post('analyze_storage');
            this.$('storageSummary').textContent = `${s.total} ${s.total === 1 ? 'image' : 'images'}, ${Utils.formatBytes(s.totalSize)}. `
                + (s.unused.length ? `${s.unused.length} not used anywhere (${Utils.formatBytes(s.unusedSize)}).` : 'All of them are in use.');
            this.$('unusedGrid').replaceChildren(...s.unused.map(f => h('img', { src: f.url, alt: `Unused image, ${Utils.formatBytes(f.size)}`, loading: 'lazy' })));
            this.$('cleanupBtn').hidden = !s.unused.length;
        } catch (error) { UI.error(error); }
    },

    async loadHealth() {
        try {
            const { health: x } = await Api.post('get_system_health');
            const rows = [
                ['Data folder', x.dataWritable ? 'Writable' : 'Not writable: changes cannot be saved', x.dataWritable],
                ['Uploads folder', x.uploadsWritable ? 'Writable' : 'Not writable: images cannot be added', x.uploadsWritable],
                ['Free space', x.freeSpace ? Utils.formatBytes(x.freeSpace) : 'Unknown', !x.freeSpace || x.freeSpace > 200 * 1024 * 1024],
                ['Largest upload', x.uploadLimit, true],
                ['Images in backups', x.zip ? 'Included' : 'Left out: the PHP zip extension is missing', x.zip],
                ['PHP', x.php, true]
            ];
            this.$('healthList').replaceChildren(...rows.flatMap(([name, value, ok]) => [h('dt', {}, name), h('dd', { class: ok ? '' : 'bad' }, value)]));
        } catch (error) { UI.error(error); }
    }
};

document.addEventListener('DOMContentLoaded', () => SettingsManager.init());
