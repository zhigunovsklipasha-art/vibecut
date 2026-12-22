/* VibeCut — работа с медиа: импорт, метаданные, обложки, декодирование звука, IndexedDB, демо-проект */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;

  /** runtime[id] = { url, blob, thumb, peaks, audioBuffer, bufferPromise, decodeError, missing } */
  const runtime = {};
  let sharedCtx = null;

  function getSharedCtx() {
    if (!sharedCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { sharedCtx = new AC(); } catch (e) { return null; }
    }
    return sharedCtx;
  }

  function guessType(file) {
    const mime = String(file.type || '').toLowerCase();
    if (mime.indexOf('video/') === 0) return 'video';
    if (mime.indexOf('audio/') === 0) return 'audio';
    if (mime.indexOf('image/') === 0) return 'image';
    const ext = U.fileExt(file.name);
    if (['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi', 'ogv', '3gp'].indexOf(ext) >= 0) return 'video';
    if (['mp3', 'wav', 'flac', 'ogg', 'oga', 'aac', 'm4a', 'opus', 'wma'].indexOf(ext) >= 0) return 'audio';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg'].indexOf(ext) >= 0) return 'image';
    return null;
  }

  function probeImage(url) {
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () { resolve({ width: img.naturalWidth, height: img.naturalHeight }); };
      img.onerror = function () { reject(new Error('изображение не открывается')); };
      img.src = url;
    });
  }

  function probeVideo(url) {
    return new Promise(function (resolve, reject) {
      const v = document.createElement('video');
      let done = false;
      const timer = setTimeout(function () {
        if (done) return;
        if (v.videoWidth > 0) { finish(); } else { done = true; reject(new Error('таймаут чтения видео')); }
      }, 9000);
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const info = {
          duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0,
          width: v.videoWidth || 0, height: v.videoHeight || 0
        };
        try { v.removeAttribute('src'); v.load(); } catch (e) { /* noop */ }
        resolve(info);
      }
      v.preload = 'metadata';
      v.muted = true;
      v.playsInline = true;
      v.onloadedmetadata = function () {
        if (v.duration === Infinity) {
          v.currentTime = 1e101;
          v.ontimeupdate = function () {
            v.ontimeupdate = null;
            try { v.currentTime = 0; } catch (e) { /* noop */ }
            finish();
          };
        } else finish();
      };
      v.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('формат видео не поддерживается браузером'));
      };
      v.src = url;
    });
  }

  function probeAudio(url) {
    return new Promise(function (resolve, reject) {
      const a = new Audio();
      let done = false;
      const timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('таймаут чтения аудио'));
      }, 9000);
      a.preload = 'metadata';
      a.onloadedmetadata = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
        a.removeAttribute('src');
        resolve({ duration: d, width: 0, height: 0 });
      };
      a.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('формат аудио не поддерживается браузером'));
      };
      a.src = url;
    });
  }

  function registerRuntime(asset, blob, url) {
    runtime[asset.id] = {
      url: url, blob: blob || null, thumb: null, peaks: null, audioBuffer: null,
      bufferPromise: null, decodeError: false, missing: false, _thumbStarted: false
    };
  }

  async function importFile(file) {
    const type = guessType(file);
    if (!type) throw new Error('Формат не поддерживается: ' + file.name);
    const url = URL.createObjectURL(file);
    let info;
    try {
      if (type === 'image') info = await probeImage(url);
      else if (type === 'video') info = await probeVideo(url);
      else info = await probeAudio(url);
    } catch (err) {
      URL.revokeObjectURL(url);
      throw new Error('Не удалось прочитать «' + file.name + '»: ' + (err && err.message ? err.message : 'неподдерживаемый формат'));
    }
    const asset = {
      id: U.uid('asset'), name: file.name, type: type,
      duration: type === 'image' ? 5 : Math.max(0.1, info.duration || 5),
      width: info.width || 0, height: info.height || 0,
      size: file.size || 0, mime: file.type || ''
    };
    registerRuntime(asset, file, url);
    return asset;
  }

  function persistAsset(assetId) {
    const rt = runtime[assetId];
    if (!rt || !rt.blob) return Promise.resolve(false);
    return Vibe.db.putMedia(assetId, rt.blob);
  }

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('image load error')); };
      img.src = url;
    });
  }

  function makeThumbFromSource(source, sw, sh) {
    const W = 192, H = 108;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0e1118';
    ctx.fillRect(0, 0, W, H);
    if (sw > 0 && sh > 0) {
      const scale = Math.max(W / sw, H / sh);
      const dw = sw * scale, dh = sh * scale;
      try { ctx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh); } catch (e) { /* noop */ }
    }
    try { return canvas.toDataURL('image/jpeg', 0.72); } catch (e) { return null; }
  }

  function generateThumb(asset) {
    const rt = runtime[asset.id];
    if (!rt || !rt.url || asset.type === 'audio' || rt._thumbStarted) return Promise.resolve(rt && rt.thumb);
    rt._thumbStarted = true;
    if (asset.type === 'image') {
      return loadImage(rt.url).then(function (img) {
        rt.thumb = makeThumbFromSource(img, img.naturalWidth, img.naturalHeight);
        Vibe.bus.emit('asset:updated', { id: asset.id });
        return rt.thumb;
      }).catch(function () { return null; });
    }
    // Видео: кадр на 0.5 c (или 10% длительности)
    return new Promise(function (resolve) {
      const v = document.createElement('video');
      let done = false;
      const finish = function (thumb) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (thumb) rt.thumb = thumb;
        try { v.removeAttribute('src'); v.load(); } catch (e) { /* noop */ }
        Vibe.bus.emit('asset:updated', { id: asset.id });
        resolve(rt.thumb);
      };
      const timer = setTimeout(function () { finish(rt.thumb); }, 7000);
      v.preload = 'auto';
      v.muted = true;
      v.playsInline = true;
      v.onloadeddata = function () {
        try { v.currentTime = Math.min(0.5, Math.max(0.05, (asset.duration || 1) * 0.1)); } catch (e) { finish(null); }
      };
      v.onseeked = function () {
        if (v.videoWidth > 0) finish(makeThumbFromSource(v, v.videoWidth, v.videoHeight));
        else finish(null);
      };
      v.onerror = function () { finish(null); };
      v.src = rt.url;
    });
  }

  function decodeAudioData(ctx, arrayBuffer) {
    return new Promise(function (resolve, reject) {
      let settled = false;
      const ok = function (buf) { if (!settled) { settled = true; resolve(buf); } };
      const bad = function (err) { if (!settled) { settled = true; reject(err || new Error('decodeAudioData error')); } };
      try {
        const p = ctx.decodeAudioData(arrayBuffer, ok, bad);
        if (p && typeof p.then === 'function') p.then(ok, bad);
      } catch (e) { bad(e); }
    });
  }

  function computePeaks(buffer, count) {
    const n = Math.max(16, count || 900);
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    const len = ch0.length;
    const out = new Float32Array(n);
    const step = len / n;
    for (let i = 0; i < n; i++) {
      const start = Math.floor(i * step);
      const end = Math.min(len, Math.max(start + 1, Math.floor((i + 1) * step)));
      let mx = 0;
      for (let j = start; j < end; j++) {
        let v = Math.abs(ch0[j]);
        if (ch1) { const v1 = Math.abs(ch1[j]); if (v1 > v) v = v1; }
        if (v > mx) mx = v;
      }
      out[i] = Math.min(1, mx);
    }
    return out;
  }

  /** Декодирование звука ассета (для волновой формы и Web Audio). Кэшируется. */
  function ensureDecoded(assetId) {
    const rt = runtime[assetId];
    if (!rt || !rt.url) return Promise.resolve(null);
    if (rt.audioBuffer) return Promise.resolve(rt.audioBuffer);
    if (rt.bufferPromise) return rt.bufferPromise;
    rt.bufferPromise = (async function () {
      try {
        const ctx = getSharedCtx();
        if (!ctx) throw new Error('Web Audio API недоступен');
        const resp = await fetch(rt.url);
        const arr = await resp.arrayBuffer();
        const buf = await decodeAudioData(ctx, arr);
        rt.audioBuffer = buf;
        rt.peaks = computePeaks(buf, 900);
        rt.decodeError = false;
        Vibe.bus.emit('asset:decoded', { id: assetId });
        return buf;
      } catch (e) {
        rt.decodeError = true;
        rt.bufferPromise = null;
        console.warn('[VibeCut] Не удалось декодировать звук «' + assetId + '»:', e && e.message ? e.message : e);
        Vibe.bus.emit('asset:decoded', { id: assetId, error: true });
        return null;
      }
    })();
    return rt.bufferPromise;
  }

  function setMissing(assetId) {
    runtime[assetId] = {
      url: null, blob: null, thumb: null, peaks: null, audioBuffer: null,
      bufferPromise: null, decodeError: true, missing: true, _thumbStarted: false
    };
  }

  /** Восстановить runtime-ассет из IndexedDB после перезагрузки/открытия проекта. */
  async function restoreAsset(asset) {
    const cur = runtime[asset.id];
    if (cur && cur.url) return true;
    if (!Vibe.db) { setMissing(asset.id); return false; }
    let blob = null;
    try { blob = await Vibe.db.getMedia(asset.id); } catch (e) { blob = null; }
    if (!blob) { setMissing(asset.id); return false; }
    const url = URL.createObjectURL(blob);
    registerRuntime(asset, blob, url);
    if (asset.type === 'audio' || asset.type === 'image' || asset.type === 'video') {
      generateThumb(asset);
      if (asset.type !== 'image') ensureDecoded(asset.id);
    }
    return true;
  }

  /* ==================== Демо-проект ==================== */

  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      try {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob); else reject(new Error('canvas.toBlob вернул null'));
        }, mime || 'image/png', quality);
      } catch (e) { reject(e); }
    });
  }

  function drawDemoImage(kind) {
    const W = 1280, H = 720;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const font = "system-ui, 'Segoe UI', Roboto, Arial, sans-serif";
    if (kind === 'intro') {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#180b3a'); g.addColorStop(0.5, '#3b1d7a'); g.addColorStop(1, '#0b4f6c');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const blobs = [
        [980, 170, 320, 'rgba(124,92,255,0.55)'], [210, 580, 300, 'rgba(34,211,238,0.35)'],
        [1130, 610, 230, 'rgba(255,92,150,0.35)']
      ];
      blobs.forEach(function (b) {
        const rg = ctx.createRadialGradient(b[0], b[1], 0, b[0], b[1], b[2]);
        rg.addColorStop(0, b[3]); rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
      });
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y <= H; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      // «окно редактора»
      ctx.fillStyle = 'rgba(10,12,20,0.55)';
      roundRect(ctx, 90, 120, 1100, 480, 28); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#7c5cff'; roundRect(ctx, 130, 160, 190, 26, 13); ctx.fill();
      ctx.fillStyle = '#22d3ee'; roundRect(ctx, 336, 160, 110, 26, 13); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)'; roundRect(ctx, 130, 220, 640, 250, 18); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      [0, 1, 2].forEach(function (i) { roundRect(ctx, 130 + i * 216, 495, 190 + (i === 1 ? 0 : 0), 34, 10); ctx.fill(); });
      ctx.fillStyle = 'rgba(124,92,255,0.55)'; roundRect(ctx, 130, 548, 220, 22, 8); ctx.fill();
      ctx.fillStyle = 'rgba(34,211,238,0.55)'; roundRect(ctx, 370, 548, 150, 22, 8); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.font = '900 84px ' + font; ctx.fillText('VIBECUT', 130, 330);
      ctx.font = '600 28px ' + font; ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.fillText('офлайн-видеоредактор в браузере', 132, 378);
      // правая колонка-«инспектор»
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; roundRect(ctx, 800, 220, 350, 250, 18); ctx.fill();
      [0, 1, 2, 3].forEach(function (i) {
        ctx.fillStyle = 'rgba(255,255,255,0.16)'; roundRect(ctx, 828, 252 + i * 50, 180, 14, 7); ctx.fill();
        ctx.fillStyle = 'rgba(34,211,238,0.45)'; roundRect(ctx, 1020, 252 + i * 50, 102, 14, 7); ctx.fill();
      });
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#2a0f3f'); g.addColorStop(0.55, '#7a1f4f'); g.addColorStop(1, '#f08a3c');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const sun = ctx.createRadialGradient(640, 430, 10, 640, 430, 300);
      sun.addColorStop(0, 'rgba(255,236,170,0.95)'); sun.addColorStop(0.35, 'rgba(255,163,72,0.55)'); sun.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = sun; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(20,10,30,0.9)';
      ctx.beginPath(); ctx.moveTo(0, 590); ctx.lineTo(250, 470); ctx.lineTo(430, 560); ctx.lineTo(640, 430); ctx.lineTo(860, 560); ctx.lineTo(1060, 460); ctx.lineTo(1280, 580); ctx.lineTo(1280, 720); ctx.lineTo(0, 720); ctx.closePath(); ctx.fill();
      ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'alphabetic';
      ctx.font = '900 76px ' + font; ctx.fillText('МОНТАЖ БЕЗ ИНТЕРНЕТА', 640, 190);
      ctx.font = '600 30px ' + font; ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillText('Импорт → Таймлайн → Эффекты → Экспорт', 640, 248);
      ctx.font = '600 22px ' + font; ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText('VibeCut · демо-ролик · 7 секунд', 640, 300);
    }
    return canvasToBlob(canvas, 'image/png');
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function encodeWav(left, right, sampleRate) {
    const numFrames = left.length;
    const numChannels = 2, bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataSize = numFrames * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);
    function wstr(off, s) { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); }
    wstr(0, 'RIFF'); view.setUint32(4, 36 + dataSize, true); wstr(8, 'WAVE');
    wstr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true); view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true); view.setUint16(32, blockAlign, true); view.setUint16(34, 16, true);
    wstr(36, 'data'); view.setUint32(40, dataSize, true);
    let off = 44;
    for (let i = 0; i < numFrames; i++) {
      const l = Math.max(-1, Math.min(1, left[i]));
      const r = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(off, l < 0 ? l * 0x8000 : l * 0x7FFF, true); off += 2;
      view.setInt16(off, r < 0 ? r * 0x8000 : r * 0x7FFF, true); off += 2;
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  function synthDemoPad(duration, sr) {
    const n = Math.floor(duration * sr);
    const L = new Float32Array(n), R = new Float32Array(n);
    const chords = [[220.00, 261.63, 329.63], [174.61, 220.00, 261.63], [130.81, 196.00, 261.63], [196.00, 246.94, 293.66]];
    const seg = duration / chords.length;
    const TWO_PI = Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const ci = Math.min(chords.length - 1, Math.floor(t / seg));
      const local = t - ci * seg;
      const env = Math.min(1, local / 0.14) * Math.min(1, Math.max(0, (seg - local) / 0.2));
      const global = Math.min(1, t / 0.12) * Math.min(1, Math.max(0, (duration - t) / 0.6));
      const f = chords[ci];
      let sl = 0, sr2 = 0;
      for (let k = 0; k < 3; k++) {
        sl += Math.sin(TWO_PI * f[k] * t) * 0.33 + Math.sin(TWO_PI * f[k] * 1.004 * t + 0.6) * 0.13;
        sr2 += Math.sin(TWO_PI * f[k] * t + 0.8) * 0.33 + Math.sin(TWO_PI * f[k] * 0.997 * t + 1.7) * 0.13;
      }
      sl += Math.sin(TWO_PI * (f[0] / 2) * t) * 0.28;
      sr2 += Math.sin(TWO_PI * (f[0] / 2) * t + 0.3) * 0.28;
      const g = env * global * 0.27;
      L[i] = sl * g; R[i] = sr2 * g;
    }
    return encodeWav(L, R, sr);
  }

  function synthDemoBeat(duration, sr) {
    const n = Math.floor(duration * sr);
    const L = new Float32Array(n), R = new Float32Array(n);
    const TWO_PI = Math.PI * 2;
    const beat = 0.5; // 120 BPM
    let seed = 1234567;
    function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; }
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let s = 0;
      // кик на каждую долю
      const kb = t % beat;
      if (kb < 0.24) {
        const phase = TWO_PI * (46 * kb + 95 * (1 - Math.exp(-28 * kb)) / 28);
        s += Math.sin(phase) * Math.exp(-kb * 15) * 0.85;
      }
      // хэт на каждую восьмую
      const hb = t % 0.25;
      if (hb < 0.035) s += rand() * Math.exp(-hb * 130) * 0.16;
      // снейр на 2 и 4 долю
      const bar = t % (beat * 2);
      if (bar >= beat && bar < beat + 0.15) {
        const sb = bar - beat;
        s += rand() * Math.exp(-sb * 26) * 0.34 + Math.sin(TWO_PI * 185 * sb) * Math.exp(-sb * 30) * 0.16;
      }
      const global = Math.min(1, t / 0.03) * Math.min(1, Math.max(0, (duration - t) / 0.9));
      const v = s * global * 0.8;
      L[i] = v; R[i] = v * 0.94;
    }
    return encodeWav(L, R, sr);
  }

  function makeDemoAsset(name, type, blob, extra) {
    const asset = Object.assign({
      id: U.uid('asset'), name: name, type: type,
      duration: type === 'image' ? 5 : 5, width: 0, height: 0, size: blob.size || 0, mime: blob.type || ''
    }, extra || {});
    const url = URL.createObjectURL(blob);
    registerRuntime(asset, blob, url);
    return asset;
  }

  async function generateDemoProject() {
    const [introBlob, outroBlob] = await Promise.all([drawDemoImage('intro'), drawDemoImage('outro')]);
    const sr = 44100;
    const padBlob = synthDemoPad(7, sr);
    const beatBlob = synthDemoBeat(7, sr);

    const intro = makeDemoAsset('demo_intro.png', 'image', introBlob, { duration: 5, width: 1280, height: 720 });
    const outro = makeDemoAsset('demo_outro.png', 'image', outroBlob, { duration: 5, width: 1280, height: 720 });
    const pad = makeDemoAsset('demo_pad.wav', 'audio', padBlob, { duration: 7 });
    const beat = makeDemoAsset('demo_beat.wav', 'audio', beatBlob, { duration: 7 });

    const p = Vibe.model.createEmptyProject('Демо-ролик');
    p.width = 1280; p.height = 720; p.fps = 30; p.background = '#05060a';
    p.assets = [intro, outro, pad, beat];
    const v1 = p.tracks.find(function (t) { return t.id === 'v1'; });
    const t1 = p.tracks.find(function (t) { return t.id === 't1'; });
    const a1 = p.tracks.find(function (t) { return t.id === 'a1'; });
    const a2 = p.tracks.find(function (t) { return t.id === 'a2'; });

    const cIntro = Vibe.model.newAssetClip(intro, 'v1', 0);
    cIntro.duration = 3.75; cIntro.fadeIn = 0.5; cIntro.fadeOut = 0.35;
    cIntro.keyframes = [
      { time: 0, x: 50, y: 50, scale: 100, opacity: 100 },
      { time: 3.75, x: 50, y: 50, scale: 108, opacity: 100 }
    ];
    const cOutro = Vibe.model.newAssetClip(outro, 'v1', 3.75);
    cOutro.duration = 3.25; cOutro.fadeOut = 0.8;
    cOutro.transition = { type: 'fade', duration: 0.7 };
    cOutro.filters = Object.assign({}, Vibe.model.FILTER_PRESETS.warm.values);
    v1.clips.push(cIntro, cOutro);

    const title = Vibe.model.newTextClip('t1', 0.5);
    title.duration = 2.9;
    title.y = 46;
    title.text = Object.assign({}, title.text, { content: 'VIBECUT', fontSize: 112, fontWeight: 900, anim: 'pop', animDuration: 0.8, color: '#ffffff' });
    const subtitle = Vibe.model.newTextClip('t1', 4.15);
    subtitle.duration = 2.6; subtitle.y = 44;
    subtitle.text = Object.assign({}, subtitle.text, {
      content: 'Монтаж без интернета', fontSize: 58, fontWeight: 800, anim: 'slide-up', animDuration: 0.6,
      color: '#ffffff', bgColor: '#1b0f2e', bgOpacity: 45
    });
    t1.clips.push(title, subtitle);

    const cPad = Vibe.model.newAssetClip(pad, 'a1', 0);
    cPad.duration = 7; cPad.volume = 80; cPad.fadeIn = 0.4; cPad.fadeOut = 1.3;
    a1.clips.push(cPad);
    const cBeat = Vibe.model.newAssetClip(beat, 'a2', 0.25);
    cBeat.duration = 6.4; cBeat.volume = 58; cBeat.fadeIn = 0.2; cBeat.fadeOut = 1.2;
    a2.clips.push(cBeat);

    p.markers = [
      { id: U.uid('mark'), time: 0, label: 'Начало', color: '#a78bfa' },
      { id: U.uid('mark'), time: 3.75, label: 'Смена кадра', color: '#22d3ee' }
    ];
    p.subtitles = [
      { id: U.uid('sub'), start: 0.7, end: 3.4, text: 'Офлайн-видеоредактор в вашем браузере' },
      { id: U.uid('sub'), start: 4.0, end: 6.5, text: 'Импорт → таймлайн → эффекты → экспорт' }
    ];

    // Сохраняем блобы и готовим обложки/звук в фоне
    [intro, outro, pad, beat].forEach(function (a) {
      persistAsset(a.id);
      generateThumb(a);
      if (a.type === 'audio') ensureDecoded(a.id);
    });
    try { await Promise.all([generateThumb(intro), generateThumb(outro)]); } catch (e) { /* noop */ }
    return p;
  }

  Vibe.bus = Vibe.bus || { _h: {}, on: function (evt, fn) { (this._h[evt] = this._h[evt] || []).push(fn); }, emit: function (evt, d) { (this._h[evt] || []).forEach(function (fn) { try { fn(d); } catch (e) { console.warn(e); } }); } };

  Vibe.media = {
    runtime: runtime,
    guessType: guessType, importFile: importFile, persistAsset: persistAsset,
    generateThumb: generateThumb, ensureDecoded: ensureDecoded, computePeaks: computePeaks,
    restoreAsset: restoreAsset, setMissing: setMissing, generateDemoProject: generateDemoProject,
    _internals: { probeVideo: probeVideo, probeAudio: probeAudio, probeImage: probeImage, encodeWav: encodeWav }
  };
})();
