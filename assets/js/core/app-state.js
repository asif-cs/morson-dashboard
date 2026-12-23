/**
 * File: assets/js/core/app-state.js
 * Description: The slide being edited: its data, undo history and saving.
 *
 * To change something: mutate AppState.slide, call Editor.render() for live feedback,
 * then AppState.commit() once the gesture is finished. One commit is one undo step.
 */

const AppState = {
    slide: null,
    rev: 0,
    meta: {},

    history: [],
    position: 0,
    MAX_HISTORY: 100,

    dirty: false,
    saving: null,

    init(slide, meta) {
        const { rev, ...data } = Utils.clone(slide);
        this.slide = data;
        this.rev = rev;
        this.meta = meta;
        this.history = [JSON.stringify(data)];
        this.position = 0;
        this.autoSave = Utils.debounce(() => this.save(), 900);

        window.addEventListener('beforeunload', e => { if (this.dirty) e.preventDefault(); });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && this.dirty && this.meta.autoSave) this.save();
        });
    },

    element(id) {
        return this.slide.elements.find(el => el.id === id);
    },

    // --- HISTORY ---

    commit() {
        const snapshot = JSON.stringify(this.slide);
        if (snapshot === this.history[this.position]) return;
        this.history.splice(this.position + 1);
        this.history.push(snapshot);
        if (this.history.length > this.MAX_HISTORY) this.history.shift();
        this.position = this.history.length - 1;
        this.changed();
    },

    get canUndo() { return this.position > 0; },
    get canRedo() { return this.position < this.history.length - 1; },
    undo() { if (this.canUndo) this.travel(-1); },
    redo() { if (this.canRedo) this.travel(1); },

    travel(step) {
        this.position += step;
        this.slide = JSON.parse(this.history[this.position]);
        window.Editor.refresh();
        this.changed();
    },

    changed() {
        this.dirty = true;
        window.Editor.updateHistoryButtons();
        if (this.meta.autoSave) {
            GlobalUI.showStatus('Saving…', 'pending');
            this.autoSave();
        } else {
            GlobalUI.showStatus('Unsaved changes', 'dirty');
        }
    },

    // --- SAVING ---

    /** Saves run one at a time; edits made meanwhile are picked up by the next one. */
    async save({ force = false } = {}) {
        this.autoSave.cancel();
        if (this.saving) {
            await this.saving;
            if (!this.dirty) return true;
        }
        this.saving = this._send(force);
        const ok = await this.saving;
        this.saving = null;
        return ok;
    },

    async _send(force) {
        const sent = JSON.stringify(this.slide);
        GlobalUI.showStatus('Saving…', 'pending');
        try {
            // Browsers cap keepalive bodies at 64 KB.
            const { rev } = await Api.post('save_slide', { slide: sent, rev: this.rev, force: force ? 1 : null }, { keepalive: sent.length < 50000 });
            this.rev = rev;
            this.dirty = JSON.stringify(this.slide) !== sent;
            if (this.dirty && this.meta.autoSave) this.autoSave();
            else if (!this.dirty) GlobalUI.showStatus('Saved', 'success');
            return true;
        } catch (error) {
            GlobalUI.showStatus('Not saved', 'error');
            if (error.data?.conflict) this.resolveConflict(error.data.current);
            else UI.toast(error.message, { type: 'error', action: 'Try again', onAction: () => this.save(), duration: 0 });
            return false;
        }
    },

    /** The slide changed in another tab or on another computer. Let the person choose; lose nothing silently. */
    async resolveConflict(current) {
        if (this._resolving) return;
        this._resolving = true;
        const keepMine = await UI.confirm({
            title: 'This slide was changed somewhere else',
            message: 'Another tab or person saved this slide after you opened it. Keep your version and replace theirs, or cancel to load theirs. You can undo back to yours.',
            confirmLabel: 'Keep my version',
            danger: false
        });
        this._resolving = false;
        if (keepMine) return this.save({ force: true });

        const { rev, ...data } = current;
        this.slide = data;
        this.rev = rev;
        this.commit();
        this.autoSave.cancel();
        this.dirty = false;
        window.Editor.refresh();
        GlobalUI.showStatus('Loaded the latest version', 'success');
    }
};

window.AppState = AppState;
