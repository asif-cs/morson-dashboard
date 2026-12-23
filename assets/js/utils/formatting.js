/**
 * File: assets/js/utils/formatting.js
 * Description: Pure helpers: ids, colours, sizes, dates, DOM building and HTML cleaning.
 */

const Utils = {
    generateId(prefix = 'el') {
        const bytes = crypto.getRandomValues(new Uint8Array(6));
        return `${prefix}_${Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')}`;
    },

    clone(value) {
        return JSON.parse(JSON.stringify(value));
    },

    clamp(n, min, max) {
        return Math.min(max, Math.max(min, n));
    },

    debounce(fn, wait) {
        let timer;
        const run = (...args) => {
            clearTimeout(timer);
            timer = setTimeout(() => fn(...args), wait);
        };
        run.cancel = () => clearTimeout(timer);
        return run;
    },

    /** Any stored colour -> { hex, alpha }, which is what colour and opacity inputs need. */
    parseColor(value, fallback = '#ffffff') {
        const v = String(value || '').trim();
        if (v === 'transparent') return { hex: fallback, alpha: 0 };
        let m = /^#([0-9a-f]{3,8})$/i.exec(v);
        if (m) {
            let h = m[1];
            if (h.length < 6) h = [...h].map(c => c + c).join('');
            return { hex: `#${h.slice(0, 6).toLowerCase()}`, alpha: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
        }
        m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?/.exec(v);
        if (m) {
            const hex = [m[1], m[2], m[3]].map(n => Math.round(n).toString(16).padStart(2, '0')).join('');
            return { hex: `#${hex}`, alpha: m[4] === undefined ? 1 : parseFloat(m[4]) };
        }
        return { hex: fallback, alpha: 1 };
    },

    toRgba(hex, alpha) {
        if (alpha >= 1) return hex;
        const n = parseInt(hex.slice(1), 16);
        return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(alpha * 100) / 100})`;
    },

    formatBytes(bytes) {
        if (!bytes) return '0 KB';
        const units = ['KB', 'MB', 'GB', 'TB'];
        let n = bytes / 1024, i = 0;
        while (n >= 1000 && i < units.length - 1) { n /= 1024; i++; }
        return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
    },

    formatDuration(seconds) {
        const s = Math.round(seconds);
        if (s < 60) return `${s}s`;
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
        return h ? `${h}h ${m}m` : r ? `${m}m ${r}s` : `${m}m`;
    },

    formatDate(value) {
        return new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    },

    /** Stored UTC time <-> the local value used by <input type="datetime-local">. */
    toLocalInput(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    },
    fromLocalInput(value) {
        return value ? new Date(value).toISOString() : '';
    },

    /** Is this slide currently part of the loop? Returns live | hidden | scheduled | ended. */
    slideStatus(slide, now = Date.now()) {
        if (slide.hidden) return 'hidden';
        if (slide.showFrom && Date.parse(slide.showFrom) > now) return 'scheduled';
        if (slide.showUntil && Date.parse(slide.showUntil) <= now) return 'ended';
        return 'live';
    },

    /**
     * Build a DOM element. Text is always inserted as text, never as HTML.
     * h('button', { class: 'btn', onclick: fn }, 'Save')
     */
    h(tag, props = {}, ...children) {
        const el = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (value === null || value === undefined || value === false) continue;
            if (key === 'class') el.className = value;
            else if (key === 'style') Object.assign(el.style, value);
            else if (key === 'dataset') Object.assign(el.dataset, value);
            else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
            else if (['value', 'checked', 'disabled', 'selected', 'draggable'].includes(key)) el[key] = value;
            else el.setAttribute(key, value === true ? '' : value);
        }
        el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
        return el;
    },

    icon(name) {
        return Utils.h('i', { class: 'material-icons', 'aria-hidden': 'true' }, name);
    },

    /** Mirror of app/Sanitizer.php, for content that has not been through the server yet. */
    cleanHtml(html) {
        if (!/[<&]/.test(html || '')) return html || '';
        const TAGS = /^(b|strong|i|em|u|s|strike|br|div|p|span|font|ul|ol|li|sub|sup|small|h[1-4])$/;
        const DROP = /^(script|style|iframe|object|embed|template|noscript|svg|math|link|meta|title|textarea|select)$/;
        const CSS = ['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'font-family',
            'text-align', 'text-decoration', 'text-decoration-line', 'line-height', 'letter-spacing'];
        const body = new DOMParser().parseFromString(html, 'text/html').body;

        const walk = (parent) => {
            for (const node of [...parent.childNodes]) {
                if (node.nodeType === 3) continue;
                const tag = node.nodeName.toLowerCase();
                if (node.nodeType !== 1 || DROP.test(tag)) { node.remove(); continue; }
                walk(node);
                if (!TAGS.test(tag)) { node.replaceWith(...node.childNodes); continue; }
                const styles = CSS.map(p => [p, node.style?.getPropertyValue(p)]).filter(([, v]) => v && !/url|expression/i.test(v));
                for (const attr of [...node.attributes]) {
                    if (!(tag === 'font' && ['color', 'size', 'face'].includes(attr.name))) node.removeAttribute(attr.name);
                }
                if (styles.length) node.setAttribute('style', styles.map(([p, v]) => `${p}: ${v}`).join('; '));
            }
        };
        walk(body);
        return body.innerHTML;
    }
};

window.Utils = Utils;
window.h = Utils.h;
