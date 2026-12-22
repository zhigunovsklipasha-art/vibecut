/* VibeCut — экспорт: запись видео/звука через MediaRecorder, кадр в PNG, прогресс и отмена */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;
  const M = Vibe.model;
  const esc = U.escapeHtml;
  const icon = Vibe.icon;

  const VIDEO_FORMATS = [
    { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', label: 'MP4 · H.264 + AAC', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', label: 'MP4 · H.264 High + AAC', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1,mp4a', label: 'MP4 · H.264 + AAC (общий)', ext: 'mp4' },
    { mime: 'video/mp4', label: 'MP4 (H.264/AAC)', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', label: 'WebM · VP9 + Opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', label: 'WebM · VP8 + Opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp9', label: 'WebM · VP9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', label: 'WebM · VP8', ext: 'webm' },
    { mime: 'video/webm', label: 'WebM', ext: 'webm' }
  ];

  const AUDIO_FORMATS = [
    { mime: 'audio/webm;codecs=opus', label: 'WebM · Opus', ext: 'webm' },
    { mime: 'audio/mp4;codecs=mp4a.40.2', label: 'M4A · AAC', ext: 'm4a' },
    { mime: 'audio/mp4', label: 'M4A · AAC (MP4)', ext: 'm4a' },
    { mime: 'audio/ogg;codecs=opus', label: 'Ogg · Opus', ext: 'ogg' },
    { mime: 'audio/webm', label: 'WebM · аудио', ext: 'webm' }
  ];

  function recorderAvailable() {
    return typeof window.MediaRecorder !== 'undefined';
  }

  function isSupported(mime) {
    if (!mime) return true;
    try {
      return typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(mime);
    } catch (e) {
      return false;
    }
  }

  function supportedFormats(list) {
    if (!recorderAvailable()) return [];
    const out = list.filter(function (f) { return isSupported(f.mime); });
    if (!out.length) out.push({ mime: '', label: 'Формат по умолчанию (выберет браузер)', ext: 'webm' });
    return out;
  }

  function extForMime(mime, fallback) {
    const m = String(mime || '').toLowerCase();
    if (m.indexOf('mp4') >= 0) return 'mp4';
    if (m.indexOf('webm') >= 0) return 'webm';
    if (m.indexOf('ogg') >= 0) return 'ogg';
    if (m.indexOf('mpeg') >= 0 || m.indexOf('mp3') >= 0) return 'mp3';
    return fallback || 'webm';
  }

  function stamp() {
    const d = new Date();
    const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
  }

  function even(n) { return Math.max(2, Math.round(n / 2) * 2); }

  function scaledDims(project, shortSide) {
    const base = Math.min(project.width, project.height) || 1;
    const s = shortSide / base;
    return { w: even(project.width * s), h: even(project.height * s) };
  }

  function autoVideoBitrate(w, h, fps) {
    const raw = (w * h * fps) / 1e6 * 0.12;
    return Math.round(Math.min(24, Math.max(1.5, raw)) * 1e6);
  }

  function fmtMbps(bits) {
    const v = Math.round((bits / 1e6) * 10) / 10;
    return String(v).replace('.', ',') + ' Мбит/с';
  }

  function projectHasAudio(project) {
    for (const track of project.tracks || []) {
      if (track.muted) continue;
      for (const clip of track.clips || []) {
        const asset = M.getAsset(project, clip.assetId);
        if (M.clipHasAudio(clip, track, asset)) return true;
      }
    }
    return false;
  }

  function primeImage(entry) {
    if (!entry) return Promise.resolve();
    if (entry.ok || entry.failed) return Promise.resolve();
    return new Promise(function (resolve) {
      let done = false;
      const finish = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        entry.img.removeEventListener('load', finish);
        entry.img.removeEventListener('error', finish);
        resolve();
      };
      const timer = setTimeout(finish, 4000);
      entry.img.addEventListener('load', finish);
      entry.img.addEventListener('error', finish);
    });
  }

  function primeVideo(video, target) {
    if (!video) return Promise.resolve();
    return new Promise(function (resolve) {
      let done = false;
      const finish = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('seeked', onReady);
        video.removeEventListener('canplay', onReady);
        video.removeEventListener('error', finish);
        resolve();
      };
      const onReady = function () {
        if (video.readyState >= 2 && !video.seeking) finish();
      };
      const timer = setTimeout(finish, 5000);
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('seeked', onReady);
      video.addEventListener('canplay', onReady);
      video.addEventListener('error', finish);
      const apply = function () {
        try {
          if (Math.abs(video.currentTime - target) > 0.02) video.currentTime = target;
        } catch (e) { /* метаданные ещё не готовы */ }
        if (video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime - target) < 0.05) finish();
      };
      if (video.readyState >= 1) apply();
      else video.addEventListener('loadedmetadata', apply, { once: true });
    });
  }

  async function primeTimeline(renderer, project) {
    const waits = [];
    for (const track of project.tracks) {
      if (track.type === 'audio' || track.hidden) continue;
      for (const clip of track.clips) {
        if (clip.type === 'video') {
          const video = renderer.getVideo(clip.id, clip.assetId);
          if (video) waits.push(primeVideo(video, Math.max(0, Number(clip.in) || 0)));
        } else if (clip.type === 'image') {
          const entry = renderer.getImage(clip.assetId);
          if (entry) waits.push(primeImage(entry));
        }
      }
    }
    await Promise.all(waits);
  }

  async function decodeProjectAudio(project) {
    const ids = new Set();
    for (const track of project.tracks) {
      if (track.muted) continue;
      for (const clip of track.clips) {
        const asset = M.getAsset(project, clip.assetId);
        if (M.clipHasAudio(clip, track, asset)) ids.add(clip.assetId);
      }
    }
    await Promise.all(Array.from(ids).map(function (id) { return Vibe.media.ensureDecoded(id); }));
  }

  /** Сохраняет текущий кадр превью в PNG (полное разрешение проекта). */
  async function exportFramePNG(app) {
    const project = app.store.project;
    const total = U.projectDuration(project);
    if (total <= 0.001) {
      Vibe.toast('Сначала добавьте клипы на таймлайн', 'warn');
      return;
    }
    if (app.state.playing) app.preview.pause();
    const t = U.clamp(Number(app.state.currentTime) || 0, 0, Math.max(0, total - 0.0001));
    const scale = Math.min(1, 3840 / Math.max(project.width, project.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(project.width * scale));
    canvas.height = Math.max(2, Math.round(project.height * scale));
    const renderer = new Vibe.Renderer(canvas, {
      getProject: function () { return project; },
      getRuntime: function () { return Vibe.media.runtime; },
      onUpdate: function () {}
    });
    try {
      const waits = [];
      for (const track of project.tracks) {
        if (track.type === 'audio' || track.hidden) continue;
        for (const clip of track.clips) {
          if (t < clip.start - 1e-4 || t >= clip.start + clip.duration - 1e-4) continue;
          if (clip.type === 'video') {
            const video = renderer.getVideo(clip.id, clip.assetId);
            if (!video) continue;
            const asset = M.getAsset(project, clip.assetId);
            const speed = Math.max(0.01, Number(clip.speed) || 1);
            const maxSrc = Math.max(0, (asset && asset.duration ? asset.duration : 1e9) - 0.02);
            const target = U.clamp((Number(clip.in) || 0) + (t - clip.start) * speed, 0, maxSrc);
            waits.push(primeVideo(video, target));
          } else if (clip.type === 'image') {
            const entry = renderer.getImage(clip.assetId);
            if (entry) waits.push(primeImage(entry));
          }
        }
      }
      await Promise.all(waits);
      renderer.renderFrame(t, { playing: false });
      const blob = await new Promise(function (resolve, reject) {
        try {
          canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error('canvas.toBlob вернул null')); }, 'image/png');
        } catch (e) { reject(e); }
      });
      const name = U.safeFileName(project.name) + '_frame_' + U.fmtTime(t).replace(/[:.]/g, '-') + '.png';
      U.downloadBlob(blob, name);
      Vibe.toast('Кадр сохранён: ' + name, 'success');
    } catch (err) {
      Vibe.toast('Не удалось сохранить кадр: ' + (err && err.message ? err.message : err), 'error');
    } finally {
      try { renderer.pauseAll(); renderer.destroy(); } catch (e) { /* noop */ }
    }
  }

  /** Открывает окно экспорта. app — экземпляр редактора. */
  function openExportModal(app) {
    const store = app.store;
    const state = app.state;
    if (state.playing) app.preview.pause();

    const project = store.project;
    const total = U.projectDuration(project);
    const hasAudio = projectHasAudio(project);
    const videoFormats = supportedFormats(VIDEO_FORMATS);
    const audioFormats = supportedFormats(AUDIO_FORMATS);
    const canRecord = recorderAvailable() && videoFormats.length > 0;

    const resOptions = [{ v: 'project', label: 'Как в проекте (' + project.width + '×' + project.height + ')', w: project.width, h: project.height }];
    [1080, 720, 480].forEach(function (shortSide) {
      const d = scaledDims(project, shortSide);
      if (resOptions.some(function (r) { return r.w === d.w && r.h === d.h; })) return;
      resOptions.push({ v: String(shortSide), label: shortSide + 'p (' + d.w + '×' + d.h + ')', w: d.w, h: d.h });
    });

    const fpsList = Array.from(new Set([project.fps || 30, 24, 25, 30, 50, 60])).sort(function (a, b) { return a - b; });
    const fpsOptions = fpsList.map(function (v) {
      return { v: v, label: v + ' fps' + (v === project.fps ? ' (как в проекте)' : '') };
    });

    const resHtml = resOptions.map(function (r) {
      return '<option value="' + r.v + '"' + (r.v === 'project' ? ' selected' : '') + '>' + esc(r.label) + '</option>';
    }).join('');
    const fpsHtml = fpsOptions.map(function (f) {
      return '<option value="' + f.v + '"' + (f.v === project.fps ? ' selected' : '') + '>' + esc(f.label) + '</option>';
    }).join('');
    const bitrateHtml = [
      { v: 'auto', l: 'Авто (рекомендуется)' },
      { v: '2', l: '2 Мбит/с' }, { v: '4', l: '4 Мбит/с' }, { v: '8', l: '8 Мбит/с' },
      { v: '12', l: '12 Мбит/с' }, { v: '16', l: '16 Мбит/с' }
    ].map(function (b) { return '<option value="' + b.v + '">' + esc(b.l) + '</option>'; }).join('');

    const bodyHtml =
      '<div class="exp-grid">' +
        '<div class="field"><label class="field-label">Что экспортировать</label><select id="expKind">' +
          '<option value="video">Видео (картинка + звук)</option>' +
          '<option value="audio"' + (hasAudio ? '' : ' disabled') + '>Только звук' + (hasAudio ? '' : ' — в проекте нет аудио') + '</option>' +
        '</select></div>' +
        '<div class="field exp-video-only"><label class="field-label">Формат файла</label><select id="expFormat"></select></div>' +
        '<div class="field exp-video-only"><label class="field-label">Разрешение</label><select id="expRes">' + resHtml + '</select></div>' +
        '<div class="field exp-video-only"><label class="field-label">Частота кадров</label><select id="expFps">' + fpsHtml + '</select></div>' +
        '<div class="field exp-video-only"><label class="field-label">Битрейт видео</label><select id="expBitrate">' + bitrateHtml + '</select></div>' +
        '<div class="field exp-video-only"><label class="field-label">Звук</label><select id="expAudio">' +
          '<option value="1">Включить</option><option value="0">Без звука</option>' +
        '</select></div>' +
      '</div>' +
      '<div class="exp-summary" id="expSummary"></div>' +
      '<p class="hint">Запись идёт в реальном времени: длительность экспорта равна длительности ролика. ' +
      'Не сворачивайте вкладку и Telegram до завершения — иначе браузер может приостановить запись. ' +
      'Клипы и звук обрабатываются локально, ничего не загружается в сеть.</p>' +
      '<div class="exp-progress" id="expProgress" hidden>' +
        '<div class="exp-bar"><div class="exp-bar-fill" id="expBarFill"></div></div>' +
        '<div class="exp-status" id="expStatus">Подготовка…</div>' +
      '</div>' +
      '<div class="exp-result" id="expResult" hidden></div>' +
      '<div class="modal-foot">' +
        '<span class="hint" id="expHint"></span>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn small ghost" data-close-modal="1">Закрыть</button>' +
          '<button type="button" class="btn small ghost" id="expCancel" disabled>Отменить</button>' +
          '<button type="button" class="btn small primary" id="expStart">Экспортировать</button>' +
        '</div>' +
      '</div>';

    const modal = Vibe.modal.open('Экспорт', bodyHtml, {
      className: 'modal-export',
      onClose: function () {
        if (activeJob && activeJob.cancel) activeJob.cancel();
        if (resultUrl) { URL.revokeObjectURL(resultUrl); resultUrl = null; }
      }
    });
    const root = modal.body;
    const kindSel = root.querySelector('#expKind');
    const formatSel = root.querySelector('#expFormat');
    const resSel = root.querySelector('#expRes');
    const fpsSel = root.querySelector('#expFps');
    const bitrateSel = root.querySelector('#expBitrate');
    const audioSel = root.querySelector('#expAudio');
    const summaryEl = root.querySelector('#expSummary');
    const progressEl = root.querySelector('#expProgress');
    const barEl = root.querySelector('#expBarFill');
    const statusEl = root.querySelector('#expStatus');
    const resultEl = root.querySelector('#expResult');
    const hintEl = root.querySelector('#expHint');
    const startBtn = root.querySelector('#expStart');
    const cancelBtn = root.querySelector('#expCancel');
    const videoOnly = Array.from(root.querySelectorAll('.exp-video-only'));

    let activeFormats = videoFormats;
    let activeJob = null;
    let resultUrl = null;

    function optionHtml(list) {
      return list.map(function (f, i) { return '<option value="' + i + '">' + esc(f.label) + '</option>'; }).join('');
    }

    function setFormDisabled(disabled) {
      [kindSel, formatSel, resSel, fpsSel, bitrateSel, audioSel].forEach(function (el) { if (el) el.disabled = disabled; });
      startBtn.disabled = disabled || !canRecord || total <= 0.01;
      cancelBtn.disabled = !disabled;
    }

    function readSettings(strict) {
      const kind = kindSel.value === 'audio' ? 'audio' : 'video';
      const formats = kind === 'audio' ? audioFormats : videoFormats;
      const fmt = formats[parseInt(formatSel.value, 10) || 0] || formats[0];
      if (!fmt) {
        if (strict) Vibe.toast('Нет доступных форматов записи', 'error');
        return null;
      }
      let w = project.width, h = project.height;
      if (kind === 'video') {
        const rv = resSel.value;
        if (rv !== 'project') {
          const d = scaledDims(project, parseFloat(rv) || 720);
          w = d.w; h = d.h;
        }
      }
      const fps = kind === 'video' ? (parseInt(fpsSel.value, 10) || project.fps || 30) : 30;
      let videoBitrate = 0;
      if (kind === 'video') {
        videoBitrate = bitrateSel.value === 'auto' ? autoVideoBitrate(w, h, fps) : Math.round(parseFloat(bitrateSel.value) * 1e6);
      }
      return {
        kind: kind, format: fmt, w: w, h: h, fps: fps,
        videoBitrate: videoBitrate,
        audio: kind === 'audio' ? true : audioSel.value === '1',
        audioBitrate: 128000
      };
    }

    function updateSummary() {
      const s = readSettings(false);
      if (!s) { summaryEl.textContent = ''; return; }
      if (s.kind === 'audio') {
        const bytes = (s.audioBitrate / 8) * total;
        summaryEl.textContent = 'Только звук · ' + s.format.label + ' · ' + fmtMbps(s.audioBitrate) +
          ' · ' + U.fmtTime(total) + ' · примерно ' + U.humanSize(bytes);
      } else {
        const bits = s.videoBitrate + (s.audio ? s.audioBitrate : 0);
        const bytes = (bits / 8) * total;
        summaryEl.textContent = s.w + '×' + s.h + ' · ' + s.fps + ' fps · ' + s.format.label +
          ' · ' + fmtMbps(s.videoBitrate) + (s.audio ? ' + звук' : ' · без звука') +
          ' · ' + U.fmtTime(total) + ' · примерно ' + U.humanSize(bytes);
      }
      hintEl.textContent = total > 0.01
        ? 'Длительность: ' + U.fmtTime(total) + (canRecord ? '' : ' · запись не поддерживается')
        : 'Таймлайн пуст — добавьте клипы';
    }

    function applyKind() {
      const kind = kindSel.value === 'audio' ? 'audio' : 'video';
      activeFormats = kind === 'audio' ? audioFormats : videoFormats;
      formatSel.innerHTML = optionHtml(activeFormats);
      videoOnly.forEach(function (el) { el.hidden = kind !== 'video'; });
      updateSummary();
    }

    function setProgress(ratio, time, totalDur) {
      progressEl.hidden = false;
      const pct = U.clamp(ratio, 0, 1) * 100;
      barEl.style.width = pct.toFixed(1) + '%';
      statusEl.textContent = 'Запись: ' + U.fmtTime(time) + ' / ' + U.fmtTime(totalDur) + ' · ' + Math.round(pct) + '%';
    }

    function showResult(blob, filename) {
      resultEl.hidden = false;
      if (resultUrl) { URL.revokeObjectURL(resultUrl); resultUrl = null; }
      resultUrl = URL.createObjectURL(blob);
      const isVideo = blob.type.indexOf('video/') === 0;
      resultEl.innerHTML =
        '<div class="exp-done">' + icon('check', 16) + '<span>Готово: <b>' + esc(filename) + '</b> · ' + U.humanSize(blob.size) + '</span></div>' +
        (isVideo ? '<video class="exp-video" controls playsinline src="' + resultUrl + '"></video>' : '<audio class="exp-audio" controls src="' + resultUrl + '"></audio>') +
        '<div class="btn-row">' +
          '<a class="btn small primary" href="' + resultUrl + '" download="' + esc(filename) + '">' + icon('download', 14) + ' Скачать</a>' +
          '<button type="button" class="btn small ghost" id="expShare" hidden>Поделиться</button>' +
        '</div>';
      const shareBtn = resultEl.querySelector('#expShare');
      try {
        const file = new File([blob], filename, { type: blob.type });
        if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
          shareBtn.hidden = false;
          shareBtn.addEventListener('click', function () {
            navigator.share({ files: [file], title: filename }).catch(function () { /* отмена пользователем */ });
          });
        }
      } catch (e) { /* Web Share API недоступен */ }
      U.downloadBlob(blob, filename);
      setProgress(1, total, total);
      statusEl.textContent = 'Готово · ' + U.humanSize(blob.size) + ' · файл сохранён';
    }

    function showError(err) {
      const msg = err && err.message ? err.message : String(err);
      resultEl.hidden = false;
      resultEl.innerHTML = '<div class="exp-error">' + icon('info', 16) + '<span>Не удалось экспортировать: ' + esc(msg) + '</span></div>';
      statusEl.textContent = 'Ошибка экспорта';
      progressEl.hidden = false;
      Vibe.toast('Экспорт не удался: ' + msg, 'error');
    }

    function showCancelled() {
      statusEl.textContent = 'Экспорт отменён';
      barEl.style.width = '0%';
    }

    async function runExport(settings, registerCancel) {
      const isVideo = settings.kind === 'video';
      const p = store.project;
      let canvas = null, renderer = null, stream = null, dest = null, rec = null;
      let rafId = 0, timeoutId = 0;
      let cancelled = false, stopping = false, recorderError = null;
      const chunks = [];
      let resolveDone = null;
      const donePromise = new Promise(function (res) { resolveDone = res; });

      function stopTracks(target) {
        if (!target) return;
        try { target.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* noop */ } }); } catch (e) { /* noop */ }
      }

      function stopRenderer() {
        if (!renderer) return;
        try { renderer.pauseAll(); renderer.destroy(); } catch (e) { /* noop */ }
        renderer = null;
      }

      function finish() {
        if (stopping) return;
        stopping = true;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (timeoutId) { clearTimeout(timeoutId); timeoutId = 0; }
        try { app.audio.stop(); } catch (e) { /* noop */ }
        if (renderer) { try { renderer.pauseAll(); } catch (e) { /* noop */ } }
        if (rec && rec.state !== 'inactive') {
          const prev = rec.onstop;
          rec.onstop = function () {
            if (prev) { try { prev(); } catch (e) { /* noop */ } }
            resolveDone();
          };
          try { rec.stop(); } catch (e) { resolveDone(); }
        } else {
          resolveDone();
        }
      }

      function cancel() {
        if (stopping) return;
        cancelled = true;
        finish();
      }
      function cleanupPartial() {
        stopTracks(stream);
        if (dest) stopTracks(dest.stream);
        stopRenderer();
      }
      registerCancel(cancel);

      if (!recorderAvailable()) throw new Error('MediaRecorder не поддерживается этим браузером');
      if (settings.format.mime && !isSupported(settings.format.mime)) throw new Error('Формат ' + settings.format.label + ' не поддерживается');

      if (isVideo) {
        canvas = document.createElement('canvas');
        canvas.width = settings.w;
        canvas.height = settings.h;
        renderer = new Vibe.Renderer(canvas, {
          getProject: function () { return p; },
          getRuntime: function () { return Vibe.media.runtime; },
          onUpdate: function () {}
        });
        statusEl.textContent = 'Подготовка кадров…';
        await primeTimeline(renderer, p);
        if (cancelled) { cleanupPartial(); return { cancelled: true }; }
        renderer.renderFrame(0, { playing: false });
      }

      const needAudio = settings.kind === 'audio' || settings.audio;
      if (needAudio) {
        statusEl.textContent = 'Подготовка звука…';
        await decodeProjectAudio(p);
        if (cancelled) { cleanupPartial(); return { cancelled: true }; }
      }

      let ctx = null;
      if (needAudio) {
        try { ctx = app.audio.ensureContext(); } catch (e) { ctx = null; }
        if (ctx) {
          if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) { /* noop */ } }
          dest = ctx.createMediaStreamDestination();
        }
        if (!ctx && settings.kind === 'audio') throw new Error('Web Audio API недоступен — экспорт звука невозможен');
      }

      if (isVideo) {
        if (typeof canvas.captureStream !== 'function') { cleanupPartial(); throw new Error('canvas.captureStream не поддерживается этим браузером'); }
        try { stream = canvas.captureStream(settings.fps); }
        catch (e) { cleanupPartial(); throw new Error('Не удалось захватить canvas: ' + (e && e.message ? e.message : e)); }
        if (dest) dest.stream.getAudioTracks().forEach(function (t) { try { stream.addTrack(t); } catch (e) { /* noop */ } });
      } else {
        if (!dest) { cleanupPartial(); throw new Error('Не удалось создать аудиопоток'); }
        stream = dest.stream;
      }

      const recOpts = {};
      if (settings.format.mime) recOpts.mimeType = settings.format.mime;
      if (isVideo) recOpts.videoBitsPerSecond = settings.videoBitrate;
      if (needAudio) recOpts.audioBitsPerSecond = settings.audioBitrate;

      try {
        rec = new MediaRecorder(stream, recOpts);
      } catch (e) {
        cleanupPartial();
        throw new Error('Не удалось создать запись: ' + (e && e.message ? e.message : e));
      }
      rec.ondataavailable = function (e) { if (e.data && e.data.size > 0) chunks.push(e.data); };
      rec.onerror = function (ev) {
        recorderError = (ev && ev.error) || new Error('Ошибка записи MediaRecorder');
        finish();
      };
      let delayMs = 0;
      let audioStarted = false;
      if (needAudio && dest) {
        statusEl.textContent = 'Запуск звука…';
        try {
          const t0 = await app.audio.play(p, 0, { destination: dest });
          if (t0 != null && ctx) delayMs = Math.max(0, (t0 - ctx.currentTime) * 1000);
          audioStarted = t0 != null;
        } catch (e) {
          if (settings.kind === 'audio') {
            cleanupPartial();
            throw new Error('Не удалось запустить аудиодвижок: ' + (e && e.message ? e.message : e));
          }
        }
      }
      if (cancelled) { cleanupPartial(); return { cancelled: true }; }
      if (settings.kind === 'audio' && !audioStarted) {
        cleanupPartial();
        throw new Error('Не удалось запустить звук проекта');
      }

      try { rec.start(250); } catch (e) {
        cleanupPartial();
        throw new Error('Не удалось начать запись: ' + (e && e.message ? e.message : e));
      }

      const startWall = performance.now() + delayMs;
      let firstSync = true;
      setProgress(0, 0, total);

      const tick = function () {
        if (stopping) return;
        if (cancelled) { finish(); return; }
        const elapsed = (performance.now() - startWall) / 1000;
        const t = Math.max(0, Math.min(total, elapsed));
        if (isVideo && renderer && elapsed >= -0.001) {
          try {
            renderer.syncPlayback(t, { force: firstSync });
            firstSync = false;
            renderer.renderFrame(t, { playing: true });
          } catch (e) { /* кадр может быть ещё не готов */ }
        }
        setProgress(total > 0 ? t / total : 0, t, total);
        if (elapsed >= total) { finish(); return; }
        if (isVideo) rafId = requestAnimationFrame(tick);
        else timeoutId = setTimeout(tick, 100);
      };

      if (isVideo) rafId = requestAnimationFrame(tick);
      else timeoutId = setTimeout(tick, 100);

      await donePromise;
      cleanupPartial();
      if (cancelled) return { cancelled: true };
      if (recorderError) throw recorderError;

      const type = (rec && rec.mimeType) || settings.format.mime || (isVideo ? 'video/webm' : 'audio/webm');
      const blob = new Blob(chunks, { type: type });
      if (!blob.size) throw new Error('Браузер записал пустой файл — попробуйте другой формат');
      let ext = extForMime(type, settings.format.ext);
      if (!isVideo && ext === 'mp4') ext = 'm4a';
      const base = U.safeFileName(p.name || 'vibecut') + (isVideo ? '' : '_audio') + '_' + stamp();
      return { blob: blob, filename: base + '.' + ext };
    }

    async function startExport() {
      if (activeJob) return;
      const settings = readSettings(true);
      if (!settings) return;
      if (total <= 0.01) { Vibe.toast('Сначала добавьте клипы на таймлайн', 'warn'); return; }
      if (state.playing) app.preview.pause();

      resultEl.hidden = true;
      resultEl.innerHTML = '';
      if (resultUrl) { URL.revokeObjectURL(resultUrl); resultUrl = null; }
      progressEl.hidden = false;
      barEl.style.width = '0%';
      statusEl.textContent = 'Подготовка…';
      modal.locked = true;
      setFormDisabled(true);
      activeJob = { cancel: null };

      try {
        const result = await runExport(settings, function (fn) { if (activeJob) activeJob.cancel = fn; });
        if (result.cancelled) {
          showCancelled();
        } else {
          showResult(result.blob, result.filename);
          Vibe.toast('Экспорт завершён: ' + result.filename, 'success');
        }
      } catch (err) {
        showError(err);
      } finally {
        activeJob = null;
        modal.locked = false;
        setFormDisabled(false);
        updateSummary();
      }
    }

    kindSel.addEventListener('change', applyKind);
    [formatSel, resSel, fpsSel, bitrateSel, audioSel].forEach(function (el) {
      el.addEventListener('change', updateSummary);
    });
    startBtn.addEventListener('click', function () { startExport(); });
    cancelBtn.addEventListener('click', function () { if (activeJob && activeJob.cancel) activeJob.cancel(); });

    formatSel.innerHTML = optionHtml(videoFormats);
    applyKind();
    setFormDisabled(false);
    if (!canRecord) {
      startBtn.disabled = true;
      hintEl.textContent = 'Запись видео не поддерживается этим браузером';
      const note = document.createElement('p');
      note.className = 'hint hint-warn';
      note.textContent = 'MediaRecorder недоступен. Можно сохранить кадр в PNG кнопкой камеры на панели воспроизведения.';
      progressEl.parentNode.insertBefore(note, progressEl);
    }
  }

  Vibe.openExportModal = openExportModal;
  Vibe.exportFramePNG = exportFramePNG;
})();
