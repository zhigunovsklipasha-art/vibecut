/* VibeCut — операции монтажа: добавление, разрезание, удаление, ripple, дублирование, метки */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;
  const M = Vibe.model;

  const MARKER_COLORS = ['#ffb454', '#22d3ee', '#a78bfa', '#3ddc97', '#ff6b8b'];

  function overlaps(start, dur, other) {
    return other.start < start + dur - 0.001 && other.start + other.duration > start + 0.001;
  }

  function findFreeStart(clips, desired, dur) {
    let s = Math.max(0, Number(desired) || 0);
    const list = clips || [];
    for (let i = 0; i < 1000; i++) {
      const col = list.filter(function (c) { return overlaps(s, dur, c); }).sort(function (a, b) { return a.start - b.start; })[0];
      if (!col) return s;
      s = col.start + col.duration;
    }
    return s;
  }

  function isOverlapping(clips, start, dur, excludeId) {
    for (const c of clips || []) {
      if (c.id === excludeId) continue;
      if (overlaps(start, dur, c)) return true;
    }
    return false;
  }

  /** Добавить медиа-ассет на таймлайн. opts: {trackId, start, allowShift} */
  function addAsset(store, state, assetId, opts) {
    opts = opts || {};
    const p = store.project;
    const asset = M.getAsset(p, assetId);
    if (!asset) { Vibe.toast('Файл не найден в библиотеке', 'error'); return null; }
    const rt = Vibe.media.runtime[assetId];
    if (!rt || !rt.url) { Vibe.toast('Медиафайл недоступен. Импортируйте его заново.', 'error'); return null; }

    let track = opts.trackId ? p.tracks.find(function (t) { return t.id === opts.trackId; }) : null;
    if (opts.trackId && !track) { Vibe.toast('Дорожка не найдена', 'error'); return null; }
    if (track) {
      if (track.locked) { Vibe.toast('Дорожка «' + track.name + '» заблокирована', 'warn'); return null; }
      if (!M.canPlaceOnTrack(asset, asset.type, track)) { Vibe.toast('Этот тип клипа нельзя положить на дорожку «' + track.name + '»', 'warn'); return null; }
    } else {
      track = M.defaultTrackForAsset(p, asset);
      if (track.locked) {
        track = p.tracks.find(function (t) { return !t.locked && M.canPlaceOnTrack(asset, asset.type, t); });
        if (!track) { Vibe.toast('Нет доступной дорожки для этого клипа', 'warn'); return null; }
      }
    }

    const dur = M.defaultClipDuration(asset);
    const desired = Math.max(0, opts.start == null ? (state.currentTime || 0) : opts.start);
    let start = desired;
    const allowShift = opts.allowShift !== false;
    if (isOverlapping(track.clips, desired, dur, null)) {
      if (!allowShift) { Vibe.toast('Здесь уже есть клип — место занято', 'warn'); return null; }
      start = findFreeStart(track.clips, desired, dur);
    }
    if (start > desired + 0.05) Vibe.toast('Место занято — клип вставлен позже', 'info');

    const clip = M.newAssetClip(asset, track.id, start);
    const ok = store.commit('Добавить клип', function (proj) {
      const t = proj.tracks.find(function (x) { return x.id === track.id; });
      if (!t) return;
      t.clips.push(clip);
      t.clips.sort(function (a, b) { return a.start - b.start; });
    }, { source: 'actions' });
    if (!ok) return null;
    store.select([clip.id]);
    return clip;
  }

  function addText(store, state) {
    const p = store.project;
    let track = p.tracks.find(function (t) { return t.type === 'text'; });
    if (!track) { Vibe.toast('Текстовая дорожка не найдена', 'error'); return null; }
    if (track.locked) { Vibe.toast('Текстовая дорожка заблокирована', 'warn'); return null; }
    const start = findFreeStart(track.clips, state.currentTime || 0, 4);
    const clip = M.newTextClip(track.id, start);
    const ok = store.commit('Добавить текст', function (proj) {
      const t = proj.tracks.find(function (x) { return x.id === track.id; });
      if (!t) return;
      t.clips.push(clip);
      t.clips.sort(function (a, b) { return a.start - b.start; });
    }, { source: 'actions' });
    if (!ok) return null;
    store.select([clip.id]);
    return clip;
  }

  function splitAtPlayhead(store, state) {
    const p = store.project;
    const t = state.currentTime || 0;
    let target = null;

    function activeStrict(clip) {
      return t > clip.start + 0.05 && t < clip.start + clip.duration - 0.05;
    }

    if (store.selectedClipIds.length === 1) {
      const f = store.findClip(store.selectedClipIds[0]);
      if (f && !f.track.locked && activeStrict(f.clip)) target = f;
    }
    if (!target) {
      for (let i = p.tracks.length - 1; i >= 0; i--) {
        const track = p.tracks[i];
        if (track.locked) continue;
        for (const clip of track.clips) {
          if (activeStrict(clip)) { target = { clip: clip, track: track }; break; }
        }
        if (target) break;
      }
    }
    if (!target) { Vibe.toast('Поставьте курсор внутрь клипа, чтобы разрезать его', 'warn'); return null; }

    const clipId = target.clip.id;
    const rightId = U.uid('clip');
    let rightName = target.clip.name;

    const ok = store.commit('Разрезать клип', function (proj) {
      const f = store.findClipIn(proj, clipId);
      if (!f) return;
      const track = f.track;
      const idx = track.clips.indexOf(f.clip);
      const left = f.clip;
      const origKfs = U.clone(left.keyframes || []);
      const cutLocal = t - left.start;
      const origFadeOut = left.fadeOut || 0;
      const speed = Math.max(0.01, left.speed || 1);

      const right = U.clone(left);
      right.id = rightId;
      right.start = t;
      right.in = (Number(left.in) || 0) + cutLocal * speed;
      right.duration = Math.max(0.05, left.duration - cutLocal);
      right.fadeIn = 0;
      right.fadeOut = Math.min(origFadeOut, right.duration);
      right.transition = { type: 'none', duration: 0.5 };
      right.keyframes = origKfs.filter(function (k) { return k.time > cutLocal + 1e-6; }).map(function (k) {
        return Object.assign({}, k, { time: Math.min(right.duration, k.time - cutLocal) });
      });

      left.duration = cutLocal;
      left.fadeIn = Math.min(left.fadeIn || 0, left.duration);
      left.fadeOut = 0;
      left.keyframes = origKfs.filter(function (k) { return k.time <= cutLocal + 1e-6; });

      track.clips.splice(idx + 1, 0, right);
      track.clips.sort(function (a, b) { return a.start - b.start; });
    }, { source: 'actions' });

    if (!ok) return null;
    store.select([rightId]);
    Vibe.toast('Клип разрезан: «' + rightName + '»', 'success');
    return rightId;
  }

  function deleteSelected(store, opts) {
    opts = opts || {};
    const ids = store.selectedClipIds.slice();
    if (!ids.length) { Vibe.toast('Сначала выберите клип на таймлайне', 'warn'); return false; }
    const idSet = new Set(ids);
    let removed = 0;
    const ok = store.commit(opts.ripple ? 'Ripple delete' : 'Удалить клипы', function (proj) {
      for (const track of proj.tracks) {
        const gone = track.clips.filter(function (c) { return idSet.has(c.id); });
        if (!gone.length) continue;
        removed += gone.length;
        if (opts.ripple) {
          const keep = track.clips.filter(function (c) { return !idSet.has(c.id); });
          for (const c of keep) {
            let shift = 0;
            for (const r of gone) if (r.start < c.start) shift += r.duration;
            c.start = Math.max(0, c.start - shift);
          }
          track.clips = keep.sort(function (a, b) { return a.start - b.start; });
        } else {
          track.clips = track.clips.filter(function (c) { return !idSet.has(c.id); });
        }
      }
    }, { source: 'actions' });
    if (ok) {
      store.clearSelection();
      Vibe.toast(opts.ripple ? 'Удалено с раздвижкой: ' + removed : 'Удалено клипов: ' + removed, 'success');
    }
    return ok;
  }

  function duplicateSelected(store, state) {
    const ids = store.selectedClipIds.slice();
    if (!ids.length) { Vibe.toast('Сначала выберите клип для дублирования', 'warn'); return false; }
    const newIds = [];
    store.commit('Дублировать клипы', function (proj) {
      for (const id of ids) {
        const f = store.findClipIn(proj, id);
        if (!f || f.track.locked) continue;
        const copy = U.clone(f.clip);
        copy.id = U.uid('clip');
        copy.start = findFreeStart(f.track.clips, f.clip.start + f.clip.duration, f.clip.duration);
        copy.name = f.clip.name + ' (копия)';
        f.track.clips.push(copy);
        f.track.clips.sort(function (a, b) { return a.start - b.start; });
        newIds.push(copy.id);
      }
    }, { source: 'actions' });
    if (newIds.length) {
      store.select(newIds);
      Vibe.toast('Дублировано клипов: ' + newIds.length, 'success');
      return true;
    }
    Vibe.toast('Не удалось дублировать: дорожка заблокирована', 'warn');
    return false;
  }

  function addMarker(store, state) {
    const total = U.projectDuration(store.project);
    if (total <= 0.01) { Vibe.toast('Сначала добавьте клипы на таймлайн', 'warn'); return null; }
    const time = U.clamp(state.currentTime || 0, 0, total);
    if (store.project.markers.some(function (m) { return Math.abs(m.time - time) < 0.05; })) {
      Vibe.toast('Метка здесь уже есть', 'info');
      return null;
    }
    const marker = {
      id: U.uid('mark'), time: time,
      label: 'Метка ' + (store.project.markers.length + 1),
      color: MARKER_COLORS[store.project.markers.length % MARKER_COLORS.length]
    };
    store.commit('Добавить метку', function (proj) {
      proj.markers.push(marker);
      proj.markers.sort(function (a, b) { return a.time - b.time; });
    }, { source: 'actions' });
    Vibe.toast('Метка добавлена на ' + U.fmtTime(time), 'success');
    return marker;
  }

  function removeMarker(store, markerId) {
    store.commit('Удалить метку', function (proj) {
      proj.markers = proj.markers.filter(function (m) { return m.id !== markerId; });
    }, { source: 'actions' });
  }

  /** I / O: подрезать выбранный клип до курсора (начало или конец). */
  function trimToPlayhead(store, state, side) {
    if (store.selectedClipIds.length !== 1) { Vibe.toast('Выберите один клип на таймлайне', 'warn'); return false; }
    const f = store.findClip(store.selectedClipIds[0]);
    if (!f) return false;
    if (f.track.locked) { Vibe.toast('Дорожка заблокирована', 'warn'); return false; }
    const clip = f.clip, t = state.currentTime || 0;
    const start = clip.start, end = clip.start + clip.duration;
    if (!(t > start + 0.05 && t < end - 0.05)) {
      Vibe.toast('Курсор должен находиться внутри выбранного клипа', 'warn');
      return false;
    }
    const clipId = clip.id;
    const ok = store.commit(side === 'in' ? 'Подрезка начала (I)' : 'Подрезка конца (O)', function (proj) {
      const g = store.findClipIn(proj, clipId);
      if (!g) return;
      const c = g.clip;
      const sp = Math.max(0.01, c.speed || 1);
      if (side === 'in') {
        const delta = t - c.start;
        c.in = (Number(c.in) || 0) + delta * sp;
        c.start = t;
        c.duration = c.duration - delta;
        c.fadeIn = Math.min(c.fadeIn || 0, c.duration);
        c.fadeOut = Math.min(c.fadeOut || 0, c.duration);
        c.keyframes = (c.keyframes || []).map(function (k) { return Object.assign({}, k, { time: k.time - delta }); })
          .filter(function (k) { return k.time >= -1e-6; }).map(function (k) { k.time = Math.max(0, k.time); return k; });
      } else {
        c.duration = t - c.start;
        c.fadeIn = Math.min(c.fadeIn || 0, c.duration);
        c.fadeOut = Math.min(c.fadeOut || 0, c.duration);
        c.keyframes = (c.keyframes || []).filter(function (k) { return k.time <= c.duration + 1e-6; });
      }
    }, { source: 'actions' });
    if (ok) Vibe.toast(side === 'in' ? 'Начало клипа подрезано' : 'Конец клипа подрезан', 'success');
    return ok;
  }

  Vibe.actions = {
    findFreeStart: findFreeStart, isOverlapping: isOverlapping,
    addAsset: addAsset, addText: addText, splitAtPlayhead: splitAtPlayhead,
    deleteSelected: deleteSelected, duplicateSelected: duplicateSelected,
    addMarker: addMarker, removeMarker: removeMarker, trimToPlayhead: trimToPlayhead
  };
})();
