/* VibeCut — инспектор: свойства проекта, клипа, текста, фильтров, ключевых кадров */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;
  const M = Vibe.model;
  const esc = U.escapeHtml;
  const icon = Vibe.icon;

  function num(v, digits) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    const f = Math.pow(10, digits == null ? 2 : digits);
    return Math.round(n * f) / f;
  }

  function rangeControl(label, path, value, o) {
    o = o || {};
    const min = o.min == null ? 0 : o.min, max = o.max == null ? 100 : o.max, step = o.step == null ? 1 : o.step;
    const unit = o.unit ? '<span class="unit">' + esc(o.unit) + '</span>' : '';
    const val = num(value, 3);
    const attrs = 'min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '" data-bind="' + path + '" data-label="' + esc(label) + '"';
    return '<div class="field">' +
      '<div class="field-label">' + esc(label) + '</div>' +
      '<div class="ctl ctl-range">' +
        '<input type="range" ' + attrs + '>' +
        '<input type="number" class="num" ' + attrs + '>' + unit +
      '</div></div>';
  }

  function numberControl(label, path, value, o) {
    o = o || {};
    const attrs = 'min="' + (o.min == null ? 0 : o.min) + '" max="' + (o.max == null ? 100 : o.max) + '" step="' + (o.step == null ? 1 : o.step) + '" value="' + num(value, 3) + '" data-bind="' + path + '" data-label="' + esc(label) + '"';
    const unit = o.unit ? '<span class="unit">' + esc(o.unit) + '</span>' : '';
    return '<div class="field"><label class="field-label">' + esc(label) + '</label>' +
      '<div class="ctl ctl-number"><input type="number" class="num wide" ' + attrs + '>' + unit + '</div></div>';
  }

  function selectControl(label, path, value, options, o) {
    o = o || {};
    const dtn = o.number ? ' data-type="number"' : '';
    const opts = options.map(function (op) {
      const sv = String(op.v);
      return '<option value="' + esc(sv) + '"' + (sv === String(value) ? ' selected' : '') + '>' + esc(op.l) + '</option>';
    }).join('');
    return '<div class="field"><label class="field-label">' + esc(label) + '</label>' +
      '<select data-bind="' + path + '" data-label="' + esc(label) + '"' + dtn + '>' + opts + '</select></div>';
  }

  function colorControl(label, path, value) {
    const v = /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? value : '#ffffff';
    return '<div class="field"><div class="field-label">' + esc(label) + '</div>' +
      '<div class="ctl ctl-color"><input type="color" data-bind="' + path + '" data-label="' + esc(label) + '" value="' + v + '">' +
      '<code data-mirror="' + path + '">' + esc(v) + '</code></div></div>';
  }

  function checkControl(label, path, checked) {
    return '<label class="check"><input type="checkbox" data-bind="' + path + '" data-label="' + esc(label) + '"' + (checked ? ' checked' : '') + '><span>' + esc(label) + '</span></label>';
  }

  function textControl(label, path, value, o) {
    o = o || {};
    const attrs = 'data-bind="' + path + '" data-label="' + esc(label) + '"' + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '');
    const input = o.multiline
      ? '<textarea rows="' + (o.rows || 3) + '" ' + attrs + '>' + esc(value == null ? '' : value) + '</textarea>'
      : '<input type="text" ' + attrs + ' value="' + esc(value == null ? '' : value) + '">';
    return '<div class="field field-col"><label class="field-label">' + esc(label) + '</label>' + input + '</div>';
  }

  function section(title, body, o) {
    o = o || {};
    return '<div class="insp-section' + (o.cls ? ' ' + o.cls : '') + '">' +
      '<div class="insp-section-head">' + (o.icon ? icon(o.icon, 14) : '') + '<span>' + esc(title) + '</span></div>' +
      '<div class="insp-section-body">' + body + '</div></div>';
  }

  class Inspector {
    constructor(opts) {
      this.store = opts.store;
      this.state = opts.state;
      this.els = opts.els;
      this.callbacks = opts.callbacks || {};
      this.store.on('selection', () => this.render());
      this.store.on('project', (d) => {
        if (d && d.source === 'inspector') return;
        this.render();
      });
    }

    render() {
      const ids = this.store.selectedClipIds;
      let f = null;
      if (ids.length === 1) f = this.store.findClip(ids[0]);
      if (f) {
        this._renderClip(f.clip, f.track);
      } else if (ids.length > 1) {
        this._renderMulti(ids);
      } else {
        this._renderProject();
      }
    }

    _toast(msg, type) { if (this.callbacks.onToast) this.callbacks.onToast(msg, type); else Vibe.toast(msg, type); }

    /* ==================== Проект ==================== */
    _renderProject() {
      const p = this.store.project;
      const total = U.projectDuration(p);
      const clipCount = p.tracks.reduce(function (s, t) { return s + t.clips.length; }, 0);
      this.els.title.textContent = 'Проект';
      this.els.sub.textContent = total > 0 ? U.fmtTime(total) : '';
      const curRes = p.width + ':' + p.height;
      const resList = M.RESOLUTIONS.slice();
      let resExists = resList.some(function (r) { return r.w === p.width && r.h === p.height; });
      const resOptions = (resExists ? '' : '<option value="' + curRes + '" selected>Текущее ' + p.width + '×' + p.height + '</option>') +
        resList.map(function (r) {
          return '<option value="' + r.w + ':' + r.h + '"' + (r.w === p.width && r.h === p.height ? ' selected' : '') + '>' + esc(r.label) + '</option>';
        }).join('');
      const fpsOptions = M.FPS_OPTIONS.slice();
      if (fpsOptions.indexOf(p.fps) < 0) fpsOptions.push(p.fps);
      fpsOptions.sort(function (a, b) { return a - b; });

      const html =
        section('Параметры проекта',
          textControl('Название', 'name', p.name) +
          '<div class="field"><label class="field-label">Разрешение и формат</label><select data-action-select="project-res">' + resOptions + '</select></div>' +
          selectControl('Частота кадров', 'fps', p.fps, fpsOptions.map(function (v) { return { v: v, l: v + ' fps' }; }), { number: true }) +
          colorControl('Цвет фона', 'background', p.background) +
          rangeControl('Общая громкость', 'masterVolume', p.masterVolume, { min: 0, max: 200, step: 1, unit: '%' }),
          { icon: 'settings' }) +
        section('Статистика',
          '<div class="stat-grid">' +
            '<div class="stat"><b>' + U.fmtTime(total) + '</b><span>длительность</span></div>' +
            '<div class="stat"><b>' + clipCount + '</b><span>клипов</span></div>' +
            '<div class="stat"><b>' + p.assets.length + '</b><span>медиа</span></div>' +
            '<div class="stat"><b>' + p.tracks.length + '</b><span>дорожек</span></div>' +
          '</div>', { icon: 'info' }) +
        section('Метки на таймлайне',
          (p.markers.length
            ? '<div class="marker-list">' + p.markers.map(function (m) {
                return '<div class="marker-row"><span class="marker-dot" style="background:' + esc(m.color || '#ffb454') + '"></span>' +
                  '<span class="marker-name">' + esc(m.label) + '</span><code>' + U.fmtTime(m.time) + '</code>' +
                  '<button type="button" class="icon-btn tiny danger" data-action="marker-del" data-id="' + m.id + '" title="Удалить метку">' + icon('trash', 13) + '</button></div>';
              }).join('') + '</div>'
            : '<p class="hint">Меток пока нет. Поставьте курсор на таймлайне и нажмите «Метка» (M).</p>') +
          '<button type="button" class="btn small ghost full" data-action="marker-add">' + icon('flag', 14) + ' Добавить метку (M)</button>',
          { icon: 'flag' }) +
        '<p class="hint hint-center">Выберите клип на таймлайне, чтобы настроить его свойства. ' +
        'Пустое место на таймлайне снимает выделение.</p>';

      this.els.body.innerHTML = html;
      this._bindEvents(this.els.body, { isProject: true });
    }

    /* ==================== Несколько клипов ==================== */
    _renderMulti(ids) {
      this.els.title.textContent = 'Выбрано клипов: ' + ids.length;
      this.els.sub.textContent = '';
      const body =
        '<div class="insp-empty">' +
          '<span class="ic">' + icon('layers', 26) + '</span>' +
          '<strong>Групповое выделение</strong>' +
          '<p>Для нескольких клипов доступны общие операции. Тонкая настройка — по одному клипу.</p>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn small ghost" data-action="multi-duplicate">' + icon('copy', 14) + ' Дублировать</button>' +
          '<button type="button" class="btn small ghost" data-action="multi-ripple">' + icon('ripple', 14) + ' Ripple delete</button>' +
          '<button type="button" class="btn small danger-ghost" data-action="multi-delete">' + icon('trash', 14) + ' Удалить</button>' +
        '</div>' +
        '<p class="hint">Shift + клик по клипу добавляет или убирает его из выделения. Перетаскивание и обрезка работают с одним клипом за раз.</p>';
      this.els.body.innerHTML = body;
      this._bindEvents(this.els.body, { isProject: true });
    }

    /* ==================== Клип ==================== */
    _renderClip(clip, track) {
      const p = this.store.project;
      const isText = clip.type === 'text';
      const asset = clip.assetId ? M.getAsset(p, clip.assetId) : null;
      const isAudioLane = track.type === 'audio';
      const audioOnly = !isText && (isAudioLane || (asset && asset.type === 'audio'));
      const editable = !track.locked;

      const typeName = isText ? 'Текст' : (asset ? U.typeLabel(asset.type) : 'Клип');
      this.els.title.textContent = isText ? 'Текстовый клип' : (audioOnly ? 'Аудиоклип' : typeName);
      this.els.sub.textContent = track.name + (track.locked ? ' · 🔒' : '');

      const parts = [];
      if (isText) parts.push(this._textSections(clip, p));
      else if (audioOnly) parts.push(this._audioSections(clip, track, asset));
      else parts.push(this._mediaSections(clip, track, asset));
      parts.push(this._keyframeSection(clip, audioOnly));
      let html = parts.join('');
      if (!editable) html = '<div class="lock-banner">' + icon('lock', 14) + ' Дорожка заблокирована — снимите замок в заголовке дорожки, чтобы редактировать клипы.</div>' + html;
      this.els.body.innerHTML = html;
      if (!editable) this.els.body.querySelectorAll('input, select, textarea, button[data-action="kf-add"], button[data-action="kf-del"], button[data-action="kf-clear"]').forEach(function (el) { el.disabled = true; });
      this._bindEvents(this.els.body, { isProject: false, clipId: clip.id, trackId: track.id });
    }

    _timingSection(clip, asset, isText) {
      const speed = Math.max(0.01, Number(clip.speed) || 1);
      const hasSource = !isText && asset && asset.type !== 'image';
      let maxDur = 36000;
      if (hasSource) maxDur = Math.max(0.1, (asset.duration - (clip.in || 0)) / speed);
      let inMax = 0;
      if (hasSource) inMax = Math.max(0, asset.duration - clip.duration * speed);
      return section('Тайминг' + (hasSource ? ' и скорость' : ''),
        '<div class="readonly-row"><span>Старт на таймлайне</span><code>' + U.fmtTime(clip.start) + '</code></div>' +
        numberControl('Длительность', 'duration', clip.duration, { min: 0.1, max: num(maxDur, 3), step: 0.05, unit: 'с' }) +
        (hasSource ? rangeControl('Скорость', 'speed', speed, { min: 0.25, max: 4, step: 0.05, unit: '×' }) : '') +
        (hasSource ? numberControl('Смещение в источнике (in)', 'in', clip.in || 0, { min: 0, max: num(inMax, 3), step: 0.05, unit: 'с' }) : '') +
        (hasSource ? '<p class="hint">При изменении скорости длительность пересчитывается так, чтобы сохранить исходный фрагмент. Ripple / разрезание — на таймлайне.</p>' : ''),
        { icon: 'info' });
    }

    _textSections(clip, p) {
      const speed = 1;
      const fonts = M.FONTS.map(function (f) { return { v: f.id, l: f.label }; });
      const weights = [400, 500, 600, 700, 800, 900].map(function (w) { return { v: w, l: String(w) }; });
      const aligns = [{ v: 'left', l: 'По левому краю' }, { v: 'center', l: 'По центру' }, { v: 'right', l: 'По правому краю' }];
      const anims = M.TEXT_ANIMS.map(function (a) { return { v: a.id, l: a.label }; });
      const textSection = section('Текст',
        textControl('Содержимое', 'text.content', clip.text.content, { multiline: true, rows: 3, placeholder: 'Введите текст…' }) +
        selectControl('Шрифт', 'text.fontFamily', clip.text.fontFamily, fonts) +
        rangeControl('Размер шрифта', 'text.fontSize', clip.text.fontSize, { min: 12, max: 240, step: 1, unit: 'px' }) +
        selectControl('Насыщенность', 'text.fontWeight', clip.text.fontWeight, weights, { number: true }) +
        selectControl('Выравнивание', 'text.align', clip.text.align, aligns) +
        colorControl('Цвет текста', 'text.color', clip.text.color) +
        colorControl('Цвет обводки', 'text.stroke', clip.text.stroke) +
        rangeControl('Толщина обводки', 'text.strokeWidth', clip.text.strokeWidth, { min: 0, max: 16, step: 0.5, unit: 'px' }) +
        colorControl('Цвет подложки', 'text.bgColor', clip.text.bgColor) +
        rangeControl('Прозрачность подложки', 'text.bgOpacity', clip.text.bgOpacity, { min: 0, max: 100, step: 1, unit: '%' }) +
        selectControl('Анимация появления', 'text.anim', clip.text.anim, anims) +
        rangeControl('Длительность анимации', 'text.animDuration', clip.text.animDuration, { min: 0.05, max: 3, step: 0.05, unit: 'с' }),
        { icon: 'type' });
      const posSection = section('Расположение',
        rangeControl('Позиция X', 'x', clip.x, { min: 0, max: 100, step: 0.5, unit: '%' }) +
        rangeControl('Позиция Y', 'y', clip.y, { min: 0, max: 100, step: 0.5, unit: '%' }) +
        rangeControl('Масштаб', 'scale', clip.scale, { min: 10, max: 300, step: 1, unit: '%' }) +
        rangeControl('Поворот', 'rotation', clip.rotation, { min: -180, max: 180, step: 1, unit: '°' }),
        { icon: 'layers' });
      return textSection + posSection + this._timingSection(clip, null, true);
    }

    _audioSections(clip, track, asset) {
      const hasSource = asset && asset.type !== 'image';
      const audioSec = section('Звук',
        rangeControl('Громкость', 'volume', clip.volume, { min: 0, max: 200, step: 1, unit: '%' }) +
        checkControl('Заглушить клип', 'muted', clip.muted) +
        rangeControl('Fade in', 'fadeIn', clip.fadeIn || 0, { min: 0, max: Math.min(clip.duration, 30), step: 0.05, unit: 'с' }) +
        rangeControl('Fade out', 'fadeOut', clip.fadeOut || 0, { min: 0, max: Math.min(clip.duration, 30), step: 0.05, unit: 'с' }) +
        '<p class="hint">Звук микшируется через Web Audio: громкость, плавные фейды и скорость применяются при воспроизведении и экспорте. Если файл не декодируется браузером, прозвучит только тишина.</p>',
        { icon: 'volume-2' });
      return this._timingSection(clip, asset, false) + audioSec;
    }

    _mediaSections(clip, track, asset) {
      const p = this.store.project;
      // Тайминг
      const timing = this._timingSection(clip, asset, false);
      // Кадр и положение
      const crop = clip.crop || { top: 0, right: 0, bottom: 0, left: 0 };
      const frame = section('Кадр и положение',
        selectControl('Вписывание в кадр', 'fit', clip.fit || 'cover', [
          { v: 'cover', l: 'Заполнить (cover, с обрезкой краёв)' },
          { v: 'contain', l: 'Вместить (contain, с полями)' },
          { v: 'stretch', l: 'Растянуть на весь кадр' }
        ]) +
        rangeControl('Масштаб', 'scale', clip.scale, { min: 10, max: 300, step: 1, unit: '%' }) +
        rangeControl('Позиция X', 'x', clip.x, { min: 0, max: 100, step: 0.5, unit: '%' }) +
        rangeControl('Позиция Y', 'y', clip.y, { min: 0, max: 100, step: 0.5, unit: '%' }) +
        rangeControl('Поворот', 'rotation', clip.rotation || 0, { min: -180, max: 180, step: 1, unit: '°' }) +
        '<div class="check-row">' + checkControl('Отразить по горизонтали', 'flipH', clip.flipH) + checkControl('Отразить по вертикали', 'flipV', clip.flipV) + '</div>' +
        '<details class="subgroup"><summary>Кадрирование (кроп), %</summary><div class="subgroup-body">' +
          rangeControl('Сверху', 'crop.top', crop.top, { min: 0, max: 45, step: 1, unit: '%' }) +
          rangeControl('Снизу', 'crop.bottom', crop.bottom, { min: 0, max: 45, step: 1, unit: '%' }) +
          rangeControl('Слева', 'crop.left', crop.left, { min: 0, max: 45, step: 1, unit: '%' }) +
          rangeControl('Справа', 'crop.right', crop.right, { min: 0, max: 45, step: 1, unit: '%' }) +
        '</div></details>',
        { icon: 'image' });

      // Фильтры
      const f = Object.assign({}, M.FILTER_DEFAULTS, clip.filters || {});
      const preset = M.matchFilterPreset(f);
      const presetOpts = Object.keys(M.FILTER_PRESETS).map(function (id) {
        return '<option value="' + id + '"' + (id === preset ? ' selected' : '') + '>' + esc(M.FILTER_PRESETS[id].label) + '</option>';
      }).join('') + '<option value="custom"' + (preset === 'custom' ? ' selected' : '') + '>Пользовательский</option>';
      const filters = section('Фильтры и цвет',
        '<div class="field"><label class="field-label">Пресет</label><select data-action-select="filter-preset">' + presetOpts + '</select></div>' +
        rangeControl('Яркость', 'filters.brightness', f.brightness, { min: 0, max: 200, step: 1, unit: '%' }) +
        rangeControl('Контраст', 'filters.contrast', f.contrast, { min: 0, max: 200, step: 1, unit: '%' }) +
        rangeControl('Насыщенность', 'filters.saturation', f.saturation, { min: 0, max: 200, step: 1, unit: '%' }) +
        rangeControl('Размытие', 'filters.blur', f.blur, { min: 0, max: 20, step: 0.1, unit: 'px' }) +
        rangeControl('Ч/Б', 'filters.grayscale', f.grayscale, { min: 0, max: 100, step: 1, unit: '%' }) +
        rangeControl('Сепия', 'filters.sepia', f.sepia, { min: 0, max: 100, step: 1, unit: '%' }) +
        rangeControl('Оттенок (hue)', 'filters.hue', f.hue, { min: -180, max: 180, step: 1, unit: '°' }) +
        rangeControl('Виньетка', 'filters.vignette', f.vignette, { min: 0, max: 100, step: 1, unit: '%' }),
        { icon: 'palette' });

      // Переход и фейды
      const tr = clip.transition || { type: 'none', duration: 0.5 };
      const trOptions = M.TRANSITIONS.map(function (t) { return { v: t.id, l: t.label }; });
      const transition = section('Появление и переход',
        selectControl('Переход на входе', 'transition.type', tr.type, trOptions) +
        rangeControl('Длительность перехода', 'transition.duration', tr.duration, { min: 0.1, max: 5, step: 0.1, unit: 'с' }) +
        rangeControl('Fade in', 'fadeIn', clip.fadeIn || 0, { min: 0, max: Math.min(Math.max(clip.duration, 0.1), 30), step: 0.05, unit: 'с' }) +
        rangeControl('Fade out', 'fadeOut', clip.fadeOut || 0, { min: 0, max: Math.min(Math.max(clip.duration, 0.1), 30), step: 0.05, unit: 'с' }) +
        '<p class="hint">Переход действует в начале клипа (fade / slide / zoom / wipe). Для видео fade влияет и на картинку, и на звук.</p>',
        { icon: 'sparkles' });

      let sound = '';
      if (asset && asset.type === 'video') {
        sound = section('Звук',
          rangeControl('Громкость', 'volume', clip.volume, { min: 0, max: 200, step: 1, unit: '%' }) +
          checkControl('Заглушить звук клипа', 'muted', clip.muted),
          { icon: 'volume-2' });
      }
      return timing + frame + filters + transition + sound;
    }

    _keyframeSection(clip, audioOnly) {
      const kfs = clip.keyframes || [];
      const addLabel = kfs.length ? 'Добавить / обновить ключевой кадр' : 'Добавить ключевой кадр';
      let html = '';
      if (!audioOnly) {
        html += '<div class="field"><div class="field-label">Базовая прозрачность</div><div class="ctl ctl-range">' +
          '<input type="range" min="0" max="100" step="1" value="' + num(clip.opacity, 2) + '" data-bind="opacity" data-label="Прозрачность">' +
          '<input type="number" class="num" min="0" max="100" step="1" value="' + num(clip.opacity, 2) + '" data-bind="opacity" data-label="Прозрачность"><span class="unit">%</span>' +
          '</div></div>';
      }
      html += '<p class="hint">Ключевые кадры анимируют масштаб, позицию X/Y и прозрачность. Когда они есть, базовые значения этих параметров заменяются интерполяцией между кадрами.</p>';
      html += '<div class="kf-list">' + kfs.map(function (k, i) {
        return '<div class="kf-row"><span class="kf-idx">◆</span><span class="kf-time">' + U.fmtTime(k.time) + '</span>' +
          '<span class="kf-vals">S ' + Math.round(k.scale) + '% · X ' + Math.round(k.x) + ' · Y ' + Math.round(k.y) + ' · O ' + Math.round(k.opacity) + '%</span>' +
          '<button type="button" class="icon-btn tiny danger" data-action="kf-del" data-index="' + i + '" title="Удалить ключевой кадр">' + icon('trash', 13) + '</button></div>';
      }).join('') + '</div>';
      if (!kfs.length) html += '<p class="hint hint-empty">Ключевых кадров нет. Поставьте курсор внутрь клипа на таймлайне и нажмите кнопку ниже.</p>';
      html += '<div class="btn-row">' +
        '<button type="button" class="btn small primary-ghost" data-action="kf-add">' + icon('plus', 14) + ' ' + addLabel + '</button>' +
        (kfs.length ? '<button type="button" class="btn small ghost danger-ghost" data-action="kf-clear">Очистить</button>' : '') +
        '</div>';
      return section('Ключевые кадры (Ken Burns)', html, { icon: 'key' });
    }

    /* ==================== Применение значений ==================== */
    _applyBound(el, target, track, project) {
      const path = el.dataset.bind;
      let val;
      if (el.type === 'checkbox') val = el.checked;
      else if (el.type === 'range' || el.type === 'number' || el.dataset.type === 'number') {
        val = parseFloat(el.value);
        if (!Number.isFinite(val)) return null;
        const min = el.min !== '' && el.min != null && Number.isFinite(parseFloat(el.min)) ? parseFloat(el.min) : -Infinity;
        const max = el.max !== '' && el.max != null && Number.isFinite(parseFloat(el.max)) ? parseFloat(el.max) : Infinity;
        val = U.clamp(val, min, max);
      } else val = el.value;

      if (!track) return this._applyProject(project, path, val);
      return this._applyClip(target, path, val, project, el);
    }

    _applyProject(project, path, val) {
      switch (path) {
        case 'name': project.name = String(val); return val;
        case 'fps': val = Math.round(U.clamp(val, 1, 120)); project.fps = val; return val;
        case 'masterVolume': val = U.clamp(val, 0, 200); project.masterVolume = val; return val;
        case 'background': project.background = String(val); return val;
        default: U.setPath(project, path, val); return val;
      }
    }

    _applyClip(clip, path, val, project, el) {
      const asset = clip.assetId ? M.getAsset(project, clip.assetId) : null;
      const isText = clip.type === 'text';
      const speed = Math.max(0.01, Number(clip.speed) || 1);
      const hasSource = !isText && asset && asset.type !== 'image';

      switch (path) {
        case 'duration': {
          let max = 36000;
          if (hasSource) max = Math.max(0.1, (asset.duration - (clip.in || 0)) / speed);
          val = U.clamp(val, 0.1, Math.min(max, 36000));
          const old = clip.duration;
          clip.duration = val;
          if (old > 0.001 && (clip.keyframes || []).length) {
            const k = val / old;
            clip.keyframes.forEach(function (kf) { kf.time = U.clamp(kf.time * k, 0, val); });
          }
          clip.fadeIn = Math.min(clip.fadeIn || 0, clip.duration);
          clip.fadeOut = Math.min(clip.fadeOut || 0, clip.duration);
          return val;
        }
        case 'in': {
          if (!hasSource) return null;
          const max = Math.max(0, asset.duration - clip.duration * speed);
          val = U.clamp(val, 0, max);
          clip.in = val;
          return val;
        }
        case 'speed': {
          if (!hasSource) return null;
          val = U.clamp(val, 0.25, 4);
          const oldSpeed = speed, oldDur = clip.duration;
          let newDur = (oldDur * oldSpeed) / val;
          const maxDur = (asset.duration - (clip.in || 0)) / val;
          if (newDur > maxDur) newDur = maxDur;
          newDur = Math.max(0.1, newDur);
          clip.speed = val;
          clip.duration = newDur;
          if (oldDur > 0.001 && (clip.keyframes || []).length) {
            const k = newDur / oldDur;
            clip.keyframes.forEach(function (kf) { kf.time = U.clamp(kf.time * k, 0, newDur); });
          }
          clip.fadeIn = Math.min(clip.fadeIn || 0, clip.duration);
          clip.fadeOut = Math.min(clip.fadeOut || 0, clip.duration);
          return val;
        }
        case 'fadeIn': val = U.clamp(val, 0, clip.duration); clip.fadeIn = val; return val;
        case 'fadeOut': val = U.clamp(val, 0, clip.duration); clip.fadeOut = val; return val;
        case 'transition.duration': val = U.clamp(val, 0.1, Math.min(10, Math.max(0.1, clip.duration))); clip.transition = clip.transition || {}; clip.transition.duration = val; return val;
        case 'opacity': val = U.clamp(val, 0, 100); clip.opacity = val; return val;
        case 'scale': val = U.clamp(val, 10, 300); clip.scale = val; return val;
        case 'x': val = U.clamp(val, 0, 100); clip.x = val; return val;
        case 'y': val = U.clamp(val, 0, 100); clip.y = val; return val;
        case 'rotation': clip.rotation = val; return val;
        case 'volume': val = U.clamp(val, 0, 200); clip.volume = val; return val;
        case 'text.fontSize': val = U.clamp(val, 10, 320); clip.text.fontSize = val; return val;
        case 'text.strokeWidth': val = U.clamp(val, 0, 20); clip.text.strokeWidth = val; return val;
        case 'text.animDuration': val = U.clamp(val, 0.05, 5); clip.text.animDuration = val; return val;
        case 'text.bgOpacity': val = U.clamp(val, 0, 100); clip.text.bgOpacity = val; return val;
        case 'crop.top': case 'crop.bottom': case 'crop.left': case 'crop.right': {
          val = U.clamp(val, 0, 45);
          clip.crop = clip.crop || { top: 0, right: 0, bottom: 0, left: 0 };
          clip.crop[path.split('.')[1]] = val;
          return val;
        }
        default:
          U.setPath(clip, path, val);
          return val;
      }
    }

    _sync(path, val, srcEl) {
      this.els.body.querySelectorAll('[data-bind]').forEach(function (inp) {
        if (inp === srcEl || inp.dataset.bind !== path) return;
        if (inp.type === 'checkbox') inp.checked = !!val;
        else if (inp.value !== String(val)) inp.value = val;
      });
      this.els.body.querySelectorAll('[data-mirror]').forEach(function (el) {
        if (el.dataset.mirror === path) el.textContent = String(val);
      });
    }

    _bindEvents(root, info) {
      const self = this;
      root.querySelectorAll('[data-bind]').forEach(function (el) {
        const path = el.dataset.bind;
        const label = el.dataset.label || 'Изменение свойства';
        // защита от двойной привязки
        if (el._vcBound) return;
        el._vcBound = true;
        el.addEventListener('input', function () {
          if (el.disabled) return;
          let applied = null;
          self.store.live('inspector', function (proj) {
            if (info.isProject) {
              applied = self._applyBound(el, proj, null, proj);
            } else {
              const f = self.store.findClipIn(proj, info.clipId);
              if (!f || f.track.locked) return;
              applied = self._applyBound(el, f.clip, f.track, proj);
            }
          });
          if (applied === null || applied === undefined) return;
          el._lastApplied = applied;
          self._sync(path, applied, el);
        });
        el.addEventListener('change', function () {
          if (el.disabled) return;
          if (el._lastApplied != null && (el.type === 'range' || el.type === 'number' || el.dataset.type === 'number')) el.value = el._lastApplied;
          self.store.endLive(label, 'inspector');
        });
      });
      root.querySelectorAll('[data-action]').forEach(function (btn) {
        if (btn._vcBound) return;
        btn._vcBound = true;
        btn.addEventListener('click', function () { self._handleAction(btn.dataset.action, btn, info); });
      });
      root.querySelectorAll('[data-action-select]').forEach(function (sel) {
        if (sel._vcBound) return;
        sel._vcBound = true;
        sel.addEventListener('change', function () { self._handleActionSelect(sel.dataset.actionSelect, sel.value, info); });
      });
    }

    _handleActionSelect(action, value, info) {
      if (action === 'project-res') {
        const parts = String(value).split(':');
        const w = parseInt(parts[0], 10), h = parseInt(parts[1], 10);
        if (!(w > 0 && h > 0)) return;
        this.store.commit('Разрешение проекта', function (p) { p.width = w; p.height = h; }, { source: 'inspector' });
        this.render();
        return;
      }
      if (action === 'filter-preset') {
        const preset = M.FILTER_PRESETS[value];
        if (!preset || !info.clipId) return;
        this.store.commit('Пресет фильтра', function (proj) {
          const f = this.store.findClipIn(proj, info.clipId);
          if (!f) return;
          f.clip.filters = Object.assign({}, preset.values);
        }.bind(this), { source: 'inspector' });
        this.render();
      }
    }

    _handleAction(action, btn, info) {
      const store = this.store;
      if (action === 'marker-add') { Vibe.actions.addMarker(store, this.state); return; }
      if (action === 'marker-del') { Vibe.actions.removeMarker(store, btn.dataset.id); return; }
      if (action === 'multi-delete') { Vibe.actions.deleteSelected(store, { ripple: false }); return; }
      if (action === 'multi-ripple') { Vibe.actions.deleteSelected(store, { ripple: true }); return; }
      if (action === 'multi-duplicate') { Vibe.actions.duplicateSelected(store, this.state); return; }
      if (info.isProject || !info.clipId) return;

      if (action === 'kf-add') {
        const f = store.findClip(info.clipId);
        if (!f) return;
        if (f.track.locked) { this._toast('Дорожка заблокирована', 'warn'); return; }
        const local = this.state.currentTime - f.clip.start;
        if (local < -0.001 || local > f.clip.duration + 0.001) {
          this._toast('Поставьте курсор внутрь клипа на таймлайне, затем добавьте ключевой кадр', 'warn');
          return;
        }
        const lt = U.clamp(local, 0, f.clip.duration);
        const ev = M.evaluateClip(f.clip, lt);
        const kf = { time: lt, x: ev.x, y: ev.y, scale: ev.scale, opacity: ev.opacity };
        const exists = (f.clip.keyframes || []).some(function (k) { return Math.abs(k.time - lt) < 0.03; });
        store.commit(exists ? 'Обновить ключевой кадр' : 'Добавить ключевой кадр', function (proj) {
          const g = store.findClipIn(proj, info.clipId);
          if (!g) return;
          g.clip.keyframes = g.clip.keyframes || [];
          const idx = g.clip.keyframes.findIndex(function (k) { return Math.abs(k.time - lt) < 0.03; });
          if (idx >= 0) g.clip.keyframes[idx] = kf; else g.clip.keyframes.push(kf);
          g.clip.keyframes.sort(function (a, b) { return a.time - b.time; });
        }, { source: 'inspector' });
        this.render();
        return;
      }
      if (action === 'kf-del') {
        const idx = parseInt(btn.dataset.index, 10);
        store.commit('Удалить ключевой кадр', function (proj) {
          const g = store.findClipIn(proj, info.clipId);
          if (!g || !g.clip.keyframes) return;
          g.clip.keyframes.splice(idx, 1);
        }, { source: 'inspector' });
        this.render();
        return;
      }
      if (action === 'kf-clear') {
        store.commit('Очистить ключевые кадры', function (proj) {
          const g = store.findClipIn(proj, info.clipId);
          if (g) g.clip.keyframes = [];
        }, { source: 'inspector' });
        this.render();
      }
    }
  }

  Vibe.Inspector = Inspector;
})();
