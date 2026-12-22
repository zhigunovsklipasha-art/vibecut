/* VibeCut — управление воспроизведением: часы, синхронизация видео и Web Audio, перемотка */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;

  class PreviewController {
    constructor(opts) {
      this.store = opts.store;
      this.state = opts.state;
      this.canvas = opts.canvas;
      this.audio = opts.audio;
      this.onTime = opts.onTime || function () {};
      this.onTransport = opts.onTransport || function () {};
      this.onError = opts.onError || function () {};
      this.renderer = new Vibe.Renderer(this.canvas, {
        getProject: () => this.store.project,
        getRuntime: () => Vibe.media.runtime,
        onUpdate: () => this._scheduleRedraw()
      });
      this._raf = 0;
      this._token = 0;
      this._startTime = 0;
      this._startWall = 0;
      this._redrawScheduled = false;
      this.resize();
    }

    /** Подгоняет разрешение canvas под проект (не больше 1280 по большей стороне — для плавности превью). */
    resize() {
      const p = this.store.project;
      const scale = Math.min(1, 1280 / Math.max(p.width, p.height));
      const w = Math.max(16, Math.round(p.width * scale));
      const h = Math.max(16, Math.round(p.height * scale));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      return { w: w, h: h, scale: scale };
    }

    _scheduleRedraw() {
      if (this.state.playing || this._redrawScheduled) return;
      this._redrawScheduled = true;
      requestAnimationFrame(() => {
        this._redrawScheduled = false;
        if (!this.state.playing) this.renderer.renderFrame(this.state.currentTime, { playing: false });
      });
    }

    redraw() {
      if (!this.state.playing) this._scheduleRedraw();
    }

    drawNow() {
      this.renderer.renderFrame(this.state.currentTime, { playing: false });
    }

    async play() {
      if (this.state.playing) return;
      const p = this.store.project;
      const total = U.projectDuration(p);
      if (total <= 0.01) {
        this.onError('Сначала добавьте клипы на таймлайн');
        return;
      }
      if (this.state.currentTime >= total - 0.02) {
        this.state.currentTime = 0;
        this.onTime(0);
      }
      const token = ++this._token;
      this.state.playing = true;
      this.onTransport();
      try {
        await this.audio.play(p, this.state.currentTime);
      } catch (e) {
        console.warn('[VibeCut] audio play:', e);
      }
      if (token !== this._token || !this.state.playing) return;
      this._startTime = this.state.currentTime;
      this._startWall = performance.now();
      try { this.renderer.syncPlayback(this._startTime, { force: true }); } catch (e) { console.warn(e); }
      cancelAnimationFrame(this._raf);
      this._raf = requestAnimationFrame(() => this._tick());
    }

    _tick() {
      if (!this.state.playing) return;
      const p = this.store.project;
      const total = U.projectDuration(p);
      if (total <= 0.01) { this.pause(); return; }
      let t = this._startTime + (performance.now() - this._startWall) / 1000;
      if (t >= total) {
        if (this.state.loop) {
          t = 0;
          this._startTime = 0;
          this._startWall = performance.now();
          this.state.currentTime = 0;
          this.audio.play(p, 0).catch(function () {});
          try { this.renderer.syncPlayback(0, { force: true }); } catch (e) { /* noop */ }
        } else {
          this.state.currentTime = total;
          this.state.playing = false;
          this._token++;
          cancelAnimationFrame(this._raf);
          this.audio.stop();
          this.renderer.pauseAll();
          this.renderer.renderFrame(total, { playing: false });
          this.onTime(total, { follow: false });
          this.onTransport();
          return;
        }
      }
      this.state.currentTime = t;
      try {
        this.renderer.syncPlayback(t);
        this.renderer.renderFrame(t, { playing: true });
      } catch (e) { console.warn('[VibeCut] tick render:', e); }
      this.onTime(t);
      this._raf = requestAnimationFrame(() => this._tick());
    }

    pause() {
      const was = this.state.playing;
      this._token++;
      cancelAnimationFrame(this._raf);
      this.state.playing = false;
      this.audio.stop();
      this.renderer.pauseAll();
      if (was) {
        this.renderer.renderFrame(this.state.currentTime, { playing: false });
        this.onTransport();
        this.onTime(this.state.currentTime);
      }
    }

    toggle() {
      if (this.state.playing) this.pause(); else this.play();
    }

    seek(time, opts) {
      opts = opts || {};
      const p = this.store.project;
      const total = U.projectDuration(p);
      const t = U.clamp(Number(time) || 0, 0, Math.max(0, total));
      this.state.currentTime = t;
      if (this.state.playing) {
        this._startTime = t;
        this._startWall = performance.now();
        const token = ++this._token;
        try {
          this.renderer.pauseAll();
          this.renderer.syncPlayback(t, { force: true });
        } catch (e) { /* noop */ }
        this.audio.play(p, t).catch(function () {}).then(() => {
          if (token === this._token && this.state.playing) {
            this._startTime = this.state.currentTime;
            this._startWall = performance.now();
          }
        });
      } else {
        this.renderer.renderFrame(t, { playing: false });
      }
      this.onTime(t, { follow: !!opts.follow });
    }

    stepFrame(dir) {
      if (this.state.playing) this.pause();
      const fps = Math.max(1, this.store.project.fps || 30);
      this.seek(this.state.currentTime + (dir / fps));
    }

    toStart() {
      this.seek(0, { follow: true });
    }

    toEnd() {
      const total = U.projectDuration(this.store.project);
      if (this.state.playing) this.pause();
      this.seek(total, { follow: true });
    }
  }

  Vibe.PreviewController = PreviewController;
})();
