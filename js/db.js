/* VibeCut — локальное хранилище: IndexedDB для медиа-блобов и настроек.
   Если IndexedDB недоступен (например, file:// в некоторых браузерах), приложение
   продолжает работать, но медиа не переживёт перезагрузку страницы. */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});
  const DB_NAME = 'vibecut-db';
  const DB_VERSION = 1;
  let dbPromise = null;
  let available = null;

  function open() {
    if (!('indexedDB' in window)) { available = false; return Promise.resolve(null); }
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      let req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); }
      catch (e) { available = false; resolve(null); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = function () { available = true; resolve(req.result); };
      req.onerror = function () { available = false; console.warn('[VibeCut] IndexedDB недоступен:', req.error); resolve(null); };
      req.onblocked = function () { available = false; resolve(null); };
    });
    return dbPromise;
  }

  function put(storeName, key, value) {
    return open().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).put(value, key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { console.warn('[VibeCut] IDB put:', e); resolve(false); }
      });
    });
  }

  function get(storeName, key) {
    return open().then(function (db) {
      if (!db) return undefined;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { resolve(undefined); };
        } catch (e) { resolve(undefined); }
      });
    });
  }

  function del(storeName, key) {
    return open().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).delete(key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    });
  }

  Vibe.db = {
    open: open,
    putMedia: function (id, blob) { return put('media', id, blob); },
    getMedia: function (id) { return get('media', id); },
    deleteMedia: function (id) { return del('media', id); },
    putKV: function (key, value) { return put('kv', key, value); },
    getKV: function (key) { return get('kv', key); },
    deleteKV: function (key) { return del('kv', key); },
    isAvailable: function () { return available; }
  };
})();
