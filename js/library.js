/* VibeCut — библиотека медиа: карточки ассетов, мини-волны, добавление на таймлайн, drag&drop */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const U = Vibe.utils;

  class Library {
    constructor(opts) {
      this.store = opts.store;
      this.els = opts.els;
      this.callbacks = opts.callbacks || {};
      this._sig = '';
      this._bind();
      this.store.on('project', () => this.render());
      Vibe.bus.on('asset:updated', () => this.render());
      Vibe.bus.on('asset:decoded', () => this.render());
    }

    _bind() {
      const list = this.els.list;
      list.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-add-asset]');
        if (!btn) return;
        e.stopPropagation();
        if (this.callbacks.onAddAsset) this.callbacks.onAddAsset(btn.dataset.addAsset);
      });
      list.addEventListener('dblclick', (e) => {
        if (e.target.closest('[data-add-asset]')) return;
        const card = e.target.closest('.asset-card');
        if (!card || card.classList.contains('missing')) return;
        if (this.callbacks.onAddAsset) this.callbacks.onAddAsset(card.dataset.assetId);
      });
      list.addEventListener('dragstart', (e) => {
        const card = e.target.closest('.asset-card');
        if (!card) return;
        if (card.classList.contains('missing')) { e.preventDefault(); return; }
        const id = card.dataset.assetId;
        try {
          e.dataTransfer.setData('application/x-vibecut-asset', id);
          e.dataTransfer.setData('text/plain', id);
          e.dataTransfer.effectAllowed = 'copy';
        } catch (err) { /* noop */ }
        card.classList.add('dragging');
      });
      list.addEventListener('dragend', (e) => {
        const card = e.target.closest('.asset-card');
        if (card) card.classList.remove('dragging');
      });
    }

    _signature() {
      const p = this.store.project;
      const rtSig = p.assets.map(function (a) {
        const rt = Vibe.media.runtime[a.id] || {};
        return (rt.thumb ? 't' : '-') + (rt.peaks ? 'p' : '-') + (rt.url ? 'u' : '-');
      }).join('');
      return p.assets.map(function (a) { return a.id + ':' + a.name + ':' + a.duration; }).join('|') + '#' + rtSig;
    }

    render() {
      const sig = this._signature();
      if (sig === this._sig) return;
      this._sig = sig;
      const p = this.store.project;
      const list = this.els.list;
      if (!p.assets.length) {
        list.innerHTML = '<div class="list-empty">' +
          '<span class="ic" data-icon="film"></span>' +
          '<strong>Библиотека пуста</strong>' +
          '<span>Нажмите «Импорт» или перетащите видео, музыку и картинки в окно редактора.</span>' +
          '</div>';
        return;
      }
      list.innerHTML = p.assets.map((a) => this._cardHTML(a)).join('');
      this._drawAssetWaves();
    }

    _cardHTML(a) {
      const rt = Vibe.media.runtime[a.id] || {};
      const missing = !rt.url;
      const typeLabel = U.typeLabel(a.type);
      const durText = a.type === 'image' ? 'IMG' : U.fmtShort(a.duration);
      const iconName = U.typeIcon(a.type);
      let thumbInner;
      if (rt.thumb) thumbInner = '<img src="' + rt.thumb + '" alt="">';
      else if (a.type === 'audio' && (rt.peaks || rt.url)) thumbInner = '<canvas class="asset-wave" data-asset="' + a.id + '"></canvas><span class="asset-wave-ico">' + Vibe.icon('music', 18) + '</span>';
      else thumbInner = '<span class="asset-ph-ico">' + Vibe.icon(iconName, 26) + '</span>';
      const sub = missing ? 'файл не найден — импортируйте заново'
        : (a.type === 'audio' ? U.fmtTime(a.duration) + ' · ' + U.humanSize(a.size)
          : (a.width ? a.width + '×' + a.height + ' · ' : '') + U.humanSize(a.size));
      const tip = a.name + '\n' + typeLabel + ' · ' + U.fmtTime(a.duration) + '\nДвойной клик или «+» — добавить на таймлайн в позицию курсора. Перетащите карточку на нужную дорожку.';
      return '<div class="asset-card type-' + a.type + (missing ? ' missing' : '') + '" draggable="' + (missing ? 'false' : 'true') + '" data-asset-id="' + a.id + '" title="' + U.escapeHtml(tip) + '">' +
        '<div class="asset-thumb' + (rt.thumb ? ' has-img' : '') + '">' + thumbInner +
          '<span class="asset-badge">' + typeLabel + '</span>' +
          '<span class="asset-dur">' + durText + '</span>' +
        '</div>' +
        '<div class="asset-info">' +
          '<div class="asset-name">' + U.escapeHtml(a.name) + '</div>' +
          '<div class="asset-sub">' + U.escapeHtml(sub) + '</div>' +
        '</div>' +
        '<button type="button" class="asset-add" data-add-asset="' + a.id + '" title="Добавить на таймлайн">' + Vibe.icon('plus', 16) + '</button>' +
      '</div>';
    }

    _drawAssetWaves() {
      const p = this.store.project;
      this.els.list.querySelectorAll('canvas.asset-wave').forEach(function (cv) {
        const id = cv.dataset.asset;
        const rt = Vibe.media.runtime[id];
        if (!rt || !rt.peaks) return;
        const rect = cv.getBoundingClientRect();
        const W = Math.max(120, Math.round(rect.width || 200));
        const H = Math.max(36, Math.round(rect.height || 54));
        cv.width = W; cv.height = H;
        const c = cv.getContext('2d');
        c.clearRect(0, 0, W, H);
        c.fillStyle = 'rgba(255,255,255,0.55)';
        const peaks = rt.peaks;
        const cols = 48;
        for (let i = 0; i < cols; i++) {
          const a = Math.floor(i / cols * peaks.length);
          const b = Math.max(a + 1, Math.floor((i + 1) / cols * peaks.length));
          let mx = 0;
          for (let j = a; j < Math.min(b, peaks.length); j++) if (peaks[j] > mx) mx = peaks[j];
          const bh = Math.max(2, mx * (H - 8));
          const bw = Math.max(2, Math.floor(W / cols) - 2);
          c.fillRect(Math.floor(i * W / cols), (H - bh) / 2, bw, bh);
        }
      });
    }
  }

  Vibe.Library = Library;
})();
