/**
 * File: assets/js/dashboard/player.js
 * Description: The slideshow. Built to run unattended: picks up edits by itself, keeps playing
 * through network failures, and never leaves the screen blank while an image loads.
 */

const DashboardPlayer = {
    POLL_MS: 15000,

    feed: null,
    build: null,
    current: null,      // { slide, layer, json }
    elapsed: 0,
    paused: false,
    busy: false,

    init() {
        this.feed = window.Morson.feed;
        this.build = window.Morson.build;
        this.single = window.Morson.single;
        this.stage = document.getElementById('playerStage');
        this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

        const fit = () => {
            const scale = Math.min(innerWidth / STAGE.width, innerHeight / STAGE.height);
            this.stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
        };
        fit();
        addEventListener('resize', fit);

        this.bindControls();
        this.renderTicker();
        this.keepAwake();
        this.show(this.next(null));

        let last = performance.now();
        setInterval(() => {
            const now = performance.now();
            if (!this.paused) this.elapsed += now - last;
            last = now;
            this.tick();
        }, 100);
        setInterval(() => this.poll(), this.POLL_MS);
    },

    // --- PLAYLIST ---

    /** Schedules are checked here too, so they work even while the server is unreachable. */
    playlist() {
        return this.single ? this.feed.slides : this.feed.slides.filter(s => Utils.slideStatus(s) === 'live');
    },

    next(slide, step = 1) {
        const all = this.feed.slides, live = new Set(this.playlist().map(s => s.id));
        if (!live.size) return null;
        // Walk from the current position, so a slide that was just removed does not restart the loop.
        let i = slide ? all.findIndex(s => s.id === slide.id) : -1;
        if (i < 0) i = step > 0 ? (this._lastIndex ?? 0) - 1 : (this._lastIndex ?? 0);
        for (let n = 0; n < all.length; n++) {
            i = (i + step + all.length) % all.length;
            if (live.has(all[i].id)) return all[i];
        }
        return null;
    },

    tick() {
        const slide = this.current?.slide;
        const duration = (slide?.duration || this.feed.meta.defaultDuration || 10) * 1000;
        document.getElementById('playerProgress').style.transform = `scaleX(${slide ? Math.min(1, this.elapsed / duration) : 0})`;
        if (this.busy || this.paused || (slide && this.elapsed < duration)) return;
        const next = this.next(slide);
        // A lone slide stays up instead of flashing every few seconds.
        if (next?.id === slide?.id) { this.elapsed = 0; return; }
        this.show(next);
    },

    go(step) {
        const next = this.next(this.current?.slide, step);
        if (next && !this.busy) this.show(next, step);
    },

    // --- SHOWING ---

    async show(slide, step = 1) {
        this.busy = true;
        const old = this.current;
        const layer = h('div', { class: 'stage player-layer' });

        if (slide) {
            this._lastIndex = this.feed.slides.findIndex(s => s.id === slide.id);
            await this.preload(slide);
            this.stage.append(layer);
            SlideRenderer.renderSlide(slide, layer, { animate: !this.reducedMotion && old?.slide?.id !== slide.id });
        } else {
            layer.append(h('div', { class: 'player-empty' },
                this.feed.meta.appLogo ? h('img', { src: this.feed.meta.appLogo, alt: '' }) : null,
                h('p', {}, this.feed.unknownScreen ? 'This screen is no longer set up' : this.feed.meta.appName)));
            this.stage.append(layer);
        }
        this.current = { slide, layer, json: JSON.stringify(slide) };
        this.elapsed = 0;

        const kind = this.reducedMotion || !old || old.slide?.id === slide?.id ? 'none' : this.feed.meta.transition;
        const frames = {
            fade: [[{ opacity: 0 }, { opacity: 1 }], null],
            slide: [[{ transform: `translateX(${100 * step}%)` }, { transform: 'none' }], [{ transform: 'none' }, { transform: `translateX(${-100 * step}%)` }]],
            zoom: [[{ opacity: 0, transform: 'scale(1.06)' }, { opacity: 1, transform: 'none' }], null]
        }[kind];
        if (frames) {
            const timing = { duration: 700, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' };
            const enter = layer.animate(frames[0], timing);
            if (frames[1]) old.layer.animate(frames[1], timing);
            // Background tabs can hold animations back, so never wait on them indefinitely.
            await Promise.race([enter.finished, new Promise(r => setTimeout(r, 1000))]).catch(() => {});
            enter.cancel();
        }
        if (old) { SlideRenderer.clear(old.layer); old.layer.remove(); }
        this.busy = false;

        const upcoming = this.next(slide);
        if (upcoming) this.preload(upcoming);
    },

    /** Resolves when the slide's images are ready, or after 4 seconds, whichever is first. */
    preload(slide) {
        const urls = [slide.backgroundImage, ...slide.elements.filter(e => e.type === 'image').map(e => e.src)].map(u => SlideRenderer.safeUrl(u)).filter(Boolean);
        const loads = urls.map(src => { const img = new Image(); img.src = src; return img.decode().catch(() => {}); });
        return Promise.race([Promise.all([SlideRenderer.fontsReady, ...loads]), new Promise(r => setTimeout(r, 4000))]);
    },

    // --- LIVE UPDATES ---

    async poll() {
        const which = this.single ? `&slide=${encodeURIComponent(this.single)}` : `&screen=${encodeURIComponent(window.Morson.screen)}`;
        let data;
        try {
            const response = await fetch(`dashboard_preview.php?feed=1&version=${encodeURIComponent(this.feed.version)}${which}`, { signal: AbortSignal.timeout(10000) });
            data = await response.json();
        } catch {
            return; // keep playing what we have; the next poll will catch up
        }
        // The app itself was updated: reload to get the new code.
        if (data.build && data.build !== this.build) return location.reload();
        if (!data.feed) return;

        this.feed = data.feed;
        this.renderTicker();
        const slide = this.current?.slide;
        const updated = slide && this.feed.slides.find(s => s.id === slide.id);
        if (updated && JSON.stringify(updated) !== this.current.json && !this.busy) {
            const elapsed = this.elapsed;
            await this.show(updated);
            this.elapsed = elapsed;
        } else if (!updated && !this.busy) {
            this.show(this.next(slide));
        }
    },

    // --- TICKER ---

    renderTicker() {
        const t = this.feed.meta.ticker;
        const key = JSON.stringify(t);
        if (key === this._ticker) return; // do not restart the scroll for unrelated edits
        this._ticker = key;

        // Fresh prices or headlines carry on from the same spot instead of jumping back to the start.
        const progress = this.tickerAnimation?.effect.getComputedTiming().progress || 0;
        const travelled = progress * (this._tickerWidth || 0);
        this.tickerAnimation = null;

        document.getElementById('newsTicker')?.remove();
        if (!t.enabled || !t.content.length) return;
        const group = () => h('div', { class: 'ticker-group' }, t.content.map(item => {
            const span = h('span', { class: 'ticker-item' });
            span.innerHTML = Utils.cleanHtml(item);
            return span;
        }));
        const track = h('div', { class: 'ticker-track' }, group());
        this.stage.append(h('div', { id: 'newsTicker', class: 'news-ticker', style: { backgroundColor: t.backgroundColor, color: t.textColor } }, track));

        SlideRenderer.fontsReady.then(() => {
            const width = track.firstChild.offsetWidth;
            if (!width || !track.isConnected) return;
            // Enough copies to fill the bar, moving by exactly one, gives a seamless loop.
            for (let i = 0; i < Math.ceil(STAGE.width / width); i++) track.append(group());
            // "speed" is the seconds for the original three-copies-plus-screen distance.
            const seconds = t.speed * width / (3 * width + STAGE.width);
            this.tickerAnimation = track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-width}px)` }], { duration: seconds * 1000, iterations: Infinity });
            this.tickerAnimation.currentTime = (travelled % width) / width * seconds * 1000;
            this._tickerWidth = width;
            if (this.paused) this.tickerAnimation.pause();
        });
    },

    // --- CONTROLS ---

    bindControls() {
        const on = (id, run) => document.getElementById(id).addEventListener('click', run);
        on('playerPrev', () => this.go(-1));
        on('playerNext', () => this.go(1));
        on('playerPause', () => this.togglePause());
        on('playerFullscreen', () => this.toggleFullscreen());

        document.addEventListener('keydown', e => {
            const run = {
                ArrowRight: () => this.go(1), PageDown: () => this.go(1),
                ArrowLeft: () => this.go(-1), PageUp: () => this.go(-1),
                ' ': () => this.togglePause(), f: () => this.toggleFullscreen()
            }[e.key];
            if (!run || (e.key === ' ' && e.target.closest('button'))) return;
            e.preventDefault();
            run();
        });

        // Controls and cursor disappear when nobody is using them.
        let timer;
        const wake = () => {
            document.body.classList.add('controls-visible');
            clearTimeout(timer);
            timer = setTimeout(() => document.body.classList.remove('controls-visible'), 2500);
        };
        ['pointermove', 'pointerdown', 'keydown'].forEach(type => document.addEventListener(type, wake));
    },

    togglePause() {
        this.paused = !this.paused;
        const button = document.getElementById('playerPause');
        button.title = this.paused ? 'Play (Space)' : 'Pause (Space)';
        button.setAttribute('aria-label', button.title);
        button.firstElementChild.textContent = this.paused ? 'play_arrow' : 'pause';
        this.tickerAnimation?.[this.paused ? 'pause' : 'play']();
    },

    toggleFullscreen() {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => {});
    },

    /** Ask the device not to sleep. Only available over HTTPS or on localhost. */
    keepAwake() {
        const request = () => {
            if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {});
        };
        request();
        document.addEventListener('visibilitychange', request);
    }
};

document.addEventListener('DOMContentLoaded', () => DashboardPlayer.init());
