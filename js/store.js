/* VibeCut — состояние проекта, выделение и история undo/redo */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const MAX_HISTORY = 80;

  class Store {
    constructor() {
      this.project = Vibe.model.createEmptyProject();
      this.selectedClipIds = [];
      this.history = [];
      this.historyIndex = -1;
      this._listeners = {};
      this._live = null;
    }

    on(evt, fn) {
      (this._listeners[evt] = this._listeners[evt] || []).push(fn);
      return this;
    }

    emit(evt, detail) {
      const list = this._listeners[evt];
      if (!list) return;
      for (const fn of list.slice()) {
        try { fn(detail || {}); } catch (e) { console.error('[VibeCut] listener ' + evt, e); }
      }
    }

    setProject(project) {
      this.project = project;
      this.history = [Vibe.utils.clone(project)];
      this.historyIndex = 0;
      this._live = null;
      this.selectedClipIds = [];
      this.emit('history');
      this.emit('selection', { ids: [] });
      this.emit('project', { source: 'system', history: false, reset: true });
    }

    get canUndo() { return this.historyIndex > 0; }
    get canRedo() { return this.historyIndex >= 0 && this.historyIndex < this.history.length - 1; }

    _pushHistory() {
      this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(Vibe.utils.clone(this.project));
      if (this.history.length > MAX_HISTORY) this.history.shift();
      this.historyIndex = this.history.length - 1;
      this.emit('history');
    }

    /** Атомарное изменение с записью в историю. fn(project) мутирует проект. */
    commit(label, fn, opts) {
      opts = opts || {};
      this._live = null;
      const before = JSON.stringify(this.project);
      fn(this.project);
      const changed = JSON.stringify(this.project) !== before;
      if (!changed) {
        this.emit('project', { source: opts.source || 'system', history: false, label: label });
        return false;
      }
      this.project.updatedAt = Date.now();
      this._pushHistory();
      this.emit('project', { source: opts.source || 'system', history: true, label: label });
      return true;
    }

    /** Живое изменение (input слайдера/поля) без записи в историю до endLive. */
    live(source, fn) {
      if (!this._live) this._live = { before: JSON.stringify(this.project), source: source || 'system' };
      fn(this.project);
      this.emit('project', { source: source || 'system', live: true, history: false });
    }

    endLive(label, source) {
      if (!this._live) return false;
      const live = this._live;
      this._live = null;
      const changed = JSON.stringify(this.project) !== live.before;
      if (changed) {
        this.project.updatedAt = Date.now();
        this._pushHistory();
      }
      this.emit('project', { source: source || live.source || 'system', live: false, history: changed, label: label });
      return changed;
    }

    undo() {
      this._live = null;
      if (this.historyIndex <= 0) return false;
      this.historyIndex--;
      this.project = Vibe.utils.clone(this.history[this.historyIndex]);
      this._afterHistoryRestore('undo');
      return true;
    }

    redo() {
      this._live = null;
      if (this.historyIndex >= this.history.length - 1) return false;
      this.historyIndex++;
      this.project = Vibe.utils.clone(this.history[this.historyIndex]);
      this._afterHistoryRestore('redo');
      return true;
    }

    _afterHistoryRestore(source) {
      this.pruneSelection();
      this.emit('history');
      this.emit('project', { source: source, history: true, label: source === 'undo' ? 'Отмена' : 'Повтор' });
    }

    /* ---------- Выделение ---------- */
    select(ids, additive) {
      const next = additive ? new Set(this.selectedClipIds) : new Set();
      (ids || []).forEach(function (id) {
        if (additive && next.has(id)) next.delete(id); else next.add(id);
      });
      const arr = Array.from(next);
      const same = arr.length === this.selectedClipIds.length && arr.every((id, i) => id === this.selectedClipIds[i]);
      if (same) return;
      this.selectedClipIds = arr;
      this.emit('selection', { ids: arr.slice() });
    }

    clearSelection() { this.select([]); }

    isSelected(id) { return this.selectedClipIds.indexOf(id) >= 0; }

    pruneSelection() {
      const valid = new Set();
      for (const track of this.project.tracks) for (const clip of track.clips) valid.add(clip.id);
      const arr = this.selectedClipIds.filter(function (id) { return valid.has(id); });
      if (arr.length === this.selectedClipIds.length) return;
      this.selectedClipIds = arr;
      this.emit('selection', { ids: arr.slice() });
    }

    findClip(id) {
      if (!id) return null;
      for (const track of this.project.tracks) {
        for (const clip of track.clips) {
          if (clip.id === id) return { clip: clip, track: track };
        }
      }
      return null;
    }

    findClipIn(project, id) {
      if (!project || !id) return null;
      for (const track of project.tracks) {
        for (const clip of track.clips) {
          if (clip.id === id) return { clip: clip, track: track };
        }
      }
      return null;
    }
  }

  Vibe.Store = Store;
})();
