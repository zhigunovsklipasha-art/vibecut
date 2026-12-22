/* VibeCut — точка входа: связывание модулей, горячие клавиши, импорт, автосохранение */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;
  const M = Vibe.model;
  const AUTOSAVE_KEY = 'vibecut:project';
  const AUTOSAVE_KV = 'project';

  function $(id) { return document.getElementById(id); }

  class EditorApp {
    constructor() {
      this.store = new Vibe.Store();
      this.state = { currentTime: 0, playing: false, loop: false, snap: true, pxPerSec: 70 };
      this.audio = new Vibe.AudioEngine();
      this._saveTimer = 0;
      this._loading = true;
      this._lastDims = '';
      this._bindEls();
      Vibe.icons.hydrate(document);
      this._createComponents();
      this._bindTopbar();
      this._bindTransport();
      this._bindTimelineTools();
      this._bindLibrary();
      this._bindDrop();
      this._bindKeyboard();
      this._bindStore();
      this._boot();
      Vibe.app = this;
    }

    _bindEls() {
      this.els = {
        projectName: $('projectName'),
        newBtn: $('newBtn'), openBtn: $('openBtn'), saveBtn: $('saveBtn'),
        undoBtn: $('undoBtn'), redoBtn: $('redoBtn'), helpBtn: $('helpBtn'),
        subsBtn: $('subsBtn'), exportBtn: $('exportBtn'),
        importBtn: $('importBtn'), libraryDrop: $('libraryDrop'), assetList: $('assetList'), demoBtn: $('demoBtn'),
        previewWrap: $('previewWrap'), stage: $('stage'), canvas: $('previewCanvas'), stageEmpty: $('stageEmpty'),
        toStartBtn: $('toStartBtn'), stepBackBtn: $('stepBackBtn'), playBtn: $('playBtn'),
        stepFwdBtn: $('stepFwdBtn'), toEndBtn: $('toEndBtn'),
        timeCurrent: $('timeCurrent'), timeTotal: $('timeTotal'), resChip: $('resChip'),
        loopBtn: $('loopBtn'), frameShotBtn: $('frameShotBtn'),
        inspectorTitle: $('inspectorTitle'), inspectorSub: $('inspectorSub'), inspectorBody: $('inspectorBody'),
        splitBtn: $('splitBtn'), deleteBtn: $('deleteBtn'), rippleBtn: $('rippleBtn'), duplicateBtn: $('duplicateBtn'),
        textBtn: $('textBtn'), markerBtn: $('markerBtn'), snapBtn: $('snapBtn'),
        zoomOutBtn: $('zoomOutBtn'), zoomRange: $('zoomRange'), zoomInBtn: $('zoomInBtn'), fitBtn: $('fitBtn'),
        tlHeaders: $('tlHeaders'), tlScroll: $('tlScroll'), tlContent: $('tlContent'),
        tlRuler: $('tlRuler'), tlLanes: $('tlLanes'), tlPlayhead: $('tlPlayhead'), tlSnapLine: $('tlSnapLine'),
        fileInput: $('fileInput'), projectInput: $('projectInput')
      };
    }

    _createComponents() {
      this.preview = new Vibe.PreviewController({
        store: this.store,
        state: this.state,
        canvas: this.els.canvas,
        audio: this.audio,
        onTime: (t, opts) => this._onTime(t, opts),
        onTransport: () => this._syncTransport(),
        onError: (msg) => Vibe.toast(msg, 'warn')
      });
      this.timeline = new Vibe.Timeline({
        store: this.store,
        state: this.state,
        els: {
          content: this.els.tlContent, headers: this.els.tlHeaders, ruler: this.els.tlRuler,
          lanes: this.els.tlLanes, playhead: this.els.tlPlayhead, snapline: this.els.tlSnapLine, scroll: this.els.tlScroll
        },
        callbacks: {
          onSeek: (t) => {
            if (this.state.playing) this.preview.pause();
            this.preview.seek(t);
          },
          onToast: Vibe.toast,
          onZoom: (px) => { this.els.zoomRange.value = Math.round(px); },
          onResize: () => { this.preview.resize(); this.preview.redraw(); }
        }
      });
      this.library = new Vibe.Library({
        store: this.store,
        els: { list: this.els.assetList },
        callbacks: {
          onAddAsset: (id) => {
            const clip = Vibe.actions.addAsset(this.store, this.state, id);
            if (clip) Vibe.toast('Клип добавлен на таймлайн', 'success');
          }
        }
      });
      this.inspector = new Vibe.Inspector({
        store: this.store,
        state: this.state,
        els: { title: this.els.inspectorTitle, sub: this.els.inspectorSub, body: this.els.inspectorBody },
        callbacks: { onToast: Vibe.toast }
      });
    }

    _bindStore() {
      this.store.on('history', () => this._syncHistoryButtons());
      this.store.on('project', () => this._onProject());
      this.store.on('selection', () => this._syncSelection());
      Vibe.bus.on('asset:updated', () => Vibe.icons.hydrate(this.els.assetList));
      Vibe.bus.on('asset:decoded', () => Vibe.icons.hydrate(this.els.assetList));
    }

    /* ==================== Реакция на состояние ==================== */
    _onProject() {
      const p = this.store.project;
      if (document.activeElement !== this.els.projectName) this.els.projectName.value = p.name || '';
      this.els.resChip.textContent = p.width + '×' + p.height + ' · ' + p.fps + ' fps';
      const total = U.projectDuration(p);
      this.els.stageEmpty.hidden = total > 0.001;
      if (this.state.currentTime > total + 0.001) {
        this.state.currentTime = Math.max(0, total);
        this.preview.seek(this.state.currentTime);
      }
      const dims = p.width + 'x' + p.height;
      if (dims !== this._lastDims) {
        this._lastDims = dims;
        this.preview.resize();
      }
      this._updateTimeText();
      this.preview.redraw();
      Vibe.icons.hydrate(this.els.assetList);
      this._scheduleAutosave();
    }

    _onTime(t, opts) {
      this._updateTimeText();
      const follow = !!(opts && (opts.follow || this.state.playing));
      this.timeline.updatePlayhead(t, { follow: follow });
    }

    _syncTransport() {
      const playing = this.state.playing;
      this.els.playBtn.innerHTML = Vibe.icon(playing ? 'pause' : 'play', 18);
      this.els.playBtn.classList.toggle('active', playing);
      this.els.playBtn.title = playing ? 'Пауза (Space)' : 'Воспроизвести (Space)';
      this.els.loopBtn.classList.toggle('active', !!this.state.loop);
      this._updateTimeText();
    }

    _syncHistoryButtons() {
      this.els.undoBtn.disabled = !this.store.canUndo;
      this.els.redoBtn.disabled = !this.store.canRedo;
    }

    _syncSelection() {
      this.els.undoBtn.disabled = !this.store.canUndo;
      this.els.redoBtn.disabled = !this.store.canRedo;
    }

    _updateTimeText() {
      this.els.timeCurrent.textContent = U.fmtTime(this.state.currentTime);
      this.els.timeTotal.textContent = U.fmtTime(U.projectDuration(this.store.project));
    }

    /* ==================== Верхняя панель ==================== */
    _bindTopbar() {
      this.els.projectName.addEventListener('input', () => {
        const value = this.els.projectName.value;
        this.store.live('app-name', (p) => { p.name = value; });
      });
      this.els.projectName.addEventListener('change', () => this.store.endLive('Название проекта', 'app'));
      this.els.projectName.addEventListener('blur', () => this.store.endLive('Название проекта', 'app'));

      this.els.newBtn.addEventListener('click', () => this.newProject());
      this.els.openBtn.addEventListener('click', () => this.els.projectInput.click());
      this.els.saveBtn.addEventListener('click', () => this.saveProjectFile());
      this.els.undoBtn.addEventListener('click', () => this._undo());
      this.els.redoBtn.addEventListener('click', () => this._redo());
      this.els.helpBtn.addEventListener('click', () => this.openHelp());
      this.els.subsBtn.addEventListener('click', () => {
        if (Vibe.openSubtitlesModal) Vibe.openSubtitlesModal(this);
        else Vibe.toast('Модуль субтитров не загружен', 'error');
      });
      this.els.exportBtn.addEventListener('click', () => {
        if (Vibe.openExportModal) Vibe.openExportModal(this);
        else Vibe.toast('Модуль экспорта не загружен', 'error');
      });

      this.els.projectInput.addEventListener('change', () => {
        const file = this.els.projectInput.files && this.els.projectInput.files[0];
        this.els.projectInput.value = '';
        if (file) this.openProjectFile(file);
      });
      this.els.fileInput.addEventListener('change', () => {
        const files = this.els.fileInput.files;
        this.els.fileInput.value = '';
        if (files && files.length) this.importFiles(files);
      });
    }

    /* ==================== Воспроизведение ==================== */
    _bindTransport() {
      this.els.playBtn.addEventListener('click', () => this.preview.toggle());
      this.els.toStartBtn.addEventListener('click', () => this.preview.toStart());
      this.els.toEndBtn.addEventListener('click', () => this.preview.toEnd());
      this.els.stepBackBtn.addEventListener('click', () => this.preview.stepFrame(-1));
      this.els.stepFwdBtn.addEventListener('click', () => this.preview.stepFrame(1));
      this.els.loopBtn.addEventListener('click', () => {
        this.state.loop = !this.state.loop;
        this.els.loopBtn.classList.toggle('active', this.state.loop);
        Vibe.toast(this.state.loop ? 'Повтор включён' : 'Повтор выключен', 'info');
      });
      this.els.frameShotBtn.addEventListener('click', () => {
        if (Vibe.exportFramePNG) Vibe.exportFramePNG(this);
      });
      this.els.previewWrap.addEventListener('dblclick', () => {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(function () {});
        } else if (this.els.previewWrap.requestFullscreen) {
          this.els.previewWrap.requestFullscreen().catch(function () {});
        }
      });
    }

    _seekBy(delta) {
      const total = U.projectDuration(this.store.project);
      this.preview.seek(U.clamp(this.state.currentTime + delta, 0, total));
    }

    /* ==================== Таймлайн ==================== */
    _bindTimelineTools() {
      this.els.tlScroll.addEventListener('scroll', () => {
        this.els.tlHeaders.scrollTop = this.els.tlScroll.scrollTop;
      });
      this.els.splitBtn.addEventListener('click', () => Vibe.actions.splitAtPlayhead(this.store, this.state));
      this.els.deleteBtn.addEventListener('click', () => Vibe.actions.deleteSelected(this.store, { ripple: false }));
      this.els.rippleBtn.addEventListener('click', () => Vibe.actions.deleteSelected(this.store, { ripple: true }));
      this.els.duplicateBtn.addEventListener('click', () => Vibe.actions.duplicateSelected(this.store, this.state));
      this.els.textBtn.addEventListener('click', () => {
        const clip = Vibe.actions.addText(this.store, this.state);
        if (clip) Vibe.toast('Текстовый клип добавлен', 'success');
      });
      this.els.markerBtn.addEventListener('click', () => Vibe.actions.addMarker(this.store, this.state));
      this.els.snapBtn.addEventListener('click', () => {
        this.state.snap = !this.state.snap;
        this.els.snapBtn.classList.toggle('active', this.state.snap);
        Vibe.toast(this.state.snap ? 'Магнитное притяжение включено' : 'Магнитное притяжение выключено', 'info');
      });
      this.els.snapBtn.classList.toggle('active', this.state.snap);

      this.els.zoomOutBtn.addEventListener('click', () => this.timeline.setZoom(this.state.pxPerSec / 1.2));
      this.els.zoomInBtn.addEventListener('click', () => this.timeline.setZoom(this.state.pxPerSec * 1.2));
      this.els.zoomRange.addEventListener('input', () => this.timeline.setZoom(parseFloat(this.els.zoomRange.value)));
      this.els.fitBtn.addEventListener('click', () => this.timeline.zoomToFit());
    }

    /* ==================== Библиотека и drag&drop ==================== */
    _bindLibrary() {
      this.els.importBtn.addEventListener('click', () => this.els.fileInput.click());
      this.els.libraryDrop.addEventListener('click', () => this.els.fileInput.click());
      this.els.demoBtn.addEventListener('click', () => this.createDemo());
    }

    _bindDrop() {
      const typesOf = function (e) {
        try { return Array.from((e.dataTransfer && e.dataTransfer.types) || []); } catch (err) { return []; }
      };
      window.addEventListener('dragover', (e) => {
        if (typesOf(e).indexOf('Files') < 0) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        document.body.classList.add('drop-target');
      });
      window.addEventListener('dragleave', (e) => {
        if (!e.relatedTarget) document.body.classList.remove('drop-target');
      });
      window.addEventListener('drop', (e) => {
        if (typesOf(e).indexOf('Files') < 0) return;
        e.preventDefault();
        document.body.classList.remove('drop-target');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) this.importFiles(e.dataTransfer.files);
      });

      const hasAsset = function (e) { return typesOf(e).indexOf('application/x-vibecut-asset') >= 0; };
      this.els.tlContent.addEventListener('dragover', (e) => {
        if (!hasAsset(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      });
      this.els.tlContent.addEventListener('drop', (e) => {
        if (!hasAsset(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const id = e.dataTransfer.getData('application/x-vibecut-asset');
        if (!id) return;
        const asset = M.getAsset(this.store.project, id);
        if (!asset) return;
        const rect = this.els.tlContent.getBoundingClientRect();
        const time = Math.max(0, (e.clientX - rect.left) / this.state.pxPerSec);
        let lane = e.target && e.target.closest ? e.target.closest('.tl-lane') : null;
        if (!lane) {
          const lanes = Array.from(this.els.tlLanes.querySelectorAll('.tl-lane'));
          for (const l of lanes) {
            const r = l.getBoundingClientRect();
            if (e.clientY >= r.top && e.clientY <= r.bottom) { lane = l; break; }
          }
        }
        let trackId = lane ? lane.dataset.trackId : null;
        if (trackId) {
          const track = this.store.project.tracks.find(function (t) { return t.id === trackId; });
          if (!track) trackId = null;
          else if (track.locked) { Vibe.toast('Дорожка «' + track.name + '» заблокирована', 'warn'); return; }
          else if (!M.canPlaceOnTrack(asset, asset.type, track)) trackId = null;
        }
        Vibe.actions.addAsset(this.store, this.state, id, { start: time, trackId: trackId || undefined });
      });
    }

    async importFiles(fileList) {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      let ok = 0;
      const errors = [];
      for (const file of files) {
        try {
          const asset = await Vibe.media.importFile(file);
          this.store.commit('Импорт «' + asset.name + '»', (p) => { p.assets.push(asset); }, { source: 'import' });
          Vibe.media.persistAsset(asset.id).catch(function () {});
          Vibe.media.generateThumb(asset).catch(function () {});
          if (asset.type === 'audio') Vibe.media.ensureDecoded(asset.id);
          ok++;
        } catch (err) {
          errors.push(err && err.message ? err.message : String(err));
        }
      }
      if (ok) Vibe.toast('Импортировано файлов: ' + ok, 'success');
      if (errors.length) {
        Vibe.toast(errors[0] + (errors.length > 1 ? ' (и ещё ' + (errors.length - 1) + ')' : ''), 'error');
      }
    }

    /* ==================== Проекты ==================== */
    _confirm(message, okLabel, cancelLabel, cancelValue) {
      return new Promise((resolve) => {
        let done = false;
        const finish = (value) => { if (!done) { done = true; resolve(value); } };
        const modal = Vibe.modal.open('Подтверждение',
          '<p class="confirm-text">' + U.escapeHtml(message) + '</p>' +
          '<div class="modal-foot"><span class="hint"></span><div class="btn-row">' +
            '<button type="button" class="btn ghost" data-confirm-no>' + U.escapeHtml(cancelLabel || 'Отмена') + '</button>' +
            '<button type="button" class="btn primary" data-confirm-yes>' + U.escapeHtml(okLabel || 'Продолжить') + '</button>' +
          '</div></div>',
          { className: 'modal-confirm', stack: true, onClose: () => finish(cancelValue === undefined ? false : cancelValue) });
        modal.el.querySelector('[data-confirm-yes]').addEventListener('click', () => { finish(true); modal.close(); });
        modal.el.querySelector('[data-confirm-no]').addEventListener('click', () => { finish(false); modal.close(); });
        modal.el.querySelector('[data-confirm-yes]').focus();
      });
    }

    async newProject() {
      const total = U.projectDuration(this.store.project);
      if (total > 0 && !(await this._confirm('Создать новый пустой проект? Текущий проект будет заменён (автосохранение перезапишется).', 'Создать'))) return;
      this.preview.pause();
      this.state.currentTime = 0;
      this.store.setProject(M.createEmptyProject());
      this._lastDims = '';
      this.preview.resize();
      this.preview.seek(0);
      this.preview.redraw();
      this.timeline.render();
      this._syncAll();
      Vibe.toast('Создан новый проект', 'success');
    }

    async createDemo() {
      const total = U.projectDuration(this.store.project);
      if (total > 0 && !(await this._confirm('Заменить текущий проект демо-роликом?', 'Заменить'))) return;
      this.preview.pause();
      try {
        const project = await Vibe.media.generateDemoProject();
        this.state.currentTime = 0;
        this.store.setProject(project);
        this._lastDims = '';
        this.preview.resize();
        this.preview.seek(0);
        this.preview.redraw();
        this.timeline.zoomToFit();
        this.library.render();
        this._syncAll();
        Vibe.toast('Демо-проект готов — нажмите пробел для воспроизведения', 'success');
      } catch (err) {
        Vibe.toast('Не удалось создать демо: ' + (err && err.message ? err.message : err), 'error');
      }
    }

    saveProjectFile() {
      const project = this.store.project;
      const json = JSON.stringify(project, null, 2);
      U.downloadBlob(new Blob([json], { type: 'application/json' }), U.safeFileName(project.name) + '.vibecut.json');
      Vibe.toast('Проект сохранён в файл (медиа остаётся в браузере)', 'success');
    }

    openProjectFile(file) {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const raw = JSON.parse(String(reader.result || ''));
          const project = M.normalizeProject(raw);
          this.preview.pause();
          this.state.currentTime = 0;
          this.store.setProject(project);
          this._lastDims = '';
          this.preview.resize();
          this.preview.seek(0);
          this.preview.redraw();
          let missing = 0;
          await Promise.all(project.assets.map(async (asset) => {
            const ok = await Vibe.media.restoreAsset(asset);
            if (!ok) missing++;
          }));
          this.library.render();
          this.timeline.render();
          this.preview.redraw();
          this._syncAll();
          Vibe.toast(missing
            ? 'Проект открыт. Не найдено медиафайлов: ' + missing + ' — импортируйте их заново.'
            : 'Проект открыт', missing ? 'warn' : 'success');
        } catch (err) {
          Vibe.toast('Не удалось открыть проект: ' + (err && err.message ? err.message : err), 'error');
        }
      };
      reader.onerror = function () { Vibe.toast('Не удалось прочитать файл проекта', 'error'); };
      reader.readAsText(file);
    }

    /* ==================== Автосохранение ==================== */
    _scheduleAutosave() {
      if (this._loading) return;
      clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => this._autosave(), 700);
    }

    _autosave() {
      const project = U.clone(this.store.project);
      try { Vibe.db.putKV(AUTOSAVE_KV, project); } catch (e) { /* IDB может быть недоступен */ }
      try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(project)); } catch (e) { /* нет квоты / file:// */ }
    }

    async _boot() {
      let saved = null;
      try { saved = await Vibe.db.getKV(AUTOSAVE_KV); } catch (e) { saved = null; }
      if (!saved) {
        try {
          const raw = localStorage.getItem(AUTOSAVE_KEY);
          if (raw) saved = JSON.parse(raw);
        } catch (e) { saved = null; }
      }
      if (saved) {
        try {
          const project = M.normalizeProject(saved);
          this.store.setProject(project);
          this._lastDims = '';
          this.preview.resize();
          this.preview.seek(0);
          this.preview.redraw();
          let missing = 0;
          await Promise.all(project.assets.map(async (asset) => {
            const ok = await Vibe.media.restoreAsset(asset);
            if (!ok) missing++;
          }));
          this.library.render();
          this.timeline.render();
          this.preview.redraw();
          this._loading = false;
          this._syncAll();
          if (missing) Vibe.toast('Не найдено медиафайлов: ' + missing + '. Импортируйте их заново.', 'warn');
          else if (U.projectDuration(project) > 0) Vibe.toast('Прошлый проект восстановлен', 'info');
          return;
        } catch (err) {
          console.warn('[VibeCut] не удалось восстановить проект', err);
        }
      }
      this.store.setProject(M.createEmptyProject());
      this._lastDims = '';
      this.preview.resize();
      this.preview.seek(0);
      this._loading = false;
      this._syncAll();
    }

    _syncAll() {
      this._syncHistoryButtons();
      this._syncTransport();
      this._updateTimeText();
      this.els.resChip.textContent = this.store.project.width + '×' + this.store.project.height + ' · ' + this.store.project.fps + ' fps';
      this.els.stageEmpty.hidden = U.projectDuration(this.store.project) > 0.001;
      this.els.zoomRange.value = Math.round(this.state.pxPerSec);
      this.els.snapBtn.classList.toggle('active', this.state.snap);
    }

    _undo() {
      if (this.state.playing) this.preview.pause();
      this.store.undo();
    }

    _redo() {
      if (this.state.playing) this.preview.pause();
      this.store.redo();
    }

    /* ==================== Горячие клавиши ==================== */
    _bindKeyboard() {
      window.addEventListener('keydown', (e) => this._onKey(e));
    }

    _onKey(e) {
      const modal = Vibe.modal.get();
      if (modal) {
        if (e.key === 'Escape' && !modal.locked) { e.preventDefault(); Vibe.modal.close(); }
        return;
      }
      if (e.isComposing) return;
      const target = e.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
      if (target && (target.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select')) return;

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key;
      if (mod) {
        if (key === 'z' || key === 'Z') { e.preventDefault(); if (e.shiftKey) this._redo(); else this._undo(); return; }
        if (key === 'y' || key === 'Y') { e.preventDefault(); this._redo(); return; }
        if (key === 's' || key === 'S') { e.preventDefault(); this.saveProjectFile(); return; }
        if (key === 'o' || key === 'O') { e.preventDefault(); this.els.projectInput.click(); return; }
        if (key === 'd' || key === 'D') { e.preventDefault(); Vibe.actions.duplicateSelected(this.store, this.state); return; }
        return;
      }

      switch (key) {
        case ' ':
        case 'Spacebar':
          e.preventDefault();
          this.preview.toggle();
          break;
        case 'k': case 'K':
          this.preview.pause();
          break;
        case 'l': case 'L':
          this.preview.play();
          break;
        case 'j': case 'J':
          this._seekBy(-1);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (e.shiftKey) this._seekBy(-1); else this.preview.stepFrame(-1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (e.shiftKey) this._seekBy(1); else this.preview.stepFrame(1);
          break;
        case 'Home':
          e.preventDefault();
          this.preview.toStart();
          break;
        case 'End':
          e.preventDefault();
          this.preview.toEnd();
          break;
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          Vibe.actions.deleteSelected(this.store, { ripple: e.shiftKey });
          break;
        case 's': case 'S':
          Vibe.actions.splitAtPlayhead(this.store, this.state);
          break;
        case 't': case 'T':
          Vibe.actions.addText(this.store, this.state);
          break;
        case 'm': case 'M':
          Vibe.actions.addMarker(this.store, this.state);
          break;
        case 'i': case 'I':
          Vibe.actions.trimToPlayhead(this.store, this.state, 'in');
          break;
        case 'o': case 'O':
          Vibe.actions.trimToPlayhead(this.store, this.state, 'out');
          break;
        case '+': case '=':
          e.preventDefault();
          this.timeline.setZoom(this.state.pxPerSec * 1.2);
          break;
        case '-': case '_':
          e.preventDefault();
          this.timeline.setZoom(this.state.pxPerSec / 1.2);
          break;
        case '0':
          this.timeline.zoomToFit();
          break;
        default:
          break;
      }
    }

    /* ==================== Справка ==================== */
    openHelp() {
      const rows = [
        ['Space / K', 'Воспроизведение и пауза'],
        ['L / J', 'Играть / назад на 1 секунду'],
        ['← / →', 'Шаг на один кадр'],
        ['Shift + ← / →', 'Перемотка на 1 секунду'],
        ['Home / End', 'В начало / в конец'],
        ['S', 'Разрезать клип в позиции курсора'],
        ['Delete / Shift+Delete', 'Удалить / ripple-удалить со сдвигом'],
        ['I / O', 'Подрезать начало / конец до курсора'],
        ['T', 'Добавить текстовый клип'],
        ['M', 'Добавить метку'],
        ['Ctrl+D', 'Дублировать выбранные клипы'],
        ['Ctrl+Z / Ctrl+Shift+Z', 'Отменить / повторить'],
        ['+ / − / 0', 'Масштаб таймлайна / по ширине'],
        ['Ctrl+S / Ctrl+O', 'Сохранить / открыть проект']
      ];
      const html =
        '<div class="shortcut-grid">' +
          rows.map(function (r) {
            return '<div class="shortcut-row"><kbd>' + U.escapeHtml(r[0]) + '</kbd><span>' + U.escapeHtml(r[1]) + '</span></div>';
          }).join('') +
        '</div>' +
        '<div class="help-notes">' +
          '<p><b>Мышь:</b> тяните клип по таймлайну (можно на другую дорожку), тяните за края — обрезка. ' +
          'Shift + клик — мультивыбор, правый клик по метке — удалить, двойной клик по превью — полный экран.</p>' +
          '<p><b>Файлы:</b> перетащите видео, музыку или картинки из проводника в окно редактора. ' +
          'Карточку из медиатеки можно перетащить прямо на дорожку.</p>' +
          '<p><b>Офлайн:</b> всё работает локально. Медиа хранится в IndexedDB браузера, проект автосохраняется. ' +
          'Экспорт записывает готовый файл в реальном времени через MediaRecorder (WebM или MP4 — зависит от браузера).</p>' +
        '</div>' +
        '<div class="modal-foot"><span class="hint">VibeCut · офлайн-видеоредактор</span>' +
        '<button type="button" class="btn small ghost" data-close-modal="1">Закрыть</button></div>';
      Vibe.modal.open('Справка и горячие клавиши', html, { className: 'modal-help' });
    }
  }

  function boot() {
    if (window.__vibecutApp) return;
    try {
      window.__vibecutApp = new EditorApp();
    } catch (err) {
      console.error('[VibeCut] не удалось запустить приложение', err);
      const stage = document.getElementById('stageEmpty');
      if (stage) {
        stage.hidden = false;
        stage.innerHTML = '<strong>Ошибка запуска</strong><span>' + U.escapeHtml(err && err.message ? err.message : String(err)) + '</span>';
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
