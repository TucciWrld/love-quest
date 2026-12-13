/* LOVE QUEST — local persistence (IndexedDB)
 * Owner: Doer 3. Plain script (no modules, no build). Exposes window.LQ.db.
 *
 * Database: lovequest, version 1
 *   accounts  keyPath id            index usernameLower (unique), byCreated
 *   quests    keyPath id            index ownerId, byCreated
 *   results   keyPath id            index ownerId, byQuest, byCreated
 *   meta      keyPath key
 *
 * Conventions
 *  - Every method is async (returns a Promise) and rejects with an Error.
 *  - If IndexedDB is missing or blocked (private mode) methods reject with
 *    Error('IndexedDB is not available in this browser') — never silently.
 *  - Nothing here touches the DOM.
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};

  var DB_NAME = 'lovequest';
  var DB_VERSION = 1;
  var STORES = {
    accounts: { keyPath: 'id', indexes: [
      { name: 'usernameLower', keyPath: 'usernameLower', unique: true },
      { name: 'byCreated', keyPath: 'createdAt', unique: false }
    ] },
    quests: { keyPath: 'id', indexes: [
      { name: 'ownerId', keyPath: 'ownerId', unique: false },
      { name: 'byCreated', keyPath: 'createdAt', unique: false }
    ] },
    results: { keyPath: 'id', indexes: [
      { name: 'ownerId', keyPath: 'ownerId', unique: false },
      { name: 'byQuest', keyPath: 'questId', unique: false },
      { name: 'byCreated', keyPath: 'createdAt', unique: false }
    ] },
    meta: { keyPath: 'key', indexes: [] }
  };
  var STORE_NAMES = Object.keys(STORES);

  var UNAVAILABLE = 'IndexedDB is not available in this browser';

  var openPromise = null;

  function factory() {
    try {
      if (typeof indexedDB !== 'undefined' && indexedDB) return indexedDB;
    } catch (e) { /* ignore */ }
    try {
      if (typeof window !== 'undefined' && window.indexedDB) return window.indexedDB;
    } catch (e2) { /* ignore */ }
    return null;
  }

  function unavailable() {
    return new Error(UNAVAILABLE);
  }

  function isUnavailableError(err) {
    if (!err) return false;
    var name = err.name || '';
    return name === 'SecurityError' || name === 'NotSupportedError' ||
      name === 'InvalidStateError' || /indexeddb/i.test(String(err.message || ''));
  }

  function assertStore(store) {
    if (STORE_NAMES.indexOf(store) === -1) throw new Error('Unknown store: ' + store);
  }

  function open() {
    if (openPromise) return openPromise;
    var idb = factory();
    if (!idb) {
      openPromise = Promise.reject(unavailable());
      return openPromise;
    }
    openPromise = new Promise(function (resolve, reject) {
      var request;
      try {
        request = idb.open(DB_NAME, DB_VERSION);
      } catch (e) {
        return reject(isUnavailableError(e) ? unavailable() : new Error('Could not open the local database: ' + (e && e.message ? e.message : e)));
      }
      request.onupgradeneeded = function (event) {
        var db = request.result;
        Object.keys(STORES).forEach(function (name) {
          var spec = STORES[name];
          var store = db.objectStoreNames.contains(name)
            ? request.transaction.objectStore(name)
            : db.createObjectStore(name, { keyPath: spec.keyPath });
          spec.indexes.forEach(function (idx) {
            if (!store.indexNames.contains(idx.name)) {
              store.createIndex(idx.name, idx.keyPath, { unique: !!idx.unique });
            }
          });
        });
        if (event && event.oldVersion < 1) {
          try {
            request.transaction.objectStore('meta').put({ key: 'schema', value: 1, at: Date.now() });
          } catch (e) { /* non fatal */ }
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () {
        reject(isUnavailableError(request.error) ? unavailable()
          : new Error('Could not open the local database: ' + (request.error && request.error.message ? request.error.message : 'unknown error')));
      };
      request.onblocked = function () { reject(new Error('The local database is open in another tab. Close it and try again.')); };
    }).catch(function (err) {
      openPromise = null;
      throw err;
    });
    return openPromise;
  }

  /* Run `work(transaction)` and resolve with whatever it returns once the
   * transaction completes. Requests are wrapped by `req()`. */
  function tx(names, mode, work) {
    if (typeof names === 'string') names = [names];
    names.forEach(assertStore);
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t;
        try {
          t = db.transaction(names, mode);
        } catch (e) {
          return reject(e);
        }
        var done = false;
        var failure = null;
        function fail(err) {
          if (done) return;
          done = true;
          failure = err || failure || (t.error || new Error('Transaction failed'));
          try { t.abort(); } catch (e) { /* already aborting */ }
          reject(failure);
        }
        t.oncomplete = function () {
          if (done) return;
          done = true;
          resolve(value);
        };
        t.onabort = function () {
          if (done) return;
          done = true;
          reject(failure || t.error || new Error('Transaction aborted'));
        };
        t.onerror = function (event) {
          failure = failure || (event && event.target && event.target.error) || t.error;
        };
        var value;
        var out;
        try {
          out = work(t);
        } catch (e) {
          return fail(e);
        }
        Promise.resolve(out).then(function (v) {
          value = v;
        }, fail);
      });
    });
  }

  function req(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error('Request failed')); };
    });
  }

  function sortByCreatedDesc(list) {
    return (list || []).slice().sort(function (a, b) {
      return (b && b.createdAt ? b.createdAt : 0) - (a && a.createdAt ? a.createdAt : 0);
    });
  }

  function stripPlaintext(record) {
    if (!record || typeof record !== 'object') return record;
    var copy = {};
    Object.keys(record).forEach(function (k) {
      if (k === 'password') return; // never export plaintext, even if some caller stored it
      copy[k] = record[k];
    });
    return copy;
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function validateRecord(store, rec, i) {
    if (!isPlainObject(rec)) throw new Error('Invalid backup file: ' + store + '[' + i + '] is not an object');
    var keyField = store === 'meta' ? 'key' : 'id';
    if (typeof rec[keyField] !== 'string' || !rec[keyField]) {
      throw new Error('Invalid backup file: ' + store + '[' + i + '] is missing "' + keyField + '"');
    }
    if (store === 'accounts' && typeof rec.usernameLower !== 'string') {
      throw new Error('Invalid backup file: accounts[' + i + '] is missing "usernameLower"');
    }
    if ((store === 'quests' || store === 'results') && typeof rec.ownerId !== 'string') {
      throw new Error('Invalid backup file: ' + store + '[' + i + '] is missing "ownerId"');
    }
    return rec;
  }

  var api = {
    DB_NAME: DB_NAME,
    VERSION: DB_VERSION,
    STORES: STORE_NAMES,

    open: open,

    get: function (store, key) {
      assertStore(store);
      if (key === undefined || key === null) return Promise.reject(new Error('Missing key for ' + store));
      return tx(store, 'readonly', function (t) { return req(t.objectStore(store).get(key)); })
        .then(function (v) { return v === undefined ? null : v; });
    },

    put: function (store, obj) {
      assertStore(store);
      if (!isPlainObject(obj)) return Promise.reject(new Error('Cannot save an empty ' + store + ' record'));
      return tx(store, 'readwrite', function (t) { return req(t.objectStore(store).put(obj)); })
        .then(function () { return obj; });
    },

    del: function (store, key) {
      assertStore(store);
      if (key === undefined || key === null) return Promise.reject(new Error('Missing key for ' + store));
      return tx(store, 'readwrite', function (t) { return req(t.objectStore(store)['delete'](key)); })
        .then(function () { return true; });
    },

    all: function (store) {
      assertStore(store);
      return tx(store, 'readonly', function (t) { return req(t.objectStore(store).getAll()); })
        .then(function (v) { return v || []; });
    },

    getAllByIndex: function (store, index, value) {
      assertStore(store);
      return tx(store, 'readonly', function (t) {
        var idx = t.objectStore(store).index(index); // throws NotFoundError on bad index
        return req(value === undefined ? idx.getAll() : idx.getAll(value));
      }).then(function (v) { return v || []; });
    },

    clear: function (store) {
      assertStore(store);
      return tx(store, 'readwrite', function (t) { return req(t.objectStore(store).clear()); })
        .then(function () { return true; });
    },

    /* ---- accounts ---- */
    getAccount: function (id) {
      return api.get('accounts', id);
    },

    getAccountByUsername: function (username) {
      var lower = String(username == null ? '' : username).trim().toLowerCase();
      if (!lower) return Promise.resolve(null);
      return api.getAllByIndex('accounts', 'usernameLower', lower).then(function (rows) {
        return rows && rows.length ? rows[0] : null;
      });
    },

    putAccount: function (account) {
      if (!isPlainObject(account) || typeof account.id !== 'string' || !account.id) {
        return Promise.reject(new Error('Cannot save an account without an id'));
      }
      if (typeof account.usernameLower !== 'string') {
        return Promise.reject(new Error('Cannot save an account without usernameLower'));
      }
      return api.put('accounts', account).catch(function (err) {
        if (err && (err.name === 'ConstraintError' || err.name === 'DataError')) {
          throw new Error('That username is already taken');
        }
        throw err;
      });
    },

    /* Removes the account plus every quest and result it owns. */
    deleteAccountCascade: function (id) {
      if (!id) return Promise.reject(new Error('Missing account id'));
      return tx(['accounts', 'quests', 'results'], 'readwrite', function (t) {
        var quests = t.objectStore('quests').index('ownerId');
        var results = t.objectStore('results').index('ownerId');
        return Promise.all([
          req(quests.getAllKeys(id)),
          req(results.getAllKeys(id))
        ]).then(function (keys) {
          keys[0].forEach(function (k) { t.objectStore('quests')['delete'](k); });
          keys[1].forEach(function (k) { t.objectStore('results')['delete'](k); });
          t.objectStore('accounts')['delete'](id);
          return { quests: keys[0].length, results: keys[1].length, account: 1 };
        });
      });
    },

    /* ---- quests ---- */
    listQuests: function (ownerId) {
      return api.getAllByIndex('quests', 'ownerId', ownerId).then(sortByCreatedDesc);
    },

    getQuest: function (id) {
      return api.get('quests', id);
    },

    putQuest: function (quest) {
      return api.put('quests', quest);
    },

    /* Removes a quest. Results made from it stay: they carry their own copy of
     * the questions and answers, and deleting a quest should not erase memories. */
    deleteQuest: function (id) {
      if (!id) return Promise.reject(new Error('Missing quest id'));
      return tx('quests', 'readwrite', function (t) {
        t.objectStore('quests')['delete'](id);
        return { quest: 1 };
      });
    },

    /* ---- results ---- */
    listResults: function (ownerId) {
      return api.getAllByIndex('results', 'ownerId', ownerId).then(sortByCreatedDesc);
    },

    getResult: function (id) {
      return api.get('results', id);
    },

    putResult: function (result) {
      return api.put('results', result);
    },

    /* ---- backup ---- */
    exportAll: function () {
      return tx(STORE_NAMES, 'readonly', function (t) {
        return Promise.all(STORE_NAMES.map(function (name) {
          return req(t.objectStore(name).getAll());
        }));
      }).then(function (lists) {
        var out = {
          app: 'lovequest',
          version: DB_VERSION,
          exportedAt: new Date().toISOString(),
          accounts: lists[0] || [],
          quests: lists[1] || [],
          results: lists[2] || [],
          meta: lists[3] || []
        };
        out.accounts = out.accounts.map(stripPlaintext);
        out.quests = out.quests.map(stripPlaintext);
        out.results = out.results.map(stripPlaintext);
        return out;
      });
    },

    /* Validates the whole backup before writing anything. merge:true (default)
     * overwrites records with the same key and keeps the rest; merge:false
     * replaces the local data entirely. Returns {accounts,quests,results,meta,total}. */
    importAll: function (obj, opts) {
      var merge = !opts || opts.merge !== false;
      if (!isPlainObject(obj)) return Promise.reject(new Error('Invalid backup file: expected an object'));
      var lists = {};
      var names = ['accounts', 'quests', 'results', 'meta'];
      for (var i = 0; i < names.length; i++) {
        var name = names[i];
        var list = obj[name] === undefined || obj[name] === null ? [] : obj[name];
        if (!Array.isArray(list)) return Promise.reject(new Error('Invalid backup file: "' + name + '" must be an array'));
        try {
          lists[name] = list.map(function (rec, j) { return validateRecord(name, rec, j); });
        } catch (e) {
          return Promise.reject(e);
        }
      }
      if (obj.version !== undefined && obj.version !== DB_VERSION) {
        return Promise.reject(new Error('Invalid backup file: unsupported version ' + obj.version));
      }
      return tx(names, 'readwrite', function (t) {
        if (!merge) names.forEach(function (name) { t.objectStore(name).clear(); });
        names.forEach(function (name) {
          lists[name].forEach(function (rec) {
            t.objectStore(name).put(name === 'accounts' ? stripPlaintext(rec) : rec);
          });
        });
        return {
          accounts: lists.accounts.length,
          quests: lists.quests.length,
          results: lists.results.length,
          meta: lists.meta.length,
          total: lists.accounts.length + lists.quests.length + lists.results.length + lists.meta.length
        };
      }).catch(function (err) {
        if (err && err.name === 'ConstraintError') throw new Error('That backup has duplicate usernames');
        if (err && err.name === 'DataError') throw new Error('Invalid backup file: a record has the wrong shape');
        throw err;
      });
    },

    clearAll: function () {
      return tx(STORE_NAMES, 'readwrite', function (t) {
        STORE_NAMES.forEach(function (name) { t.objectStore(name).clear(); });
        return true;
      });
    },

    estimate: function () {
      var nav = typeof navigator !== 'undefined' ? navigator : null;
      if (!nav || !nav.storage || typeof nav.storage.estimate !== 'function') {
        return Promise.resolve({ supported: false, usage: null, quota: null, percent: null });
      }
      return nav.storage.estimate().then(function (e) {
        var usage = (e && e.usage) || 0;
        var quota = (e && e.quota) || 0;
        return {
          supported: true,
          usage: usage,
          quota: quota,
          percent: quota ? Math.round((usage / quota) * 1000) / 10 : null
        };
      }).catch(function () {
        return { supported: false, usage: null, quota: null, percent: null };
      });
    }
  };

  LQ.db = api;
})();
