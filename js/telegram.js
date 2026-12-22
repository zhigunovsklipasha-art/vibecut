/* ============================================================
 *  Telegram Mini App — обвязка VibeCut
 *
 *  Подключается после utils.js (нужен Vibe.modal) и до app.js.
 *  Вне Telegram модуль молча ничего не делает: приложение
 *  продолжает работать как обычная веб-страница.
 * ============================================================ */
(function () {
  'use strict';

  var tg = (window.Telegram && window.Telegram.WebApp) ? window.Telegram.WebApp : null;

  function haptic(kind) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (kind === 'error') tg.HapticFeedback.notificationOccurred('error');
      else if (kind === 'success') tg.HapticFeedback.notificationOccurred('success');
      else if (kind === 'warning') tg.HapticFeedback.notificationOccurred('warning');
      else if (kind === 'heavy') tg.HapticFeedback.impactOccurred('heavy');
      else tg.HapticFeedback.impactOccurred('light');
    } catch (e) {
      // гаптика необязательна
    }
  }

  // Кнопка «Назад» нужна только когда открыто модальное окно.
  function syncBackButton() {
    if (!tg || !tg.BackButton) return;
    try {
      var open = window.Vibe && Vibe.modal && Vibe.modal.isOpen && Vibe.modal.isOpen();
      if (open) tg.BackButton.show();
      else tg.BackButton.hide();
    } catch (e) {}
  }

  function init() {
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor('#12151f');
      if (tg.setBackgroundColor) tg.setBackgroundColor('#0b0d13');

      if (tg.BackButton) {
        tg.BackButton.onClick(function () {
          var closed = false;
          try {
            if (window.Vibe && Vibe.modal && Vibe.modal.isOpen && Vibe.modal.isOpen()) {
              Vibe.modal.close();
              closed = true;
            }
          } catch (e) {}
          if (!closed) {
            try { tg.close(); } catch (e) {}
          }
        });
      }

      // Следим за окнами: BackButton появляется вместе с модальным.
      try {
        if (window.Vibe && Vibe.modal && Vibe.modal.open && Vibe.modal.close) {
          var open = Vibe.modal.open;
          var close = Vibe.modal.close;
          Vibe.modal.open = function () {
            var modal = open.apply(this, arguments);
            setTimeout(syncBackButton, 0);
            return modal;
          };
          Vibe.modal.close = function () {
            var res = close.apply(this, arguments);
            setTimeout(syncBackButton, 0);
            return res;
          };
        }
      } catch (e) {}

      syncBackButton();
    } catch (e) {
      // Вне Telegram часть методов может быть недоступна — работаем дальше.
    }
  }

  window.VibeTelegram = {
    tg: tg,
    init: init,
    haptic: haptic,
    syncBackButton: syncBackButton
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
