/* VibeCut — рендерер кадра на Canvas 2D: клипы, переходы, фильтры, текст, субтитры, ключевые кадры */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;
  const M = Vibe.model;
  const SYSTEM_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

  class Renderer {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.getProject = opts.getProject;
      this.getRuntime = opts.getRuntime;
      this.onUpdate = opts.onUpdate || function () {};
      this.videos = new Map();   // clipId -> HTMLVideoElement
      this.images = new Map();   // assetId -> { img, ok, failed }
      this.pool = null;
    }

    _ensurePool() {
      if (!this.pool) {
        this.pool = document.createElement('div');
        this.pool.className = 'video-pool';
        document.body.appendChild(this.pool);
      }
      return this.pool;
    }

    _update() {
      try { this.onUpdate(); } catch (e) { /* noop */ }
    }

    getVideo(clipId, assetId) {
      let v = this.videos.get(clipId);
      if (v) return v;
      const rt = this.getRuntime()[assetId];
      if (!rt || !rt.url) return null;
      v = document.createElement('video');
      v.className = 'pool-video';
      v.src = rt.url;
      v.preload = 'auto';
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.disablePictureInPicture = true;
      v.addEventListener('seeked', () => this._update());
      v.addEventListener('loadeddata', () => this._update());
      v.addEventListener('canplay', () => this._update());
      this._ensurePool().appendChild(v);
      this.videos.set(clipId, v);
      return v;
    }

    getImage(assetId) {
      let entry = this.images.get(assetId);
      if (entry) return entry;
      const rt = this.getRuntime()[assetId];
      if (!rt || !rt.url) return null;
      entry = { img: new Image(), ok: false, failed: false };
      entry.img.onload = () => { entry.ok = true; this._update(); };
      entry.img.onerror = () => { entry.failed = true; this._update(); };
      entry.img.src = rt.url;
      this.images.set(assetId, entry);
      return entry;
    }

    syncPlayback(time, opts) {
      opts = opts || {};
      const p = this.getProject();
      const active = new Set();
      for (const track of p.tracks) {
        if (track.type === 'audio' || track.hidden) continue;
        for (const clip of track.clips) {
          if (clip.type !== 'video') continue;
          if (time < clip.start - 1e-4 || time >= clip.start + clip.duration - 1e-4) continue;
          const rt = this.getRuntime()[clip.assetId];
          if (!rt || !rt.url) continue;
          const v = this.getVideo(clip.id, clip.assetId);
          if (!v) continue;
          active.add(clip.id);
          const speed = Math.max(0.01, Number(clip.speed) || 1);
          const meta = M.getAsset(p, clip.assetId);
          const maxSrc = Math.max(0, (meta && meta.duration ? meta.duration : 1e9) - 0.03);
          const srcTime = U.clamp((Number(clip.in) || 0) + (time - clip.start) * speed, 0, maxSrc);
          const rate = Math.min(16, Math.max(0.0625, speed));
          try {
            if (Math.abs(v.playbackRate - rate) > 0.001) v.playbackRate = rate;
            if (opts.force || Math.abs(v.currentTime - srcTime) > 0.25) {
              if (Math.abs(v.currentTime - srcTime) > 0.02) v.currentTime = srcTime;
            }
            if (v.paused) {
              const pr = v.play();
              if (pr && typeof pr.catch === 'function') pr.catch(function () {});
            }
          } catch (e) { /* видео могло ещё не загрузиться */ }
        }
      }
      for (const pair of this.videos) {
        if (!active.has(pair[0]) && !pair[1].paused) {
          try { pair[1].pause(); } catch (e) { /* noop */ }
        }
      }
    }

    pauseAll() {
      for (const pair of this.videos) {
        try { if (!pair[1].paused) pair[1].pause(); } catch (e) { /* noop */ }
      }
    }

    destroy() {
      this.pauseAll();
      for (const pair of this.videos) {
        const v = pair[1];
        try { v.removeAttribute('src'); v.load(); } catch (e) { /* noop */ }
        v.remove();
      }
      this.videos.clear();
      this.images.clear();
      if (this.pool && !this.pool.children.length) {
        this.pool.remove();
        this.pool = null;
      }
      this.onUpdate = function () {};
    }

    _filterString(f) {
      const parts = [];
      const b = f.brightness == null ? 100 : f.brightness;
      const c = f.contrast == null ? 100 : f.contrast;
      const s = f.saturation == null ? 100 : f.saturation;
      if (Math.abs(b - 100) > 0.01) parts.push('brightness(' + b + '%)');
      if (Math.abs(c - 100) > 0.01) parts.push('contrast(' + c + '%)');
      if (Math.abs(s - 100) > 0.01) parts.push('saturate(' + s + '%)');
      if ((f.blur || 0) > 0.01) parts.push('blur(' + f.blur + 'px)');
      if ((f.grayscale || 0) > 0.01) parts.push('grayscale(' + f.grayscale + '%)');
      if ((f.sepia || 0) > 0.01) parts.push('sepia(' + f.sepia + '%)');
      if (Math.abs(f.hue || 0) > 0.01) parts.push('hue-rotate(' + f.hue + 'deg)');
      return parts.length ? parts.join(' ') : 'none';
    }

    _fadeFactor(local, clip) {
      const dur = Math.max(0.0001, clip.duration || 0);
      let f = 1;
      const fi = Number(clip.fadeIn) || 0;
      const fo = Number(clip.fadeOut) || 0;
      if (fi > 0) f *= U.clamp(local / fi, 0, 1);
      if (fo > 0 && local > dur - fo) f *= U.clamp((dur - local) / fo, 0, 1);
      return f;
    }

    _transitionFx(p, clip, local) {
      const fx = { alpha: 1, tx: 0, ty: 0, scale: 1, wipe: 1 };
      const tr = clip.transition || {};
      if (!tr.type || tr.type === 'none' || !(tr.duration > 0.001) || local >= tr.duration) return fx;
      const prog = U.clamp(local / tr.duration, 0, 1);
      const e = U.easeOutCubic(prog);
      switch (tr.type) {
        case 'fade': fx.alpha *= prog; break;
        case 'slide-left': fx.tx = -(1 - e) * p.width; break;
        case 'slide-right': fx.tx = (1 - e) * p.width; break;
        case 'slide-up': fx.ty = (1 - e) * p.height; break;
        case 'zoom': fx.scale = 1 + 0.25 * (1 - e); fx.alpha *= Math.min(1, prog * 2.5); break;
        case 'wipe': fx.wipe = Math.max(0.0001, prog); break;
        default: break;
      }
      return fx;
    }

    _drawPlaceholder(ctx, p, ev, fx, title, sub) {
      const cx = (ev.x / 100) * p.width + fx.tx;
      const cy = (ev.y / 100) * p.height + fx.ty;
      const w = p.width * 0.56, h = p.height * 0.3;
      ctx.save();
      ctx.globalAlpha = U.clamp(fx.alpha, 0, 1);
      ctx.translate(cx, cy);
      const sc = (ev.scale == null ? 100 : ev.scale) / 100 * (fx.scale || 1);
      ctx.scale(Math.max(0.02, sc), Math.max(0.02, sc));
      ctx.fillStyle = 'rgba(14,16,26,0.82)';
      this._roundRect(ctx, -w / 2, -h / 2, w, h, 18);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      this._roundRect(ctx, -w / 2, -h / 2, w, h, 18);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = '700 ' + Math.round(p.height * 0.045) + 'px ' + SYSTEM_FONT;
      ctx.fillText(title, 0, sub ? -h * 0.08 : 0);
      if (sub) {
        ctx.font = '500 ' + Math.round(p.height * 0.027) + 'px ' + SYSTEM_FONT;
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fillText(sub, 0, h * 0.14);
      }
      ctx.restore();
    }

    /* ==================== Главный кадр ==================== */
    renderFrame(time, opts) {
      opts = opts || {};
      const p = this.getProject();
      const ctx = this.ctx;
      const canvas = this.canvas;
      const cw = canvas.width, ch = canvas.height;
      if (!cw || !ch || !p) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.fillStyle = p.background || '#000000';
      ctx.fillRect(0, 0, cw, ch);

      const total = U.projectDuration(p);
      const t = total > 0 ? U.clamp(time, 0, Math.max(0, total - 0.001)) : 0;
      const runtime = this.getRuntime();

      ctx.save();
      ctx.scale(cw / p.width, ch / p.height);

      for (const track of p.tracks) {
        if (track.type === 'audio' || track.hidden) continue;
        for (const clip of track.clips) {
          if (t < clip.start - 1e-6 || t >= clip.start + clip.duration - 1e-6) continue;
          try {
            this.drawClip(ctx, p, track, clip, t, !!opts.playing, runtime);
          } catch (e) {
            console.warn('[VibeCut] ошибка отрисовки клипа', clip && clip.name, e);
          }
        }
      }
      this.drawSubtitles(ctx, p, t);
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.filter = 'none';
    }

    drawClip(ctx, p, track, clip, t, playing, runtime) {
      const local = t - clip.start;
      const dur = Math.max(0.0001, clip.duration || 0);
      const ev = M.evaluateClip(clip, local);
      const fx = this._transitionFx(p, clip, local);
      fx.alpha *= U.clamp((ev.opacity == null ? 100 : ev.opacity) / 100, 0, 1) * this._fadeFactor(local, clip);
      // общая компенсация scale из ключевых кадров: media учитывает ev.scale сама, placeholder тоже
      if (fx.alpha <= 0.002) return;

      if (clip.type === 'text') {
        this.drawTextClip(ctx, p, clip, local, ev, fx, dur);
        return;
      }

      const meta = M.getAsset(p, clip.assetId);
      const asset = clip.assetId ? runtime[clip.assetId] : null;
      if (!meta || !asset || asset.missing || !asset.url) {
        this._drawPlaceholder(ctx, p, ev, fx, 'Медиа не найдено', 'Импортируйте файл заново');
        return;
      }

      if (clip.type === 'image' || meta.type === 'image') {
        const entry = this.getImage(meta.id);
        if (!entry || entry.failed) {
          this._drawPlaceholder(ctx, p, ev, fx, 'Ошибка изображения', meta.name);
          return;
        }
        if (!entry.ok || !entry.img.naturalWidth) {
          this._drawPlaceholder(ctx, p, ev, fx, 'Загрузка…', '');
          return;
        }
        this._drawMedia(ctx, p, clip, ev, fx, entry.img, entry.img.naturalWidth, entry.img.naturalHeight);
        return;
      }

      if (clip.type === 'video' || meta.type === 'video') {
        const video = this.getVideo(clip.id, meta.id);
        if (!video) {
          this._drawPlaceholder(ctx, p, ev, fx, 'Медиа не найдено', 'Импортируйте файл заново');
          return;
        }
        const speed = Math.max(0.01, Number(clip.speed) || 1);
        const srcTime = U.clamp((Number(clip.in) || 0) + local * speed, 0, Math.max(0, (meta.duration || 0) - 0.02));
        if (!playing) {
          if (video.readyState >= 1 && !video.seeking && Math.abs(video.currentTime - srcTime) > 0.025) {
            try { video.currentTime = srcTime; } catch (e) { /* noop */ }
          }
          if (video.readyState < 2) {
            this._drawPlaceholder(ctx, p, ev, fx, video.error ? 'Ошибка видео' : 'Загрузка кадра…', meta.name);
            return;
          }
        } else if (video.readyState < 2) {
          return;
        }
        this._drawMedia(ctx, p, clip, ev, fx, video, video.videoWidth || meta.width || 1280, video.videoHeight || meta.height || 720);
        return;
      }
      // Аудио-клип на видеодорожке (не должен возникать) — ничего не рисуем.
    }

    _drawMedia(ctx, p, clip, ev, fx, source, srcW, srcH) {
      const crop = clip.crop || {};
      const cl = U.clamp(Number(crop.left) || 0, 0, 45) / 100;
      const cr = U.clamp(Number(crop.right) || 0, 0, 45) / 100;
      const ct = U.clamp(Number(crop.top) || 0, 0, 45) / 100;
      const cb = U.clamp(Number(crop.bottom) || 0, 0, 45) / 100;
      const sx = srcW * cl, sy = srcH * ct;
      const sw = Math.max(1, srcW * (1 - cl - cr));
      const sh = Math.max(1, srcH * (1 - ct - cb));

      let dw, dh;
      const fit = clip.fit || 'cover';
      if (fit === 'stretch') {
        dw = p.width; dh = p.height;
      } else {
        const s = fit === 'contain' ? Math.min(p.width / sw, p.height / sh) : Math.max(p.width / sw, p.height / sh);
        dw = sw * s; dh = sh * s;
      }
      const sc = Math.max(0.01, (ev.scale == null ? 100 : ev.scale) / 100);
      dw *= sc; dh *= sc;
      const cx = (ev.x / 100) * p.width + fx.tx;
      const cy = (ev.y / 100) * p.height + fx.ty;

      ctx.save();
      ctx.globalAlpha = U.clamp(fx.alpha, 0, 1);
      ctx.translate(cx, cy);
      ctx.rotate((Number(clip.rotation) || 0) * Math.PI / 180);
      ctx.scale((clip.flipH ? -1 : 1) * (fx.scale || 1), (clip.flipV ? -1 : 1) * (fx.scale || 1));

      if (fx.wipe < 1) {
        ctx.beginPath();
        ctx.rect(-dw / 2 - 2, -dh / 2 - 2, (dw + 4) * Math.max(0.0001, fx.wipe), dh + 4);
        ctx.clip();
      }
      const filters = clip.filters || {};
      const fs = this._filterString(filters);
      if (fs !== 'none') ctx.filter = fs;
      try {
        ctx.drawImage(source, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
      } catch (e) { /* кадр мог ещё не декодироваться */ }
      ctx.filter = 'none';

      const vig = U.clamp(Number(filters.vignette) || 0, 0, 100) / 100;
      if (vig > 0.001) {
        const g = ctx.createRadialGradient(0, 0, Math.min(dw, dh) * 0.25, 0, 0, Math.max(dw, dh) * 0.72);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.62, 'rgba(0,0,0,' + (vig * 0.35).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(0,0,0,' + vig.toFixed(3) + ')');
        ctx.fillStyle = g;
        ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
      }
      ctx.restore();
    }

    _roundRect(ctx, x, y, w, h, r) {
      const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    _wrapText(ctx, text, font, maxWidth) {
      ctx.font = font;
      const out = [];
      const paragraphs = String(text).replace(/\r/g, '').split('\n');
      for (const para of paragraphs) {
        if (para === '') { out.push(''); continue; }
        const words = para.split(/ +/).filter(function (w) { return w.length > 0; });
        if (!words.length) { out.push(''); continue; }
        let line = '';
        for (const word of words) {
          const test = line ? line + ' ' + word : word;
          if (ctx.measureText(test).width <= maxWidth) { line = test; continue; }
          if (line) { out.push(line); line = ''; }
          if (ctx.measureText(word).width <= maxWidth) { line = word; continue; }
          let chunk = '';
          for (const ch of word) {
            if (chunk && ctx.measureText(chunk + ch).width > maxWidth) { out.push(chunk); chunk = ch; }
            else chunk += ch;
          }
          line = chunk;
        }
        if (line) out.push(line);
      }
      return out;
    }

    drawTextClip(ctx, p, clip, local, ev, fx, dur) {
      const base = M.DEFAULT_TEXT_STYLE;
      const st = Object.assign({}, base, clip.text || {});
      let alpha = fx.alpha;
      let animTx = 0, animTy = 0, animScale = 1;
      const ad = Math.max(0.05, Number(st.animDuration) || 0.5);
      const prog = U.clamp(local / ad, 0, 1);
      const e = U.easeOutCubic(prog);
      let content = String(st.content == null ? '' : st.content);
      switch (st.anim) {
        case 'fade': alpha *= prog; break;
        case 'slide-up': animTy = (1 - e) * p.height * 0.08; alpha *= Math.min(1, prog * 1.5); break;
        case 'slide-left': animTx = -(1 - e) * p.width * 0.12; alpha *= Math.min(1, prog * 1.5); break;
        case 'pop': animScale = 0.6 + 0.4 * U.easeOutBack(prog); alpha *= Math.min(1, prog * 2); break;
        case 'typewriter': content = content.slice(0, Math.floor(content.length * prog)); break;
        default: break;
      }
      if (!content) return;
      const scale = Math.max(0.02, ((ev.scale == null ? 100 : ev.scale) / 100) * animScale * (fx.scale || 1));
      const fontPx = Math.max(8, Number(st.fontSize) || 72);
      const weight = st.fontWeight || 800;
      const family = st.fontFamily || base.fontFamily;
      const font = weight + ' ' + fontPx + 'px ' + family;
      const maxW = Math.max(40, (p.width * 0.86) / scale);
      const lines = this._wrapText(ctx, content, font, maxW);
      if (!lines.length) return;

      ctx.save();
      ctx.globalAlpha = U.clamp(alpha, 0, 1);
      if (fx.wipe < 1) {
        ctx.beginPath();
        ctx.rect(0, 0, p.width * Math.max(0.0001, fx.wipe), p.height);
        ctx.clip();
      }
      const cx = (ev.x / 100) * p.width + fx.tx + animTx;
      const cy = (ev.y / 100) * p.height + fx.ty + animTy;
      ctx.translate(cx, cy);
      ctx.rotate((Number(clip.rotation) || 0) * Math.PI / 180);
      ctx.scale(scale, scale);
      ctx.font = font;
      ctx.textBaseline = 'middle';

      let maxLineW = 0;
      for (const ln of lines) {
        const w = ctx.measureText(ln || ' ').width;
        if (w > maxLineW) maxLineW = w;
      }
      const lineH = fontPx * 1.22;
      const totalH = lines.length * lineH;
      const align = st.align === 'left' ? 'left' : st.align === 'right' ? 'right' : 'center';
      ctx.textAlign = align;
      const tx = align === 'left' ? -maxLineW / 2 : align === 'right' ? maxLineW / 2 : 0;

      const bgOp = U.clamp(Number(st.bgOpacity) || 0, 0, 100) / 100;
      if (bgOp > 0.001) {
        const pad = fontPx * 0.32;
        const bw = maxLineW + pad * 2, bh = totalH + pad * 1.1;
        ctx.fillStyle = U.rgba(st.bgColor || '#000000', bgOp);
        this._roundRect(ctx, -bw / 2, -bh / 2, bw, bh, Math.min(fontPx * 0.22, bh / 2));
        ctx.fill();
      }
      const sw = Math.max(0, Number(st.strokeWidth) || 0);
      if (sw > 0) {
        ctx.lineWidth = sw;
        ctx.strokeStyle = st.stroke || '#000000';
        ctx.lineJoin = 'round';
      }
      ctx.fillStyle = st.color || '#ffffff';
      for (let i = 0; i < lines.length; i++) {
        const y = -totalH / 2 + lineH * (i + 0.5);
        if (sw > 0) { try { ctx.strokeText(lines[i], tx, y); } catch (err) { /* noop */ } }
        ctx.fillText(lines[i], tx, y);
      }
      ctx.restore();
    }

    drawSubtitles(ctx, p, t) {
      const cues = (p.subtitles || []).filter(function (c) { return t >= c.start - 1e-4 && t < c.end - 1e-4 && c.text; });
      if (!cues.length) return;
      const style = Object.assign({}, M.DEFAULT_SUBTITLE_STYLE, p.subtitleStyle || {});
      const fontPx = Math.max(12, Number(style.fontSize) || 48);
      const font = '600 ' + fontPx + 'px ' + SYSTEM_FONT;
      ctx.save();
      ctx.font = font;
      const maxW = p.width * 0.86;
      let lines = [];
      for (const cue of cues) lines = lines.concat(this._wrapText(ctx, cue.text, font, maxW));
      lines = lines.filter(function (l) { return l && l.trim().length; });
      if (!lines.length) { ctx.restore(); return; }
      ctx.font = font;
      let maxLineW = 0;
      for (const ln of lines) maxLineW = Math.max(maxLineW, ctx.measureText(ln).width);
      const lineH = fontPx * 1.28;
      const pad = fontPx * 0.34;
      const totalH = lines.length * lineH;
      const bh = totalH + pad * 1.05;
      const bw = maxLineW + pad * 2.2;
      const bottomPerc = U.clamp(Number(style.bottom) || 7, 0, 50);
      const bottomEdge = p.height * (1 - bottomPerc / 100);
      const top = bottomEdge - bh;
      const bgOp = U.clamp(Number(style.bgOpacity) || 0, 0, 100) / 100;
      if (bgOp > 0.001) {
        ctx.fillStyle = U.rgba('#000000', bgOp);
        this._roundRect(ctx, (p.width - bw) / 2, top, bw, bh, Math.min(fontPx * 0.22, bh / 2));
        ctx.fill();
      }
      ctx.fillStyle = style.color || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], p.width / 2, top + pad * 0.52 + lineH * (i + 0.5));
      }
      ctx.restore();
    }
  }

  Vibe.Renderer = Renderer;
})();
