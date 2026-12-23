/**
 * File: assets/js/core/slide-renderer.js
 * Description: Turns slide data into DOM. Used by the editor, the thumbnails AND the player,
 * so a slide looks the same everywhere. Never mutates the data it is given.
 */

const STAGE = { width: 1920, height: 1080 };

const SlideRenderer = {
    TEXT_TYPES: ['text', 'heading', 'textBlock'],
    CATEGORICAL: ['pie', 'doughnut', 'polarArea'],

    // Canvas text does not repaint when a web font arrives, so charts wait for it.
    fontsReady: Promise.all(['400 16px Poppins', '600 16px Poppins'].map(f => document.fonts.load(f))).catch(() => {}),

    isText(el) {
        return this.TEXT_TYPES.includes(el.type);
    },

    sorted(elements) {
        const z = el => parseInt(el.styles?.zIndex ?? 10, 10);
        return [...(elements || [])].sort((a, b) => z(a) - z(b));
    },

    // --- SLIDES ---

    /** @param opts.animate  play chart entrance animations
     *  @param opts.thumbnail  cheaper charts for small previews */
    renderSlide(slide, stage, opts = {}) {
        this.clear(stage);
        this.paintBackground(slide, stage);
        for (const el of this.sorted(slide.elements)) {
            const node = this.createElement(el);
            stage.append(node);
            this.mount(node, el, opts);
        }
    },

    clear(stage) {
        stage.querySelectorAll('canvas').forEach(c => c.chart?.destroy());
        stage.replaceChildren();
    },

    paintBackground(slide, stage) {
        const image = this.safeUrl(slide.backgroundImage);
        // Older slides stored "transparent" behind an image; show white if the image is missing.
        const color = !slide.backgroundColor || slide.backgroundColor === 'transparent' ? '#ffffff' : slide.backgroundColor;
        Object.assign(stage.style, {
            backgroundColor: color,
            backgroundImage: image ? `url("${image}")` : 'none',
            backgroundSize: 'cover',
            backgroundPosition: 'center'
        });
    },

    /** A stage that keeps itself scaled to the width of its host. */
    mountThumbnail(slide, host) {
        const stage = h('div', { class: 'stage', 'aria-hidden': 'true' });
        host.replaceChildren(stage);
        const fit = () => { stage.style.transform = `scale(${host.clientWidth / STAGE.width})`; };
        fit();
        new ResizeObserver(fit).observe(host);
        this.renderSlide(slide, stage, { thumbnail: true });
    },

    // --- ELEMENTS ---

    createElement(el) {
        const node = h('div', { class: `canvas-element type-${el.type}`, dataset: { elementId: el.id } });
        this.applyStyles(node, el);
        const content = h('div', { class: 'element-content' });
        node.append(content);

        if (this.isText(el)) {
            content.innerHTML = this.richText(el.content);
        } else if (el.type === 'image') {
            const src = this.safeUrl(el.src);
            content.append(src
                ? h('img', { src, alt: el.alt || '', style: { objectFit: el.styles?.objectFit || 'cover', objectPosition: el.styles?.objectPosition || '50% 50%' } })
                : h('div', { class: 'image-placeholder' }, Utils.icon('image')));
        } else if (el.type === 'metric') {
            content.append(this.metric(el));
        } else if (el.type === 'clock') {
            content.dataset.clock = JSON.stringify({ format: el.format || 'time', hour12: !!el.hour12, timeZone: el.timeZone || undefined });
            this.updateClock(content);
        } else if (el.type === 'chart') {
            content.append(h('canvas', { role: 'img', 'aria-label': el.chartOptions?.title || 'Chart' }));
        }
        return node;
    },

    /** Second step, once the node is in the document and has a size. */
    mount(node, el, opts = {}) {
        if (el.type !== 'chart') return;
        const canvas = node.querySelector('canvas');
        this.fontsReady.then(() => { if (canvas.isConnected) this.drawChart(canvas, el, opts); });
    },

    destroy(node) {
        node.querySelectorAll('canvas').forEach(c => c.chart?.destroy());
        node.remove();
    },

    applyStyles(node, el) {
        const s = el.styles || {};
        const border = parseFloat(s.borderWidth) || 0;
        Object.assign(node.style, {
            left: `${el.x}px`,
            top: `${el.y}px`,
            width: `${el.width}px`,
            // A text panel grows when its text needs the room, so nothing is ever cut off on screen.
            height: this.isText(el) ? 'auto' : `${el.height}px`,
            minHeight: this.isText(el) ? `${el.height}px` : '',
            zIndex: s.zIndex ?? 10,
            backgroundColor: s.backgroundColor || 'transparent',
            color: s.color || '#000000',
            fontSize: `${parseFloat(s.fontSize) || 16}px`,
            fontFamily: s.fontFamily || 'Poppins, sans-serif',
            fontWeight: s.fontWeight || 'normal',
            fontStyle: s.fontStyle || 'normal',
            textDecoration: s.textDecoration || 'none',
            textAlign: s.textAlign || 'left',
            lineHeight: s.lineHeight || 'normal',
            padding: s.padding || '0px',
            borderRadius: el.type === 'shape' && el.shape === 'ellipse' ? '50%' : `${parseFloat(s.borderRadius) || 0}px`,
            border: border ? `${border}px solid ${s.borderColor || '#000000'}` : 'none',
            opacity: s.opacity ?? 1,
            boxShadow: { soft: '0 8px 30px rgba(0,0,0,.12)', strong: '0 16px 60px rgba(0,0,0,.35)' }[s.shadow] || 'none',
            backdropFilter: s.backdropFilter || 'none',
            webkitBackdropFilter: s.backdropFilter || 'none'
        });
    },

    /** Clean the markup and honour **bold**, which appears in pasted content. */
    richText(html) {
        return Utils.cleanHtml(html).replace(/\*\*([^*<>]+)\*\*/g, '<b>$1</b>');
    },

    safeUrl(url) {
        return /^(https?:\/\/|uploads\/|data:image\/(png|jpeg|gif|webp);base64,)[^"'()\\\s]+$/i.test(url || '') ? url : '';
    },

    metric(el) {
        const delta = String(el.delta || '').trim();
        const direction = /^[-\u2212]/.test(delta) ? 'down' : /^\+/.test(delta) ? 'up' : '';
        const good = !direction || el.deltaColor === 'none' ? '' : (direction === 'up') === (el.deltaColor !== 'inverse') ? 'good' : 'bad';
        return h('div', { class: 'metric' },
            el.label ? h('div', { class: 'metric-label' }, el.label) : null,
            h('div', { class: 'metric-value' }, el.value || ''),
            delta ? h('div', { class: `metric-delta ${good}` }, direction ? Utils.icon(direction === 'up' ? 'arrow_upward' : 'arrow_downward') : null, delta) : null);
    },

    // --- CLOCKS ---

    updateClock(node) {
        const { format, hour12, timeZone } = JSON.parse(node.dataset.clock);
        const time = { hour: '2-digit', minute: '2-digit', hour12 };
        const date = { weekday: 'long', day: 'numeric', month: 'long' };
        const options = { time, date, datetime: { ...date, ...time } }[format] || time;
        let text;
        try { text = new Date().toLocaleString('en-GB', { ...options, timeZone }); }
        catch { text = new Date().toLocaleString('en-GB', options); } // unknown time zone
        if (node.textContent !== text) node.textContent = text;
    },

    // --- CHARTS ---

    /** Chart.js configuration for an element, built from a copy of its data. */
    chartConfig(el, { animate = false, thumbnail = false } = {}) {
        const type = el.chartType || 'bar';
        const o = el.chartOptions || {};
        const family = el.styles?.fontFamily || 'Poppins, sans-serif';
        const size = parseFloat(el.styles?.fontSize) || 16;
        const small = parseFloat(o.axisFontSize) || size * 0.7;
        const categorical = this.CATEGORICAL.includes(type);
        const lineLike = type === 'line' || type === 'radar';
        const legendColor = o.legendColor || '#000000';
        const axisColor = o.axisColor || '#666666';
        const data = Utils.clone(el.chartData || { labels: [], datasets: [] });
        const first = c => Array.isArray(c) ? c[0] : c;

        for (const ds of data.datasets) {
            const fallback = first(ds.backgroundColor) || '#3b82f6';
            if (lineLike) {
                // One colour per line; a filled area is a light tint so lines behind it stay visible.
                const line = first(ds.borderColor) || fallback;
                const area = o.area || ds.fill;
                ds.borderColor = line;
                ds.pointBackgroundColor = line;
                ds.fill = area ? (type === 'line' ? 'origin' : true) : false;
                ds.backgroundColor = area ? Utils.toRgba(Utils.parseColor(line).hex, 0.18) : line;
                ds.borderWidth = Math.max(3, ds.borderWidth || 0);
                ds.pointRadius = 4;
            } else {
                for (const key of ['backgroundColor', 'borderColor']) {
                    if (Array.isArray(ds[key])) ds[key] = data.labels.map((_, i) => ds[key][i] || fallback);
                }
                if (categorical) Object.assign(ds, { borderColor: el.styles?.backgroundColor || '#ffffff', borderWidth: 3 });
                else Object.assign(ds, { borderWidth: 0, borderRadius: 4, maxBarThickness: 160 });
            }
        }

        const format = v => `${o.valuePrefix || ''}${typeof v === 'number' ? v.toLocaleString('en-GB') : v}${o.valueSuffix || ''}`;
        const ticks = { color: axisColor, font: { family, size: small } };
        const horizontal = type === 'bar' && o.indexAxis === 'y';
        const valueAxis = {
            stacked: !!o.stacked, beginAtZero: type === 'bar' || !!o.area, border: { display: false },
            ticks: { ...ticks, callback: format, maxTicksLimit: 7 }, grid: { color: Utils.toRgba(Utils.parseColor(axisColor).hex, 0.2), drawBorder: false }
        };
        const labelAxis = { stacked: !!o.stacked, ticks, grid: { display: false, drawBorder: false } };

        return {
            type, data,
            options: {
                responsive: true,
                maintainAspectRatio: false,
                devicePixelRatio: thumbnail ? 0.5 : Math.max(1, window.devicePixelRatio || 1),
                animation: animate ? { duration: 900, easing: 'easeOutQuart' } : false,
                events: [],
                indexAxis: horizontal ? 'y' : 'x',
                layout: { padding: { top: o.showValues && !o.title ? size : 0, right: o.showValues && horizontal ? size * 2 : 0 } },
                scales: categorical ? (type === 'polarArea' ? { r: { ticks: { display: false } } } : {})
                    : type === 'radar' ? { r: { beginAtZero: true, ticks: { ...ticks, backdropColor: 'transparent', maxTicksLimit: 5 }, pointLabels: { color: axisColor, font: { family, size: small } }, grid: { color: valueAxis.grid.color }, angleLines: { color: valueAxis.grid.color } } }
                    : horizontal ? { x: valueAxis, y: labelAxis } : { x: labelAxis, y: valueAxis },
                plugins: {
                    title: { display: !!o.title, text: o.title, color: o.titleColor || '#000000', font: { family, size, weight: '600' }, padding: { bottom: size * 0.6 } },
                    legend: {
                        display: o.showLegend !== false && o.legendPosition !== 'hidden',
                        position: ['top', 'bottom', 'left', 'right'].includes(o.legendPosition) ? o.legendPosition : 'top',
                        labels: { color: legendColor, font: { family, size: parseFloat(o.legendFontSize) || size * 0.7 }, boxWidth: small * 0.8, boxHeight: small * 0.8, padding: small }
                    },
                    valueLabels: { enabled: !!o.showValues, format, color: axisColor, font: `600 ${small}px ${family}` }
                }
            },
            plugins: [this.valueLabels]
        };
    },

    /** Print each value on the chart, because nobody can hover a wall screen. */
    valueLabels: {
        id: 'valueLabels',
        afterDatasetsDraw(chart, _args, o) {
            if (!o.enabled) return;
            const { ctx } = chart;
            const type = chart.config.type;
            const horizontal = chart.options.indexAxis === 'y';
            const stacked = chart.options.scales?.x?.stacked;
            ctx.save();
            ctx.font = o.font;
            chart.data.datasets.forEach((ds, i) => {
                if (!chart.isDatasetVisible(i)) return;
                chart.getDatasetMeta(i).data.forEach((item, j) => {
                    const value = ds.data[j];
                    if (value === null || value === undefined) return;
                    let { x, y } = item.tooltipPosition();
                    ctx.fillStyle = o.color;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'bottom';
                    if (type === 'pie' || type === 'doughnut' || type === 'polarArea' || stacked) {
                        const bg = Array.isArray(ds.backgroundColor) ? ds.backgroundColor[j] : ds.backgroundColor;
                        const { hex } = Utils.parseColor(bg);
                        const [r, g, b] = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
                        ctx.fillStyle = r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#16181d' : '#ffffff';
                        ctx.textBaseline = 'middle';
                        if (stacked) ({ x, y } = item.getCenterPoint());
                    } else if (horizontal) {
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'middle';
                        x += 10;
                    } else {
                        y -= 8;
                    }
                    ctx.fillText(o.format(value), x, y);
                });
            });
            ctx.restore();
        }
    },

    drawChart(canvas, el, opts) {
        if (typeof Chart === 'undefined') return;
        canvas.chart?.destroy();
        try {
            canvas.chart = new Chart(canvas, this.chartConfig(el, opts));
        } catch (error) {
            console.warn('Chart could not be drawn', el.id, error);
        }
    }
};

setInterval(() => document.querySelectorAll('[data-clock]').forEach(n => SlideRenderer.updateClock(n)), 1000);

window.STAGE = STAGE;
window.SlideRenderer = SlideRenderer;
