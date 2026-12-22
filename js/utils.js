/* VibeCut — общие утилиты, форматирование времени, тосты и модальные окна */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const RULER_H = 28;

  function uid(prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function clone(obj) {
    if (obj === undefined) return undefined;
    if (typeof structuredClone === 'function') {
      try { return structuredClone(obj); } catch (e) { /* fallback ниже */ }
    }
    return JSON.parse(JSON.stringify(obj));
  }

  function clamp(v, min, max) {
    if (typeof v !== 'number' || Number.isNaN(v)) return min;
    return Math.min(max, Math.max(min, v));
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  function easeOutBack(t) {
    const c1 = 1.70158, c3 = c1 + 1, x = clamp(t, 0, 1);
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /** mm:ss.cc (или hh:mm:ss.cc для длинных видео) */
  function fmtTime(sec) {
    sec = Math.max(0, Number(sec) || 0);
    const totalCs = Math.floor(sec * 100 + 1e-6);
    const cs = totalCs % 100;
    const totalS = Math.floor(totalCs / 100);
    const s = totalS % 60;
    const totalM = Math.floor(totalS / 60);
    const m = totalM % 60;
    const h = Math.floor(totalM / 60);
    if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s) + '.' + pad2(cs);
    return pad2(m) + ':' + pad2(s) + '.' + pad2(cs);
  }

  function fmtShort(sec) {
    sec = Math.max(0, Number(sec) || 0);
    if (sec >= 60) {
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return m + ':' + pad2(s);
    }
    return (sec < 10 ? sec.toFixed(1) : Math.round(sec)) + ' с';
  }

  function fmtRuler(sec, step) {
    sec = Math.max(0, sec);
    step = step || 1;
    const dec = step < 0.1 ? 2 : step < 1 ? 1 : 0;
    if (step >= 1) {
      const total = Math.round(sec);
      const s = total % 60, m = Math.floor(total / 60) % 60, h = Math.floor(total / 3600);
      if (h > 0) return h + ':' + pad2(m) + ':' + pad2(s);
      return m + ':' + pad2(s);
    }
    const totalM = Math.floor(sec / 60);
    const rem = sec - totalM * 60;
    return totalM + ':' + (rem < 10 ? '0' : '') + rem.toFixed(dec);
  }

  function srtTime(sec) {
    sec = Math.max(0, Number(sec) || 0);
    const totalMs = Math.round(sec * 1000);
    const ms = totalMs % 1000;
    const totalS = Math.floor(totalMs / 1000);
    const s = totalS % 60;
    const totalM = Math.floor(totalS / 60);
    const m = totalM % 60;
    const h = Math.floor(totalM / 60);
    return pad2(h) + ':' + pad2(m) + ':' + pad2(s) + ',' + String(ms).padStart(3, '0');
  }

  function vttTime(sec) {
    return srtTime(sec).replace(',', '.');
  }

  /** Разбирает 00:01:02,500 / 01:02.5 / 12.5 в секунды. Возвращает NaN при ошибке. */
  function parseTime(str) {
    if (typeof str === 'number') return str;
    if (!str) return NaN;
    const s = String(str).trim().replace(',', '.');
    const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/) || s.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
    if (!m) {
      const n = parseFloat(s);
      return Number.isFinite(n) ? n : NaN;
    }
    if (m.length === 4) return parseInt(m[1] || '0', 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
    return parseInt(m[1], 10) * 60 + parseFloat(m[2]);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function debounce(fn, ms) {
    let t = 0;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms);
    };
  }

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  function setPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (o[keys[i]] == null || typeof o[keys[i]] !== 'object') o[keys[i]] = {};
      o = o[keys[i]];
    }
    o[keys[keys.length - 1]] = value;
  }

  function fileExt(name) {
    const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }

  function humanSize(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return b + ' Б';
    if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' КБ';
    if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' МБ';
    return (b / (1024 * 1024 * 1024)).toFixed(2) + ' ГБ';
  }

  function typeLabel(type) {
    return type === 'video' ? 'Видео' : type === 'audio' ? 'Аудио' : type === 'image' ? 'Изображение' : 'Текст';
  }

  function typeIcon(type) {
    return type === 'video' ? 'film' : type === 'audio' ? 'music' : type === 'image' ? 'image' : 'type';
  }

  function projectDuration(project) {
    let max = 0;
    if (!project) return 0;
    for (const track of project.tracks || []) {
      for (const clip of track.clips || []) {
        const end = (Number(clip.start) || 0) + (Number(clip.duration) || 0);
        if (end > max) max = end;
      }
    }
    for (const cue of project.subtitles || []) {
      const end = Number(cue.end) || 0;
      if (end > max) max = end;
    }
    return max;
  }

  /** #rrggbb + alpha [0..1] -> rgba(...) */
  function rgba(hex, alpha) {
    let h = String(hex || '#000000').replace('#', '').trim();
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length !== 6 || /[^0-9a-f]/i.test(h)) h = '000000';
    const n = parseInt(h, 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return 'rgba(' + r + ',' + g + ',' + b + ',' + clamp(alpha == null ? 1 : alpha, 0, 1).toFixed(3) + ')';
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function safeFileName(name) {
    return String(name || 'project').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'project';
  }

  function snap(value, targets, threshold) {
    let best = null, bestDist = threshold + 1e-9;
    for (const t of targets) {
      const d = Math.abs(t - value);
      if (d < bestDist) { bestDist = d; best = t; }
    }
    return best == null ? null : best;
  }

  /* ---------- Тосты ---------- */
  function toast(message, type) {
    const root = document.getElementById('toastRoot');
    if (!root) { console.log('[toast]', message); return; }
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    const ico = type === 'error' ? 'info' : type === 'warn' ? 'info' : type === 'success' ? 'check' : 'info';
    el.innerHTML = '<span class="toast-ic">' + Vibe.icon(ico, 16) + '</span><span class="toast-text"></span>';
    el.querySelector('.toast-text').textContent = message;
    root.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { el.remove(); }, 280);
    }, type === 'error' ? 4800 : 3200);
  }

  /* ---------- Модальные окна (поддерживают вложенные: opts.stack = true) ---------- */
  const modalStack = [];

  function openModal(title, bodyHTML, opts) {
    opts = opts || {};
    const root = document.getElementById('modalRoot');
    if (!opts.stack) { while (modalStack.length) closeModal(true); }
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    const modal = document.createElement('div');
    modal.className = 'modal ' + (opts.className || '');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML =
      '<div class="modal-head"><h3 class="modal-title"></h3>' +
      '<button class="icon-btn modal-x" type="button" title="Закрыть (Esc)">' + Vibe.icon('x', 18) + '</button></div>' +
      '<div class="modal-body"></div>';
    modal.querySelector('.modal-title').textContent = title;
    modal.querySelector('.modal-body').innerHTML = bodyHTML || '';
    backdrop.appendChild(modal);
    root.appendChild(backdrop);
    const api = {
      backdrop: backdrop,
      el: modal,
      body: modal.querySelector('.modal-body'),
      titleEl: modal.querySelector('.modal-title'),
      onClose: opts.onClose || null,
      locked: false,
      setTitle: function (t) { api.titleEl.textContent = t; },
      close: function () { closeModal(false, api); }
    };
    function tryClose() {
      if (api.locked) return;
      api.close();
    }
    backdrop.addEventListener('pointerdown', function (e) { if (e.target === backdrop) tryClose(); });
    modal.querySelector('.modal-x').addEventListener('click', tryClose);
    modal.querySelectorAll('[data-close-modal]').forEach(function (b) { b.addEventListener('click', tryClose); });
    modalStack.push(api);
    requestAnimationFrame(function () { backdrop.classList.add('show'); });
    return api;
  }

  function closeModal(force, target) {
    if (!modalStack.length) return;
    const idx = target ? modalStack.indexOf(target) : modalStack.length - 1;
    if (idx < 0) return;
    const api = modalStack[idx];
    if (api.locked && !force) return;
    modalStack.splice(idx, 1);
    if (api.onClose) { try { api.onClose(); } catch (e) { console.warn(e); } }
    api.backdrop.classList.remove('show');
    setTimeout(function () { api.backdrop.remove(); }, 180);
  }

  function isModalOpen() { return modalStack.length > 0; }
  function getModal() { return modalStack.length ? modalStack[modalStack.length - 1] : null; }

  Vibe.utils = {
    RULER_H: RULER_H,
    uid: uid, clone: clone, clamp: clamp, lerp: lerp,
    easeOutCubic: easeOutCubic, easeOutBack: easeOutBack,
    pad2: pad2, fmtTime: fmtTime, fmtShort: fmtShort, fmtRuler: fmtRuler,
    srtTime: srtTime, vttTime: vttTime, parseTime: parseTime,
    escapeHtml: escapeHtml, debounce: debounce,
    getPath: getPath, setPath: setPath, fileExt: fileExt, humanSize: humanSize,
    typeLabel: typeLabel, typeIcon: typeIcon, projectDuration: projectDuration,
    rgba: rgba, downloadBlob: downloadBlob, safeFileName: safeFileName, snap: snap
  };
  Vibe.toast = toast;
  Vibe.modal = { open: openModal, close: closeModal, isOpen: isModalOpen, get: getModal };
})();
