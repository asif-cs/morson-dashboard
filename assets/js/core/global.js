/**
 * File: assets/js/core/global.js
 * Description: Page shell: theme, sidebar, save status and actions available on every page.
 */

const GlobalUI = {
    init() {
        this.initTheme();
        this.initSidebar();
        document.querySelectorAll('[data-new-slide]').forEach(b => b.addEventListener('click', () => this.newSlide(b.dataset.newSlide)));
    },

    // --- SAVE STATUS ---

    showStatus(message, type) {
        const el = document.getElementById('saveStatus');
        if (!el) return;
        const icon = { pending: 'sync', success: 'cloud_done', error: 'cloud_off', dirty: 'edit' }[type];
        el.className = `save-status ${type}`;
        el.replaceChildren(Utils.icon(icon), h('span', {}, message));
        const save = document.getElementById('saveBtn');
        if (save) save.disabled = type === 'success' || type === 'pending';
    },

    // --- THEME ---

    initTheme() {
        const KEY = 'morson_theme_preference';
        const system = matchMedia('(prefers-color-scheme: dark)');
        const select = document.getElementById('themePreferenceSelect');
        const button = document.getElementById('themeToggle');

        const apply = () => {
            const preference = localStorage.getItem(KEY) || 'system';
            const dark = preference === 'dark' || (preference === 'system' && system.matches);
            document.documentElement.dataset.theme = dark ? 'dark' : 'light';
            if (select) select.value = preference;
            if (button) {
                button.querySelector('i').textContent = dark ? 'light_mode' : 'dark_mode';
                button.querySelector('.nav-text').textContent = dark ? 'Light theme' : 'Dark theme';
            }
        };
        const set = value => { localStorage.setItem(KEY, value); apply(); };

        system.addEventListener('change', apply);
        select?.addEventListener('change', () => set(select.value));
        button?.addEventListener('click', () => set(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
        apply();
    },

    // --- SIDEBAR ---

    initSidebar() {
        const root = document.documentElement;
        const toggle = document.getElementById('toggleSidebarBtn');
        const label = () => {
            const collapsed = root.classList.contains('sidebar-collapsed');
            toggle.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
            toggle.setAttribute('aria-label', toggle.title);
            toggle.querySelector('i').textContent = collapsed ? 'last_page' : 'first_page';
        };
        toggle?.addEventListener('click', () => {
            if (root.classList.contains('sidebar-open')) return root.classList.remove('sidebar-open');
            localStorage.setItem('morson_sidebar_collapsed', root.classList.toggle('sidebar-collapsed'));
            label();
        });
        if (toggle) label();
        document.querySelectorAll('[data-open-sidebar]').forEach(b => b.addEventListener('click', () => root.classList.add('sidebar-open')));
        document.getElementById('sidebarOverlay')?.addEventListener('click', () => root.classList.remove('sidebar-open'));
    },

    // --- NEW SLIDE ---

    newSlide(afterId) {
        const templates = [
            ['blank', 'Blank', 'crop_landscape'], ['title', 'Title', 'title'], ['metrics', 'Key figures', 'speed'],
            ['chart', 'Chart', 'show_chart'], ['columns', 'Two columns', 'view_column'], ['photo', 'Photo and caption', 'photo']
        ];
        UI.dialog({
            title: 'New slide',
            size: 'medium',
            body: h('div', { class: 'template-grid' }, templates.map(([id, name, icon]) =>
                h('button', {
                    class: 'template-card',
                    onclick: async () => {
                        try {
                            if (window.AppState?.dirty && !await AppState.save()) return;
                            const { slide } = await Api.post('add_slide', { template: id, after: afterId || null });
                            location.href = `dashboard.php?view=slide_editor&slide_id=${slide.id}`;
                        } catch (error) { UI.error(error); }
                    }
                }, h('span', { class: 'template-icon' }, Utils.icon(icon)), name)))
        });
    }
};

window.GlobalUI = GlobalUI;
document.addEventListener('DOMContentLoaded', () => GlobalUI.init());
