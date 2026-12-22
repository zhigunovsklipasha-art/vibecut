/* VibeCut — модель проекта: константы, фабрики клипов, нормализация и вычисление ключевых кадров */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;

  const RESOLUTIONS = [
    { id: '1280x720', label: 'HD 1280×720 (16:9)', w: 1280, h: 720 },
    { id: '1920x1080', label: 'Full HD 1920×1080 (16:9)', w: 1920, h: 1080 },
    { id: '1080x1920', label: 'Вертикаль 1080×1920 (9:16)', w: 1080, h: 1920 },
    { id: '1080x1080', label: 'Квадрат 1080×1080 (1:1)', w: 1080, h: 1080 },
    { id: '1080x1350', label: 'Портрет 1080×1350 (4:5)', w: 1080, h: 1350 },
    { id: '854x480', label: 'SD 854×480 (16:9)', w: 854, h: 480 }
  ];
  const FPS_OPTIONS = [24, 25, 30, 50, 60];

  const TRANSITIONS = [
    { id: 'none', label: 'Без перехода' },
    { id: 'fade', label: 'Fade — плавное появление' },
    { id: 'slide-left', label: 'Slide — въезд слева' },
    { id: 'slide-right', label: 'Slide — въезд справа' },
    { id: 'slide-up', label: 'Slide — въезд снизу' },
    { id: 'zoom', label: 'Zoom — приближение' },
    { id: 'wipe', label: 'Wipe — шторка слева направо' }
  ];

  const TEXT_ANIMS = [
    { id: 'none', label: 'Без анимации' },
    { id: 'fade', label: 'Fade — проявление' },
    { id: 'slide-up', label: 'Slide up — выезд снизу' },
    { id: 'slide-left', label: 'Slide left — выезд слева' },
    { id: 'pop', label: 'Pop — упругое появление' },
    { id: 'typewriter', label: 'Typewriter — печатная машинка' }
  ];

  const FONTS = [
    { id: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif", label: 'Системный (Segoe UI / Roboto)' },
    { id: "Arial, Helvetica, sans-serif", label: 'Arial' },
    { id: "Verdana, Geneva, sans-serif", label: 'Verdana' },
    { id: "Georgia, 'Times New Roman', serif", label: 'Georgia' },
    { id: "'Times New Roman', Times, serif", label: 'Times New Roman' },
    { id: "'Trebuchet MS', sans-serif", label: 'Trebuchet MS' },
    { id: "'Courier New', Courier, monospace", label: 'Courier New (моно)' },
    { id: "Impact, 'Arial Black', sans-serif", label: 'Impact' },
    { id: "'Comic Sans MS', cursive", label: 'Comic Sans MS' }
  ];

  const FILTER_DEFAULTS = {
    brightness: 100, contrast: 100, saturation: 100, blur: 0,
    grayscale: 0, sepia: 0, hue: 0, vignette: 0
  };

  const FILTER_PRESETS = {
    none: { label: 'Без фильтра', values: { brightness: 100, contrast: 100, saturation: 100, blur: 0, grayscale: 0, sepia: 0, hue: 0, vignette: 0 } },
    bw: { label: 'Ч/Б', values: { brightness: 98, contrast: 112, saturation: 100, blur: 0, grayscale: 100, sepia: 0, hue: 0, vignette: 10 } },
    sepia: { label: 'Сепия', values: { brightness: 104, contrast: 105, saturation: 90, blur: 0, grayscale: 0, sepia: 85, hue: 0, vignette: 15 } },
    cold: { label: 'Холодный тон', values: { brightness: 98, contrast: 106, saturation: 95, blur: 0, grayscale: 0, sepia: 0, hue: -15, vignette: 10 } },
    warm: { label: 'Тёплый тон', values: { brightness: 105, contrast: 102, saturation: 118, blur: 0, grayscale: 0, sepia: 25, hue: 8, vignette: 10 } },
    cinematic: { label: 'Кино', values: { brightness: 94, contrast: 118, saturation: 88, blur: 0, grayscale: 0, sepia: 0, hue: -6, vignette: 55 } },
    dream: { label: 'Мечта (soft)', values: { brightness: 108, contrast: 90, saturation: 115, blur: 2, grayscale: 0, sepia: 12, hue: 0, vignette: 15 } },
    vhs: { label: 'VHS', values: { brightness: 100, contrast: 108, saturation: 125, blur: 0.6, grayscale: 8, sepia: 18, hue: 12, vignette: 35 } },
    dramatic: { label: 'Драма', values: { brightness: 88, contrast: 128, saturation: 82, blur: 0, grayscale: 15, sepia: 0, hue: 0, vignette: 65 } },
    vivid: { label: 'Яркий', values: { brightness: 102, contrast: 110, saturation: 140, blur: 0, grayscale: 0, sepia: 0, hue: 0, vignette: 0 } }
  };

  const DEFAULT_TEXT_STYLE = {
    content: 'Ваш текст',
    fontFamily: FONTS[0].id,
    fontSize: 72,
    fontWeight: 800,
    color: '#ffffff',
    stroke: '#000000',
    strokeWidth: 0,
    bgColor: '#000000',
    bgOpacity: 0,
    align: 'center',
    anim: 'fade',
    animDuration: 0.5
  };

  const DEFAULT_SUBTITLE_STYLE = { fontSize: 48, color: '#ffffff', bgOpacity: 60, bottom: 7 };

  function createDefaultTracks() {
    return [
      { id: 'v1', type: 'video', name: 'Видео 1', height: 62, hidden: false, muted: false, locked: false, clips: [] },
      { id: 'v2', type: 'video', name: 'Оверлей', height: 50, hidden: false, muted: false, locked: false, clips: [] },
      { id: 't1', type: 'text', name: 'Текст', height: 42, hidden: false, muted: false, locked: false, clips: [] },
      { id: 'a1', type: 'audio', name: 'Аудио 1', height: 50, hidden: false, muted: false, locked: false, clips: [] },
      { id: 'a2', type: 'audio', name: 'Аудио 2', height: 50, hidden: false, muted: false, locked: false, clips: [] }
    ];
  }

  function createEmptyProject(name) {
    const now = Date.now();
    return {
      version: 1,
      id: U.uid('proj'),
      name: name || 'Новый проект',
      width: 1280,
      height: 720,
      fps: 30,
      background: '#000000',
      masterVolume: 100,
      assets: [],
      tracks: createDefaultTracks(),
      markers: [],
      subtitles: [],
      subtitleStyle: Object.assign({}, DEFAULT_SUBTITLE_STYLE),
      createdAt: now,
      updatedAt: now
    };
  }

  function defaultClipDuration(asset) {
    if (!asset) return 5;
    if (asset.type === 'image') return 5;
    const d = Number(asset.duration);
    return Number.isFinite(d) && d > 0.15 ? d : 5;
  }

  function baseClipFields() {
    return {
      opacity: 100, x: 50, y: 50, scale: 100, rotation: 0, flipH: false, flipV: false,
      fadeIn: 0, fadeOut: 0,
      transition: { type: 'none', duration: 0.5 },
      keyframes: []
    };
  }

  function newAssetClip(asset, trackId, start) {
    return Object.assign({
      id: U.uid('clip'),
      type: asset.type,
      assetId: asset.id,
      name: asset.name || 'Клип',
      trackId: trackId,
      start: Math.max(0, Number(start) || 0),
      duration: defaultClipDuration(asset),
      in: 0,
      speed: 1,
      volume: 100,
      muted: false,
      fit: 'cover',
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      filters: Object.assign({}, FILTER_DEFAULTS)
    }, baseClipFields());
  }

  function newTextClip(trackId, start) {
    return Object.assign({
      id: U.uid('clip'),
      type: 'text',
      assetId: null,
      name: 'Текст',
      trackId: trackId,
      start: Math.max(0, Number(start) || 0),
      duration: 4,
      text: Object.assign({}, DEFAULT_TEXT_STYLE),
      x: 50, y: 50, scale: 100, rotation: 0,
      opacity: 100, flipH: false, flipV: false,
      fadeIn: 0, fadeOut: 0,
      transition: { type: 'none', duration: 0.5 },
      keyframes: []
    });
  }

  function getAsset(project, assetId) {
    if (!project || !assetId) return null;
    for (const a of project.assets || []) if (a.id === assetId) return a;
    return null;
  }

  function clipTypeForAsset(asset) {
    return asset ? asset.type : 'video';
  }

  /** Можно ли положить клип данного типа на дорожку track. */
  function canPlaceOnTrack(asset, clipType, track) {
    if (!track) return false;
    if (track.type === 'text') return clipType === 'text';
    if (clipType === 'text') return false;
    if (!asset) return false;
    if (track.type === 'video') return asset.type === 'video' || asset.type === 'image';
    if (track.type === 'audio') return asset.type === 'audio' || asset.type === 'video';
    return false;
  }

  function defaultTrackForAsset(project, asset) {
    const wanted = asset.type === 'audio' ? 'audio' : 'video';
    return project.tracks.find(function (t) { return t.type === wanted; }) || project.tracks[0];
  }

  /** Есть ли у клипа звук (для микширования и для волновой формы). */
  function clipHasAudio(clip, track, asset) {
    if (!clip || clip.type === 'text' || clip.muted) return false;
    if (track.muted) return false;
    if (track.type === 'audio') return !!asset && (asset.type === 'audio' || asset.type === 'video');
    if (track.type === 'video') return !!asset && asset.type === 'video';
    return false;
  }

  function evaluateClip(clip, local) {
    const base = {
      x: clip.x == null ? 50 : clip.x,
      y: clip.y == null ? 50 : clip.y,
      scale: clip.scale == null ? 100 : clip.scale,
      opacity: clip.opacity == null ? 100 : clip.opacity
    };
    const kfs = clip.keyframes || [];
    if (!kfs.length) return base;
    if (local <= kfs[0].time) {
      return { x: kfs[0].x, y: kfs[0].y, scale: kfs[0].scale, opacity: kfs[0].opacity };
    }
    const last = kfs[kfs.length - 1];
    if (local >= last.time) {
      return { x: last.x, y: last.y, scale: last.scale, opacity: last.opacity };
    }
    for (let i = 0; i < kfs.length - 1; i++) {
      const a = kfs[i], b = kfs[i + 1];
      if (local >= a.time && local <= b.time) {
        const span = b.time - a.time;
        const t = span > 1e-6 ? (local - a.time) / span : 0;
        return {
          x: U.lerp(a.x, b.x, t), y: U.lerp(a.y, b.y, t),
          scale: U.lerp(a.scale, b.scale, t), opacity: U.lerp(a.opacity, b.opacity, t)
        };
      }
    }
    return { x: last.x, y: last.y, scale: last.scale, opacity: last.opacity };
  }

  function filterValuesEqual(filters, presetValues) {
    for (const k of Object.keys(FILTER_DEFAULTS)) {
      if (Math.abs((filters[k] == null ? FILTER_DEFAULTS[k] : filters[k]) - presetValues[k]) > 0.001) return false;
    }
    return true;
  }

  function matchFilterPreset(filters) {
    const f = Object.assign({}, FILTER_DEFAULTS, filters || {});
    for (const id of Object.keys(FILTER_PRESETS)) {
      if (id === 'none') continue;
      if (filterValuesEqual(f, FILTER_PRESETS[id].values)) return id;
    }
    if (filterValuesEqual(f, FILTER_PRESETS.none.values)) return 'none';
    return 'custom';
  }

  function normalizeClip(raw, track) {
    if (!raw || typeof raw !== 'object') return null;
    const isText = raw.type === 'text' || (track && track.type === 'text' && !raw.assetId);
    if (isText) {
      const base = newTextClip(raw.trackId || (track && track.id) || 't1', raw.start);
      base.text = Object.assign({}, DEFAULT_TEXT_STYLE, raw.text || {});
      const merged = Object.assign(base, raw, {
        type: 'text', assetId: null,
        transition: Object.assign({ type: 'none', duration: 0.5 }, raw.transition || {}),
        keyframes: Array.isArray(raw.keyframes) ? raw.keyframes.filter(isValidKeyframe).map(cleanKeyframe) : []
      });
      merged.text = Object.assign({}, DEFAULT_TEXT_STYLE, raw.text || {});
      merged.duration = Math.max(0.1, Number(merged.duration) || 4);
      merged.start = Math.max(0, Number(merged.start) || 0);
      merged.volume = 0;
      return merged;
    }
    const type = raw.type || (raw.assetId ? 'video' : 'video');
    const base = {
      id: raw.id || U.uid('clip'), type: type, assetId: raw.assetId || null,
      name: raw.name || 'Клип', trackId: raw.trackId || (track && track.id) || 'v1',
      start: Math.max(0, Number(raw.start) || 0), duration: Math.max(0.1, Number(raw.duration) || 5),
      in: Math.max(0, Number(raw.in) || 0), speed: U.clamp(Number(raw.speed) || 1, 0.1, 8),
      volume: U.clamp(Number(raw.volume == null ? 100 : raw.volume), 0, 200), muted: !!raw.muted,
      fit: raw.fit || 'cover'
    };
    const merged = Object.assign(baseClipFields(), base, raw, {
      crop: Object.assign({ top: 0, right: 0, bottom: 0, left: 0 }, raw.crop || {}),
      filters: Object.assign({}, FILTER_DEFAULTS, raw.filters || {}),
      transition: Object.assign({ type: 'none', duration: 0.5 }, raw.transition || {}),
      keyframes: Array.isArray(raw.keyframes) ? raw.keyframes.filter(isValidKeyframe).map(cleanKeyframe) : []
    });
    merged.speed = U.clamp(Number(merged.speed) || 1, 0.1, 8);
    merged.duration = Math.max(0.1, Number(merged.duration) || 5);
    merged.start = Math.max(0, Number(merged.start) || 0);
    return merged;
  }

  function isValidKeyframe(k) {
    return k && typeof k === 'object' && Number.isFinite(Number(k.time));
  }

  function cleanKeyframe(k) {
    return {
      time: Math.max(0, Number(k.time) || 0),
      x: Number.isFinite(Number(k.x)) ? Number(k.x) : 50,
      y: Number.isFinite(Number(k.y)) ? Number(k.y) : 50,
      scale: Number.isFinite(Number(k.scale)) ? Number(k.scale) : 100,
      opacity: Number.isFinite(Number(k.opacity)) ? Number(k.opacity) : 100
    };
  }

  function normalizeProject(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Файл проекта повреждён');
    const p = createEmptyProject(typeof raw.name === 'string' ? raw.name : 'Проект');
    p.id = raw.id || p.id;
    p.width = Math.max(64, Math.round(Number(raw.width) || 1280));
    p.height = Math.max(64, Math.round(Number(raw.height) || 720));
    p.fps = U.clamp(Math.round(Number(raw.fps) || 30), 1, 120);
    p.background = typeof raw.background === 'string' ? raw.background : '#000000';
    p.masterVolume = U.clamp(Number(raw.masterVolume == null ? 100 : raw.masterVolume), 0, 200);
    p.assets = Array.isArray(raw.assets) ? raw.assets.filter(function (a) { return a && a.id; }).map(function (a) {
      return {
        id: a.id, name: a.name || 'Файл', type: a.type === 'audio' || a.type === 'image' ? a.type : 'video',
        duration: Math.max(0.05, Number(a.duration) || 5), width: Number(a.width) || 0, height: Number(a.height) || 0,
        size: Number(a.size) || 0, mime: a.mime || ''
      };
    }) : [];
    const defaults = createDefaultTracks();
    if (Array.isArray(raw.tracks) && raw.tracks.length) {
      p.tracks = raw.tracks.filter(function (t) { return t && t.id; }).map(function (t, i) {
        const def = defaults.find(function (d) { return d.id === t.id; }) || defaults[Math.min(i, defaults.length - 1)];
        const type = t.type === 'audio' || t.type === 'text' || t.type === 'video' ? t.type : def.type;
        const track = {
          id: t.id, type: type, name: t.name || def.name, height: Number(t.height) || def.height,
          hidden: !!t.hidden, muted: !!t.muted, locked: !!t.locked, clips: []
        };
        (Array.isArray(t.clips) ? t.clips : []).forEach(function (c) {
          const clip = normalizeClip(c, track);
          if (clip) { clip.trackId = track.id; track.clips.push(clip); }
        });
        track.clips.sort(function (a, b) { return a.start - b.start; });
        return track;
      });
      if (!p.tracks.some(function (t) { return t.type === 'text'; })) p.tracks.push(defaults[2]);
      if (!p.tracks.some(function (t) { return t.type === 'video'; })) p.tracks.unshift(defaults[0]);
    }
    p.markers = Array.isArray(raw.markers) ? raw.markers.filter(function (m) { return m && Number.isFinite(Number(m.time)); }).map(function (m) {
      return { id: m.id || U.uid('mark'), time: Math.max(0, Number(m.time)), label: String(m.label || 'Метка'), color: m.color || '#ffb454' };
    }) : [];
    p.subtitles = Array.isArray(raw.subtitles) ? raw.subtitles.map(function (c) {
      return { id: c.id || U.uid('sub'), start: Math.max(0, Number(c.start) || 0), end: Math.max(0, Number(c.end) || 0), text: String(c.text || '') };
    }).filter(function (c) { return c.end > c.start; }) : [];
    p.subtitleStyle = Object.assign({}, DEFAULT_SUBTITLE_STYLE, raw.subtitleStyle || {});
    p.createdAt = Number(raw.createdAt) || p.createdAt;
    p.updatedAt = Number(raw.updatedAt) || p.updatedAt;
    return p;
  }

  Vibe.model = {
    RESOLUTIONS: RESOLUTIONS, FPS_OPTIONS: FPS_OPTIONS, TRANSITIONS: TRANSITIONS, TEXT_ANIMS: TEXT_ANIMS,
    FONTS: FONTS, FILTER_DEFAULTS: FILTER_DEFAULTS, FILTER_PRESETS: FILTER_PRESETS,
    DEFAULT_TEXT_STYLE: DEFAULT_TEXT_STYLE, DEFAULT_SUBTITLE_STYLE: DEFAULT_SUBTITLE_STYLE,
    createDefaultTracks: createDefaultTracks, createEmptyProject: createEmptyProject,
    defaultClipDuration: defaultClipDuration, newAssetClip: newAssetClip, newTextClip: newTextClip,
    getAsset: getAsset, clipTypeForAsset: clipTypeForAsset, canPlaceOnTrack: canPlaceOnTrack,
    defaultTrackForAsset: defaultTrackForAsset, clipHasAudio: clipHasAudio, evaluateClip: evaluateClip,
    matchFilterPreset: matchFilterPreset, normalizeProject: normalizeProject, normalizeClip: normalizeClip
  };
})();
