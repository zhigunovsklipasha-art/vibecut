/* VibeCut — субтитры: импорт/экспорт SRT и VTT, визуальный редактор и стили */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;
  const M = Vibe.model;
  const esc = U.escapeHtml;
  const icon = Vibe.icon;

  const TIMING_RE = /(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})/;

  /** Разбирает SRT или WebVTT в массив реплик {id, start, end, text}. */
  function parseCues(text) {
    const src = String(text == null ? '' : text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const cues = [];
    const blocks = src.split(/\n{2,}/);
    for (const block of blocks) {
      const lines = block.split('\n').map(function (l) { return l.replace(/\s+$/, ''); })
        .filter(function (l) { return l.trim().length > 0; });
      if (!lines.length) continue;
      if (/^(NOTE|STYLE|REGION)\b/i.test(lines[0])) continue;
      let timingIndex = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].indexOf('-->') >= 0) { timingIndex = i; break; }
      }
      if (timingIndex < 0) continue;
      const m = lines[timingIndex].match(TIMING_RE);
      if (!m) continue;
      const start = U.parseTime(m[1].replace(',', '.'));
      const end = U.parseTime(m[2].replace(',', '.'));
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const textLines = lines.slice(timingIndex + 1).map(function (l) {
        return l.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
      }).filter(function (l) { return l.length > 0; });
      const cueText = textLines.join('\n').trim();
      if (!cueText) continue;
      cues.push({ id: U.uid('sub'), start: Math.max(0, start), end: end, text: cueText });
    }
    cues.sort(function (a, b) { return a.start - b.start; });
    return cues;
  }

  function sortedCues(project) {
    return (project.subtitles || []).slice().sort(function (a, b) { return a.start - b.start; });
  }

  function toSrt(project) {
    const cues = sortedCues(project);
    return cues.map(function (c, i) {
      return (i + 1) + '\n' + U.srtTime(c.start) + ' --> ' + U.srtTime(c.end) + '\n' + String(c.text || '').trim() + '\n';
    }).join('\n');
  }

  function toVtt(project) {
    const cues = sortedCues(project);
    return 'WEBVTT\n\n' + cues.map(function (c) {
      return U.vttTime(c.start) + ' --> ' + U.vttTime(c.end) + '\n' + String(c.text || '').trim() + '\n';
    }).join('\n');
  }

  function readFileText(file) {
    if (file && typeof file.text === 'function') return file.text();
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('не удалось прочитать файл')); };
      reader.readAsText(file);
    });
  }

  function askConfirm(app, message, okLabel, cancelLabel, cancelValue) {
    if (app && typeof app._confirm === 'function') return app._confirm(message, okLabel, cancelLabel, cancelValue);
    return Promise.resolve(window.confirm(message));
  }

  function styleControl(label, key, value, o) {
    o = o || {};
    const min = o.min == null ? 0 : o.min, max = o.max == null ? 100 : o.max, step = o.step == null ? 1 : o.step;
    const unit = o.unit ? '<span class="unit">' + esc(o.unit) + '</span>' : '';
    return '<div class="field"><div class="field-label">' + esc(label) + '</div>' +
      '<div class="ctl ctl-range">' +
      '<input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '" data-sub-style="' + key + '" aria-label="' + esc(label) + '">' +
      '<input type="number" class="num" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '" data-sub-style="' + key + '" aria-label="' + esc(label) + '">' + unit +
      '</div></div>';
  }

  /**
   * Открывает редактор субтитров.
   * app — экземпляр редактора: { store, state, preview }.
   */
  function openSubtitlesModal(app) {
    const store = app.store;
    const state = app.state;
    if (state.playing) app.preview.pause();
    const cursorTime = Math.max(0, Number(state.currentTime) || 0);
    const style = Object.assign({}, M.DEFAULT_SUBTITLE_STYLE, store.project.subtitleStyle || {});

    const bodyHtml =
      '<div class="subs-toolbar">' +
        '<button type="button" class="btn small primary-ghost" data-sub-act="add">' + icon('plus', 14) + ' Субтитр с курсора</button>' +
        '<button type="button" class="btn small ghost" data-sub-act="import">' + icon('upload', 14) + ' Импорт SRT/VTT</button>' +
        '<button type="button" class="btn small ghost" data-sub-act="export-srt">' + icon('download', 14) + ' Экспорт SRT</button>' +
        '<button type="button" class="btn small ghost" data-sub-act="export-vtt">' + icon('download', 14) + ' Экспорт VTT</button>' +
        '<button type="button" class="btn small ghost danger-ghost" data-sub-act="clear">Очистить</button>' +
        '<span class="subs-cursor" title="Позиция курсора на таймлайне">Курсор: <code>' + U.fmtTime(cursorTime) + '</code></span>' +
      '</div>' +
      '<div class="subs-list" id="subsList"></div>' +
      '<div class="subs-style">' +
        '<div class="subs-style-head">' + icon('palette', 14) + '<span>Стиль субтитров в кадре</span></div>' +
        '<div class="subs-style-grid">' +
          styleControl('Размер шрифта', 'fontSize', Math.round(style.fontSize), { min: 16, max: 120, step: 1, unit: 'px' }) +
          styleControl('Прозрачность подложки', 'bgOpacity', Math.round(style.bgOpacity), { min: 0, max: 100, step: 1, unit: '%' }) +
          styleControl('Отступ снизу', 'bottom', Math.round(style.bottom), { min: 0, max: 40, step: 1, unit: '%' }) +
          '<div class="field"><div class="field-label">Цвет текста</div><div class="ctl ctl-color">' +
            '<input type="color" value="' + (/^#[0-9a-fA-F]{6}$/.test(String(style.color || '')) ? style.color : '#ffffff') + '" data-sub-style="color" aria-label="Цвет текста">' +
          '</div></div>' +
        '</div>' +
        '<div class="sub-preview"><span class="sub-preview-box">Пример субтитра</span></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<span class="hint">Субтитры видны в превью и вшиваются в видео при экспорте.</span>' +
        '<button type="button" class="btn small ghost" data-close-modal="1">Закрыть</button>' +
      '</div>' +
      '<input type="file" id="subsFileInput" accept=".srt,.vtt,text/plain,text/vtt" hidden>';

    const modal = Vibe.modal.open('Субтитры', bodyHtml, { className: 'modal-subs' });
    const root = modal.body;
    const listEl = root.querySelector('#subsList');
    const fileInput = root.querySelector('#subsFileInput');
    const previewBox = root.querySelector('.sub-preview-box');

    function currentCues() { return sortedCues(store.project); }

    function updatePreview() {
      const st = Object.assign({}, M.DEFAULT_SUBTITLE_STYLE, store.project.subtitleStyle || {});
      previewBox.style.fontSize = Math.max(11, Math.round((Number(st.fontSize) || 48) / 2.6)) + 'px';
      previewBox.style.color = st.color || '#ffffff';
      previewBox.style.background = U.rgba('#000000', U.clamp((Number(st.bgOpacity) || 0) / 100, 0, 1));
      previewBox.style.marginBottom = Math.round((Number(st.bottom) || 0) / 2) + 'px';
    }

    function renderList() {
      const cues = currentCues();
      modal.setTitle('Субтитры · ' + cues.length);
      if (!cues.length) {
        listEl.innerHTML = '<div class="subs-empty">' + icon('captions', 26) +
          '<strong>Субтитров пока нет</strong>' +
          '<span>Добавьте реплику с курсора, импортируйте SRT/VTT или введите текст вручную.</span></div>';
        return;
      }
      listEl.innerHTML = cues.map(function (c, i) {
        return '<div class="sub-row" data-sub-id="' + c.id + '">' +
          '<div class="sub-row-head">' +
            '<span class="sub-num">' + (i + 1) + '</span>' +
            '<input type="number" class="num sub-start" min="0" step="0.01" value="' + Number(c.start).toFixed(2) + '" data-sub-field="start" title="Начало, секунды" aria-label="Начало субтитра">' +
            '<span class="sub-arrow">→</span>' +
            '<input type="number" class="num sub-end" min="0" step="0.01" value="' + Number(c.end).toFixed(2) + '" data-sub-field="end" title="Конец, секунды" aria-label="Конец субтитра">' +
            '<code class="sub-fmt">' + U.fmtTime(c.start) + ' – ' + U.fmtTime(c.end) + '</code>' +
            '<button type="button" class="icon-btn tiny" data-sub-act="start-now" data-id="' + c.id + '" title="Начало = позиция курсора">' + icon('chevron-left', 13) + '</button>' +
            '<button type="button" class="icon-btn tiny" data-sub-act="end-now" data-id="' + c.id + '" title="Конец = позиция курсора">' + icon('chevron-right', 13) + '</button>' +
            '<button type="button" class="icon-btn tiny danger" data-sub-act="del" data-id="' + c.id + '" title="Удалить субтитр">' + icon('trash', 13) + '</button>' +
          '</div>' +
          '<textarea rows="2" data-sub-field="text" placeholder="Текст субтитра" aria-label="Текст субтитра">' + esc(c.text) + '</textarea>' +
        '</div>';
      }).join('');
    }

    function commitCues(label, fn) {
      const ok = store.commit(label, function (proj) {
        fn(proj);
        proj.subtitles.sort(function (a, b) { return a.start - b.start; });
      }, { source: 'subtitles' });
      renderList();
      return ok;
    }

    function cueById(id) {
      return store.project.subtitles.find(function (c) { return c.id === id; }) || null;
    }

    function updateCue(id, patch, label) {
      const cue = cueById(id);
      if (!cue) return;
      const next = Object.assign({}, cue, patch);
      const start = Math.max(0, Number(next.start) || 0);
      let end = Math.max(0, Number(next.end) || 0);
      if (!(end > start + 0.01)) {
        Vibe.toast('Конец субтитра должен быть позже начала', 'warn');
        renderList();
        return;
      }
      if (start === cue.start && end === cue.end && String(next.text) === String(cue.text)) return;
      commitCues(label || 'Изменить субтитр', function (proj) {
        const c = proj.subtitles.find(function (x) { return x.id === id; });
        if (!c) return;
        c.start = start;
        c.end = end;
        c.text = String(next.text == null ? c.text : next.text);
      });
    }

    function addCue() {
      const start = Math.max(0, cursorTime);
      const id = U.uid('sub');
      commitCues('Добавить субтитр', function (proj) {
        proj.subtitles.push({ id: id, start: start, end: start + 2.5, text: 'Новый субтитр' });
      });
      const row = listEl.querySelector('[data-sub-id="' + id + '"] textarea');
      if (row) { row.focus(); row.select(); }
    }

    function importCues(file) {
      if (!file) return;
      readFileText(file).then(async function (text) {
        const parsed = parseCues(text);
        if (!parsed.length) { Vibe.toast('В файле не найдено субтитров SRT/VTT', 'error'); return; }
        const existing = store.project.subtitles.length;
        let replace = true;
        if (existing) {
          replace = await askConfirm(app,
            'Заменить текущие субтитры (' + existing + ') импортированными (' + parsed.length + ')?',
            'Заменить', 'Добавить в конец', null);
          if (replace === null) return;
        }
        commitCues(replace ? 'Импорт субтитров' : 'Добавить субтитры', function (proj) {
          if (replace) proj.subtitles = parsed.slice();
          else proj.subtitles = proj.subtitles.concat(parsed);
        });
        Vibe.toast('Импортировано субтитров: ' + parsed.length, 'success');
      }).catch(function (err) {
        Vibe.toast('Не удалось импортировать: ' + (err && err.message ? err.message : err), 'error');
      });
    }

    function exportCues(kind) {
      const cues = currentCues();
      if (!cues.length) { Vibe.toast('Сначала добавьте хотя бы один субтитр', 'warn'); return; }
      const text = kind === 'vtt' ? toVtt(store.project) : toSrt(store.project);
      const name = U.safeFileName(store.project.name) + '.' + kind;
      U.downloadBlob(new Blob([text], { type: kind === 'vtt' ? 'text/vtt;charset=utf-8' : 'text/plain;charset=utf-8' }), name);
      Vibe.toast('Экспортировано: ' + name, 'success');
    }

    root.addEventListener('click', async function (e) {
      const btn = e.target.closest('[data-sub-act]');
      if (!btn) return;
      const act = btn.dataset.subAct;
      const id = btn.dataset.id;
      if (act === 'add') addCue();
      else if (act === 'import') fileInput.click();
      else if (act === 'export-srt') exportCues('srt');
      else if (act === 'export-vtt') exportCues('vtt');
      else if (act === 'clear') {
        if (!store.project.subtitles.length) return;
        if (await askConfirm(app, 'Удалить все субтитры (' + store.project.subtitles.length + ')?', 'Удалить')) {
          commitCues('Очистить субтитры', function (proj) { proj.subtitles = []; });
        }
      } else if (act === 'del' && id) {
        commitCues('Удалить субтитр', function (proj) {
          proj.subtitles = proj.subtitles.filter(function (c) { return c.id !== id; });
        });
      } else if (act === 'start-now' && id) {
        const cue = cueById(id);
        if (cue) updateCue(id, { start: cursorTime }, 'Начало субтитра = курсор');
      } else if (act === 'end-now' && id) {
        const cue = cueById(id);
        if (cue) updateCue(id, { end: Math.max(cue.start + 0.05, cursorTime) }, 'Конец субтитра = курсор');
      }
    });

    root.addEventListener('change', function (e) {
      const field = e.target.closest('[data-sub-field]');
      if (!field) return;
      const row = field.closest('[data-sub-id]');
      if (!row) return;
      const id = row.dataset.subId;
      const cue = cueById(id);
      if (!cue) return;
      const kind = field.dataset.subField;
      if (kind === 'text') {
        updateCue(id, { text: field.value }, 'Текст субтитра');
      } else {
        const val = parseFloat(field.value);
        if (!Number.isFinite(val)) { renderList(); return; }
        const patch = {};
        patch[kind] = val;
        updateCue(id, patch, kind === 'start' ? 'Начало субтитра' : 'Конец субтитра');
      }
    });

    fileInput.addEventListener('change', function () {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (file) importCues(file);
    });

    root.querySelectorAll('[data-sub-style]').forEach(function (el) {
      const key = el.dataset.subStyle;
      el.addEventListener('input', function () {
        let val;
        if (el.type === 'range' || el.type === 'number') {
          val = parseFloat(el.value);
          if (!Number.isFinite(val)) return;
        } else {
          val = el.value;
        }
        if (key === 'fontSize') val = U.clamp(val, 16, 160);
        if (key === 'bgOpacity') val = U.clamp(val, 0, 100);
        if (key === 'bottom') val = U.clamp(val, 0, 40);
        store.live('subtitles-style', function (proj) {
          proj.subtitleStyle = proj.subtitleStyle || {};
          proj.subtitleStyle[key] = val;
        });
        root.querySelectorAll('[data-sub-style="' + key + '"]').forEach(function (other) {
          if (other === el) return;
          if (other.type === 'range' || other.type === 'number') {
            if (other.value !== String(val)) other.value = val;
          }
        });
        updatePreview();
      });
      el.addEventListener('change', function () {
        store.endLive('Стиль субтитров', 'app');
      });
    });

    renderList();
    updatePreview();
  }

  Vibe.subtitles = { parseCues: parseCues, toSrt: toSrt, toVtt: toVtt };
  Vibe.openSubtitlesModal = openSubtitlesModal;
})();
