/* VibeCut — таймлайн: дорожки, клипы, линейка, скраббинг, drag&drop, обрезка, снапы, маркеры, волны */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;
  const M = Vibe.model;
  const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600];

  class Timeline {
    constructor(opts) {
      this.store = opts.store;
      this.state = opts.state;
      this.els = opts.els;
      this.callbacks = opts.callbacks || {};
      this._pending = false;
      this._pendingAfterDrag = false;
      this._dragging = false;
      this._bind();
      this.store.on('project', () => this.scheduleRender());
      this.store.on('selection', () => this.scheduleRender());
      Vibe.bus.on('asset:decoded', () => this.refreshWaveforms());
      Vibe.bus.on('asset:updated', () => this.scheduleRender());
      window.addEventListener('resize', U.debounce(() => { this.scheduleRender(); if (this.callbacks.onResize) this.callbacks.onResize(); }, 120));
    }

    _bind() {
      this.els.content.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      this.els.content.addEventListener('contextmenu', (e) => this._onContextMenu(e));
      this.els.content.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.setZoom(this.state.pxPerSec * (e.deltaY < 0 ? 1.12 : 0.89));
      }, { passive: false });
      this.els.headers.addEventListener('click', (e) => this._onHeaderClick(e));
    }

    scheduleRender() {
      if (this._dragging) { this._pendingAfterDrag = true; return; }
      if (this._pending) return;
      this._pending = true;
      requestAnimationFrame(() => {
        this._pending = false;
        if (this._dragging) { this._pendingAfterDrag = true; return; }
        this.render();
      });
    }

    _toast(msg, type) { if (this.callbacks.onToast) this.callbacks.onToast(msg, type); }

    /* ==================== Отрисовка ==================== */
    render() {
      const p = this.store.project;
      const px = this.state.pxPerSec;
      const scroller = this.els.scroll;
      const viewW = scroller.clientWidth || 900;
      const duration = U.projectDuration(p);
      const totalSecs = Math.max(duration + 10, 20);
      const width = Math.max(viewW - 2, totalSecs * px);
      this.els.content.style.width = width + 'px';

      // Шаг линейки
      let step = STEPS[STEPS.length - 1];
      for (const s of STEPS) { if (s * px >= 74) { step = s; break; } }
      const gridPx = step * px;
      const endTime = width / px;

      // Линейка
      const tickHtml = [];
      const totalTicks = Math.floor(endTime / step) + 1;
      const addMinor = totalTicks <= 260;
      for (let i = 0; i < totalTicks; i++) {
        const t = i * step;
        const x = t * px;
        tickHtml.push('<div class="tl-tick" style="left:' + x.toFixed(2) + 'px"><span>' + U.fmtRuler(t, step) + '</span></div>');
        if (addMinor && i < totalTicks - 1) {
          for (let m = 1; m < 5; m++) {
            tickHtml.push('<div class="tl-tick minor" style="left:' + (x + gridPx * m / 5).toFixed(2) + 'px"></div>');
          }
        }
      }
      const markersHtml = (p.markers || []).map((m) =>
        '<div class="tl-marker" data-marker-id="' + m.id + '" style="left:' + (m.time * px).toFixed(2) + 'px;--marker-color:' + (m.color || '#ffb454') + '" title="' + U.escapeHtml(m.label + ' · ' + U.fmtTime(m.time) + ' (ПКМ — удалить)') + '">' +
        '<span class="tl-marker-flag"></span><span class="tl-marker-label">' + U.escapeHtml(m.label) + '</span></div>'
      ).join('');
      this.els.ruler.style.height = U.RULER_H + 'px';
      this.els.ruler.innerHTML = tickHtml.join('') + markersHtml;

      // Дорожки
      const headersHtml = [];
      const lanesHtml = [];
      for (const track of p.tracks) {
        const h = track.height || 50;
        const isAudio = track.type === 'audio';
        const toggleIcon = isAudio ? (track.muted ? 'volume-x' : 'volume-2') : (track.hidden ? 'eye-off' : 'eye');
        const toggleActive = isAudio ? track.muted : track.hidden;
        const toggleTitle = isAudio ? (track.muted ? 'Включить звук дорожки' : 'Заглушить дорожку') : (track.hidden ? 'Показать дорожку' : 'Скрыть дорожку');
        headersHtml.push(
          '<div class="tl-track-head' + (track.locked ? ' locked' : '') + '" data-track-id="' + track.id + '" style="height:' + h + 'px">' +
            '<span class="tl-track-ico">' + Vibe.icon(track.type === 'audio' ? 'music' : track.type === 'text' ? 'type' : track.id === 'v2' ? 'layers' : 'film', 15) + '</span>' +
            '<span class="tl-track-name" title="' + U.escapeHtml(track.name) + '">' + U.escapeHtml(track.name) + '</span>' +
            '<span class="tl-track-btns">' +
              '<button type="button" class="tl-track-btn' + (toggleActive ? ' active' : '') + '" data-track-action="' + (isAudio ? 'mute' : 'hide') + '" title="' + toggleTitle + '">' + Vibe.icon(toggleIcon, 14) + '</button>' +
              '<button type="button" class="tl-track-btn' + (track.locked ? ' active' : '') + '" data-track-action="lock" title="' + (track.locked ? 'Разблокировать дорожку' : 'Заблокировать дорожку') + '">' + Vibe.icon(track.locked ? 'lock' : 'unlock', 14) + '</button>' +
            '</span>' +
          '</div>'
        );
        let clipsHtml = '';
        for (const clip of track.clips) clipsHtml += this._clipHTML(p, track, clip, px);
        lanesHtml.push(
          '<div class="tl-lane lane-' + track.type + (track.locked ? ' locked' : '') + (track.hidden ? ' hidden-track' : '') + '" data-track-id="' + track.id + '" data-track-type="' + track.type + '" ' +
          'style="height:' + (h - 4) + 'px;margin-bottom:4px;background-size:' + gridPx.toFixed(2) + 'px 100%">' + clipsHtml + '</div>'
        );
      }
      this.els.headers.innerHTML = headersHtml.join('');
      this.els.lanes.innerHTML = lanesHtml.join('');
      this.updatePlayhead(this.state.currentTime, { follow: false });
      this._drawWaveforms();
      if (this.callbacks.onRendered) this.callbacks.onRendered(this);
    }

    _clipHTML(p, track, clip, px) {
      const left = clip.start * px;
      const width = Math.max(5, clip.duration * px);
      const selected = this.store.isSelected(clip.id);
      const isText = clip.type === 'text';
      const asset = clip.assetId ? M.getAsset(p, clip.assetId) : null;
      const rt = clip.assetId ? Vibe.media.runtime[clip.assetId] : null;
      const missing = !isText && (!asset || !rt || !rt.url);
      const isAudioLane = track.type === 'audio';
      const classes = ['tl-clip', 'type-' + clip.type];
      if (selected) classes.push('selected');
      if (missing) classes.push('missing');
      if (isAudioLane) classes.push('audio-lane');
      if (!isText && asset && asset.type === 'audio') classes.push('audio-source');

      let title = clip.name || 'Клип';
      if (isText) title = (String(clip.text && clip.text.content || 'Текст').split('\n')[0] || 'Текст');
      title = title.length > 42 ? title.slice(0, 40) + '…' : title;

      const badges = [];
      if ((Number(clip.speed) || 1) !== 1) badges.push('×' + (Math.round(clip.speed * 100) / 100));
      if (clip.transition && clip.transition.type && clip.transition.type !== 'none') badges.push('⇢');
      if (!isText && clip.filters && M.matchFilterPreset(clip.filters) !== 'none') badges.push('FX');
      if (clip.keyframes && clip.keyframes.length) badges.push('◆' + clip.keyframes.length);
      if ((clip.fadeIn || 0) > 0.01 || (clip.fadeOut || 0) > 0.01) badges.push('◐');
      if (clip.muted) badges.push('M');
      if (missing) badges.push('нет файла');
      const badgeHtml = badges.slice(0, 4).map(function (b) { return '<span class="clip-badge">' + U.escapeHtml(b) + '</span>'; }).join('');

      let thumbHtml = '';
      if (!isText && rt && rt.thumb && !isAudioLane) {
        thumbHtml = '<div class="clip-thumb" style="background-image:url(\'' + rt.thumb + '\')"></div>';
      }
      let waveHtml = '';
      if (isAudioLane && clip.assetId) {
        waveHtml = '<canvas class="clip-wave" data-asset="' + clip.assetId + '" data-in="' + (Number(clip.in) || 0) + '" data-speed="' + (Math.max(0.01, Number(clip.speed) || 1)) + '" data-dur="' + clip.duration + '" data-asset-dur="' + (asset ? asset.duration : 1) + '"></canvas>';
      }
      const iconName = isText ? 'type' : (asset ? U.typeIcon(asset.type) : 'film');
      const tip = title + ' · ' + U.fmtTime(clip.duration) + (isText ? '' : ' · старт ' + U.fmtTime(clip.start));
      return '<div class="' + classes.join(' ') + '" data-clip-id="' + clip.id + '" style="left:' + left.toFixed(2) + 'px;width:' + width.toFixed(2) + 'px" title="' + U.escapeHtml(tip) + '">' +
        thumbHtml + waveHtml +
        '<div class="clip-content">' +
          '<div class="clip-title">' + Vibe.icon(iconName, 12) + '<span>' + U.escapeHtml(title) + '</span></div>' +
          '<div class="clip-meta"><span class="clip-dur">' + U.fmtShort(clip.duration) + '</span>' + badgeHtml + '</div>' +
        '</div>' +
        '<div class="clip-trim left" data-trim="left" title="Обрезать начало"></div>' +
        '<div class="clip-trim right" data-trim="right" title="Обрезать конец"></div>' +
      '</div>';
    }

    _drawWaveforms() {
      const waves = this.els.content.querySelectorAll('canvas.clip-wave');
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      waves.forEach(function (cv) {
        const rt = Vibe.media.runtime[cv.dataset.asset];
        if (!rt || !rt.peaks) return;
        const rect = cv.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return;
        const W = Math.max(2, Math.round(rect.width * dpr));
        const H = Math.max(2, Math.round(rect.height * dpr));
        cv.width = W; cv.height = H;
        const c = cv.getContext('2d');
        c.clearRect(0, 0, W, H);
        const peaks = rt.peaks;
        const metaDur = Math.max(0.001, parseFloat(cv.dataset.assetDur) || 1);
        const inT = parseFloat(cv.dataset.in) || 0;
        const durT = parseFloat(cv.dataset.dur) || 0;
        const sp = parseFloat(cv.dataset.speed) || 1;
        const f0 = U.clamp(inT / metaDur, 0, 1);
        const f1 = U.clamp((inT + durT * sp) / metaDur, 0, 1);
        const span = Math.max(0.0005, f1 - f0);
        c.fillStyle = 'rgba(255,255,255,0.46)';
        const step = Math.max(2, Math.round(2 * dpr));
        for (let x = 0; x < W; x += step) {
          const a = Math.floor((x / W) * peaks.length * span + f0 * peaks.length);
          const b = Math.max(a + 1, Math.floor(((x + step) / W) * peaks.length * span + f0 * peaks.length));
          let mx = 0;
          for (let j = a; j < Math.min(b, peaks.length); j++) if (peaks[j] > mx) mx = peaks[j];
          const bh = Math.max(1, mx * H * 0.8);
          c.fillRect(x, (H - bh) / 2, Math.max(1, step - 1), bh);
        }
      });
    }

    refreshWaveforms() { this._drawWaveforms(); }

    /* ==================== Playhead / zoom ==================== */
    updatePlayhead(time, opts) {
      opts = opts || {};
      const px = this.state.pxPerSec;
      const x = Math.max(0, (Number(time) || 0) * px);
      this.els.playhead.style.left = x.toFixed(2) + 'px';
      if (opts.follow) {
        const sc = this.els.scroll;
        const left = sc.scrollLeft, right = left + sc.clientWidth;
        if (x > right - 90) sc.scrollLeft = Math.max(0, x - sc.clientWidth * 0.25);
        else if (x < left + 10) sc.scrollLeft = Math.max(0, x - 40);
      }
    }

    setZoom(px) {
      px = U.clamp(Number(px) || 70, 8, 240);
      const old = this.state.pxPerSec;
      if (Math.abs(px - old) < 0.001) return;
      const sc = this.els.scroll;
      const centerTime = (sc.scrollLeft + sc.clientWidth / 2) / old;
      this.state.pxPerSec = px;
      this.render();
      sc.scrollLeft = Math.max(0, centerTime * px - sc.clientWidth / 2);
      if (this.callbacks.onZoom) this.callbacks.onZoom(px);
    }

    zoomToFit() {
      const sc = this.els.scroll;
      const p = this.store.project;
      const dur = Math.max(U.projectDuration(p) + 2, 6);
      const px = U.clamp((sc.clientWidth - 40) / dur, 8, 240);
      this.state.pxPerSec = px;
      this.render();
      sc.scrollLeft = 0;
      if (this.callbacks.onZoom) this.callbacks.onZoom(px);
    }

    /* ==================== События указателя ==================== */
    _onPointerDown(e) {
      if (e.button !== 0 && e.button !== 1) return;
      const clipEl = e.target.closest('.tl-clip');
      if (clipEl) { this._startClipDrag(e, clipEl); return; }
      const markerEl = e.target.closest('.tl-marker');
      if (markerEl) {
        const m = this.store.project.markers.find((x) => x.id === markerEl.dataset.markerId);
        if (m && this.callbacks.onSeek) this.callbacks.onSeek(m.time);
        return;
      }
      if (e.target.closest('.tl-ruler') || e.target.closest('.tl-lane')) {
        if (e.target.closest('.tl-lane')) this.store.clearSelection();
        this._startScrub(e);
      }
    }

    _onContextMenu(e) {
      const markerEl = e.target.closest('.tl-marker');
      if (!markerEl) return;
      e.preventDefault();
      const id = markerEl.dataset.markerId;
      const m = this.store.project.markers.find((x) => x.id === id);
      if (!m) return;
      if (window.confirm('Удалить метку «' + m.label + '»?')) Vibe.actions.removeMarker(this.store, id);
    }

    _onHeaderClick(e) {
      const btn = e.target.closest('[data-track-action]');
      if (!btn) return;
      const head = btn.closest('.tl-track-head');
      if (!head) return;
      const trackId = head.dataset.trackId;
      const action = btn.dataset.trackAction;
      const labels = { hide: 'Видимость дорожки', mute: 'Звук дорожки', lock: 'Блокировка дорожки' };
      this.store.commit(labels[action] || 'Дорожка', function (proj) {
        const t = proj.tracks.find(function (x) { return x.id === trackId; });
        if (!t) return;
        if (action === 'hide') t.hidden = !t.hidden;
        else if (action === 'mute') t.muted = !t.muted;
        else if (action === 'lock') t.locked = !t.locked;
      }, { source: 'timeline' });
    }

    _startScrub(e) {
      e.preventDefault();
      const rect = this.els.content.getBoundingClientRect();
      const px = this.state.pxPerSec;
      const self = this;
      const apply = function (ev) {
        const x = ev.clientX - rect.left;
        if (self.callbacks.onSeek) self.callbacks.onSeek(Math.max(0, x / px));
      };
      apply(e);
      const up = function () {
        window.removeEventListener('pointermove', apply);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', apply);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    }

    _snapTargets(excludeClipId) {
      const p = this.store.project;
      const targets = [0];
      if (this.state.currentTime > 0) targets.push(this.state.currentTime);
      for (const track of p.tracks) {
        for (const c of track.clips) {
          if (c.id === excludeClipId) continue;
          targets.push(c.start, c.start + c.duration);
        }
      }
      for (const m of p.markers || []) targets.push(m.time);
      return targets;
    }

    _snapMoveStart(raw, dur, excludeClipId, px) {
      const targets = this._snapTargets(excludeClipId);
      const thr = 8 / px;
      let best = null;
      const s1 = U.snap(raw, targets, thr);
      if (s1 != null && s1 >= 0) best = { start: Math.max(0, s1), snap: s1, dist: Math.abs(s1 - raw) };
      const s2 = U.snap(raw + dur, targets, thr);
      if (s2 != null) {
        const st = Math.max(0, s2 - dur);
        const dist = Math.abs(s2 - (raw + dur));
        if (!best || dist < best.dist) best = { start: st, snap: s2, dist: dist };
      }
      return best || { start: Math.max(0, raw), snap: null };
    }

    _showSnap(time) {
      const el = this.els.snapline;
      if (!el) return;
      if (time == null) { el.classList.remove('show'); return; }
      el.style.left = Math.max(0, time * this.state.pxPerSec).toFixed(2) + 'px';
      el.classList.add('show');
    }

    _startClipDrag(e, clipEl) {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const clipId = clipEl.dataset.clipId;
      const f = this.store.findClip(clipId);
      if (!f) return;
      const clip = f.clip, track = f.track;
      const p = this.store.project;
      const px = this.state.pxPerSec;
      const state = this.state;
      const self = this;
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;

      if (additive) { this.store.select([clipId], true); return; }
      if (track.locked) {
        this.store.select([clipId], false);
        this._toast('Дорожка «' + track.name + '» заблокирована', 'warn');
        return;
      }

      this._dragging = true;
      this._pendingAfterDrag = false;
      this.store.select([clipId], false);
      clipEl.classList.add('selected');

      const trimEl = e.target.closest('.clip-trim');
      const mode = trimEl ? ('trim-' + trimEl.dataset.trim) : 'move';
      const startX = e.clientX, startY = e.clientY;
      const orig = {
        start: clip.start, duration: clip.duration, in: Number(clip.in) || 0,
        speed: Math.max(0.01, Number(clip.speed) || 1), trackId: track.id
      };
      const asset = clip.assetId ? M.getAsset(p, clip.assetId) : null;
      const hasSourceBound = !!(asset && asset.type !== 'image' && clip.type !== 'text' && !(asset.type === 'audio' && track.type === 'video'));
      const lanes = Array.from(this.els.lanes.querySelectorAll('.tl-lane')).map(function (el) {
        return { id: el.dataset.trackId, type: el.dataset.trackType, rect: el.getBoundingClientRect() };
      });
      const sourceLane = lanes.find(function (l) { return l.id === track.id; });
      const sourceTop = sourceLane ? sourceLane.rect.top : 0;
      let moved = false;
      let result = null;

      function handleMove(ev) {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        if (!moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) moved = true;
        if (!moved) return;
        const dt = dx / px;

        if (mode === 'move') {
          let targetId = orig.trackId;
          let best = null, bestDist = Infinity;
          for (const l of lanes) {
            const inside = ev.clientY >= l.rect.top && ev.clientY <= l.rect.bottom;
            const dist = inside ? 0 : Math.abs(ev.clientY - (l.rect.top + l.rect.bottom) / 2);
            if (dist < bestDist) { bestDist = dist; best = l; }
          }
          if (best && best.id !== orig.trackId) {
            const tt = p.tracks.find(function (t) { return t.id === best.id; });
            if (tt && !tt.locked && M.canPlaceOnTrack(asset, clip.type, tt)) targetId = tt.id;
          }
          const raw = Math.max(0, orig.start + dt);
          let snapped = { start: raw, snap: null };
          if (state.snap) snapped = self._snapMoveStart(raw, orig.duration, clip.id, px);
          result = { mode: 'move', start: snapped.start, trackId: targetId };
          self._showSnap(snapped.snap);
          clipEl.style.left = (snapped.start * px).toFixed(2) + 'px';
          clipEl.style.transform = 'translateY(' + (best ? (best.rect.top - sourceTop) : 0) + 'px)';
          clipEl.classList.add('dragging');
        } else if (mode === 'trim-left') {
          const minD = Math.max(-orig.start, -(orig.in / orig.speed));
          const maxD = orig.duration - 0.1;
          let d = U.clamp(dt, minD, maxD);
          let newStart = orig.start + d;
          let snapT = null;
          if (state.snap) {
            const s = U.snap(newStart, self._snapTargets(clip.id), 8 / px);
            if (s != null) {
              const nd = U.clamp(s - orig.start, minD, maxD);
              newStart = orig.start + nd; d = nd; snapT = s;
            }
          }
          const newDur = orig.duration - d;
          result = { mode: 'trim-left', start: newStart, duration: newDur, in: Math.max(0, orig.in + d * orig.speed) };
          self._showSnap(snapT);
          clipEl.style.left = (newStart * px).toFixed(2) + 'px';
          clipEl.style.width = Math.max(4, newDur * px).toFixed(2) + 'px';
          clipEl.classList.add('dragging');
        } else {
          const maxDur = hasSourceBound ? Math.max(orig.duration, (asset.duration - orig.in) / orig.speed) : Infinity;
          let newDur = U.clamp(orig.duration + dt, 0.1, maxDur);
          let snapT = null;
          if (state.snap) {
            const s = U.snap(orig.start + newDur, self._snapTargets(clip.id), 8 / px);
            if (s != null) {
              const nd = U.clamp(s - orig.start, 0.1, maxDur);
              newDur = nd; snapT = s;
            }
          }
          result = { mode: 'trim-right', duration: newDur };
          self._showSnap(snapT);
          clipEl.style.width = Math.max(4, newDur * px).toFixed(2) + 'px';
          clipEl.classList.add('dragging');
        }
      }

      function finishVisual() {
        self._dragging = false;
        self._pendingAfterDrag = false;
        self._showSnap(null);
        clipEl.classList.remove('dragging');
        clipEl.style.transform = '';
      }

      function handleUp() {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
        finishVisual();
        if (!moved || !result) { self.render(); return; }

        if (result.mode === 'move') {
          const targetTrack = p.tracks.find(function (t) { return t.id === result.trackId; });
          if (!targetTrack || targetTrack.locked) { self.render(); return; }
          if (Math.abs(result.start - orig.start) < 0.0005 && result.trackId === orig.trackId) { self.render(); return; }
          if (Vibe.actions.isOverlapping(targetTrack.clips, result.start, orig.duration, clipId)) {
            self._toast('Здесь уже есть клип — место занято', 'warn');
            self.render();
            return;
          }
          self.store.commit('Переместить клип', function (proj) {
            const g = self.store.findClipIn(proj, clipId);
            if (!g) return;
            const target = proj.tracks.find(function (t) { return t.id === result.trackId; });
            if (!target || target.locked) return;
            g.track.clips = g.track.clips.filter(function (c) { return c.id !== clipId; });
            g.clip.start = result.start;
            g.clip.trackId = target.id;
            target.clips.push(g.clip);
            target.clips.sort(function (a, b) { return a.start - b.start; });
          }, { source: 'timeline' });
        } else if (result.mode === 'trim-left') {
          const newStart = Math.max(0, Math.min(result.start, orig.start + orig.duration - 0.1));
          if (Math.abs(newStart - orig.start) < 0.0005 && Math.abs(result.duration - orig.duration) < 0.0005) { self.render(); return; }
          self.store.commit('Обрезка начала клипа', function (proj) {
            const g = self.store.findClipIn(proj, clipId);
            if (!g || g.track.locked) return;
            const c = g.clip;
            const d = newStart - orig.start;
            c.start = newStart;
            c.duration = orig.duration - d;
            c.in = Math.max(0, orig.in + d * orig.speed);
            c.fadeIn = Math.min(c.fadeIn || 0, c.duration);
            c.fadeOut = Math.min(c.fadeOut || 0, c.duration);
          }, { source: 'timeline' });
        } else {
          if (Math.abs(result.duration - orig.duration) < 0.0005) { self.render(); return; }
          self.store.commit('Обрезка конца клипа', function (proj) {
            const g = self.store.findClipIn(proj, clipId);
            if (!g || g.track.locked) return;
            const c = g.clip;
            c.duration = Math.max(0.1, result.duration);
            c.fadeIn = Math.min(c.fadeIn || 0, c.duration);
            c.fadeOut = Math.min(c.fadeOut || 0, c.duration);
          }, { source: 'timeline' });
        }
      }

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleUp);
    }
  }

  Vibe.Timeline = Timeline;
})();
