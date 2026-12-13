/* LOVE QUEST — storage adapter layer
 * Owner: Doer 3. Plain script. Exposes window.LQ.storage.
 *
 * Why: the whole app talks to storage through one documented interface, so a
 * future synced backend can be dropped in without touching any view code, and
 * the UI can honestly tell the user where their answers live.
 *
 * Adapter interface
 *   {
 *     name: 'local',                     // stable id
 *     label: 'This device',              // human label for the banner
 *     capabilities: { persist, sync, share },   // booleans, honest flags
 *     async saveQuest(q), async getQuest(id), async listQuests(ownerId),
 *     async saveResult(r), async getResult(id), async listResults(ownerId),
 *     async deleteQuest(id), async exportAll(), async importAll(data), async clear()
 *   }
 *
 * Built-ins: 'local' (IndexedDB via LQ.db, this device only) and 'link'
 * (stateless: builds/parses share links, saves nothing).
 * Default active adapter: 'local'.
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};

  var PREF_KEY = 'lq.storage.adapter';
  var PAYLOAD_VERSION = 1;

  var adapters = {};
  var order = [];
  var activeName = 'local';

  /* ------------------------------------------------------------------ *
   * base64url helpers (no deps, work from file://)                      *
   * ------------------------------------------------------------------ */
  function utf8encode(str) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(str);
    var s = unescape(encodeURIComponent(str));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function utf8decode(bytes) {
    if (typeof TextDecoder === 'function') return new TextDecoder().decode(bytes);
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }

  function bytesToBase64(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    if (typeof btoa === 'function') return btoa(bin);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    throw new Error('This browser cannot encode links');
  }

  function base64ToBytes(b64) {
    var raw, out, i;
    if (typeof atob === 'function') {
      raw = atob(b64);
      out = new Uint8Array(raw.length);
      for (i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    throw new Error('This browser cannot decode links');
  }

  function encodePayload(obj) {
    var bytes = utf8encode(JSON.stringify(obj));
    return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodePayload(token) {
    var b64 = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    var json = utf8decode(base64ToBytes(b64));
    var parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid link payload');
    return parsed;
  }

  function baseUrl() {
    try {
      if (typeof location !== 'undefined' && location && location.href) {
        return location.href.split('#')[0];
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  /* ------------------------------------------------------------------ *
   * Shared payload shape for #q= links (see SPEC.md)                    *
   * ------------------------------------------------------------------ */
  function makePayload(kind, quest, partner) {
    var q = quest || {};
    return {
      v: PAYLOAD_VERSION,
      t: kind === 'reply' || kind === 'result' ? kind : 'instant',
      quest: {
        id: q.id || null,
        title: q.title || '',
        category: q.category || '',
        intro: q.intro || '',
        anonymous: !!q.anonymous,
        expiresAt: q.expiresAt || null,
        createdAt: q.createdAt || null,
        questions: Array.isArray(q.questions) ? q.questions : [],
        answers: q.answers && typeof q.answers === 'object' ? q.answers : null
      },
      partner: partner && typeof partner === 'object' ? partner : null
    };
  }

  /* Prefer sharing.js (LQ.share) once it is loaded; fall back to inline
   * JSON + base64url so the adapter works on its own. */
  function buildLink(payloadOrQuest, kind) {
    var payload = payloadOrQuest && payloadOrQuest.v && payloadOrQuest.quest
      ? payloadOrQuest
      : makePayload(kind || 'instant', payloadOrQuest);
    var share = window.LQ && window.LQ.share;
    if (share && typeof share.buildLink === 'function') {
      try {
        var link = share.buildLink(payload);
        if (typeof link === 'string' && link) return link;
      } catch (e) { /* fall back below */ }
    }
    return baseUrl() + '#q=' + encodePayload(payload);
  }

  function parseLink(url) {
    var text = typeof url === 'string' && url ? url : (typeof location !== 'undefined' && location.hash) || '';
    var idx = text.indexOf('#/join?quest=');
    var token = null;
    if (idx !== -1) {
      token = text.slice(idx + '#/join?quest='.length);
    } else {
      var q = text.indexOf('#q=');
      if (q !== -1) token = text.slice(q + 3);
    }
    if (!token) throw new Error('That link does not contain a LOVE QUEST payload');
    token = token.split('&')[0].trim();
    var share = window.LQ && window.LQ.share;
    if (share && typeof share.decodePayload === 'function') {
      try {
        return share.decodePayload(token);
      } catch (e) { /* fall back below */ }
    }
    return decodePayload(token);
  }

  /* ------------------------------------------------------------------ *
   * Built-in: local (IndexedDB)                                         *
   * ------------------------------------------------------------------ */
  function database() {
    if (!window.LQ || !window.LQ.db) throw new Error('Local database is unavailable in this browser');
    return window.LQ.db;
  }

  var localAdapter = {
    name: 'local',
    label: 'This device',
    capabilities: { persist: true, sync: false, share: true },
    saveQuest: function (q) { return database().putQuest(q); },
    getQuest: function (id) { return database().getQuest(id); },
    listQuests: function (ownerId) { return database().listQuests(ownerId); },
    saveResult: function (r) { return database().putResult(r); },
    getResult: function (id) { return database().getResult(id); },
    listResults: function (ownerId) { return database().listResults(ownerId); },
    deleteResult: function (id) { return database().del('results', id); },
    deleteQuest: function (id) { return database().deleteQuest(id); },
    exportAll: function () { return database().exportAll(); },
    importAll: function (data, opts) { return database().importAll(data, opts); },
    clear: function () { return database().clearAll(); }
  };

  /* ------------------------------------------------------------------ *
   * Built-in: link (stateless share links)                              *
   * ------------------------------------------------------------------ */
  var linkAdapter = {
    name: 'link',
    label: 'Share link only',
    capabilities: { persist: false, sync: false, share: true },
    buildLink: buildLink,
    parseLink: parseLink,
    encodePayload: encodePayload,
    decodePayload: decodePayload,
    /* Nothing is stored, so saves answer with the link to hand over. */
    saveQuest: function (q) {
      var payload = makePayload('instant', q);
      return Promise.resolve({ ok: true, persisted: false, link: buildLink(payload), payload: payload });
    },
    getQuest: function () { return Promise.resolve(null); },
    listQuests: function () { return Promise.resolve([]); },
    saveResult: function (r) {
      var payload = makePayload('result', (r && r.quest) || null, (r && r.partner) || null);
      return Promise.resolve({ ok: true, persisted: false, link: buildLink(payload), payload: payload });
    },
    getResult: function () { return Promise.resolve(null); },
    listResults: function () { return Promise.resolve([]); },
    deleteResult: function () { return Promise.resolve({ ok: true, persisted: false }); },
    deleteQuest: function () { return Promise.resolve({ ok: true, persisted: false }); },
    exportAll: function () {
      return Promise.resolve({
        app: 'lovequest',
        version: PAYLOAD_VERSION,
        exportedAt: new Date().toISOString(),
        adapter: 'link',
        accounts: [],
        quests: [],
        results: [],
        meta: []
      });
    },
    importAll: function () {
      return Promise.resolve({ accounts: 0, quests: 0, results: 0, meta: 0, total: 0, persisted: false });
    },
    clear: function () { return Promise.resolve({ ok: true, persisted: false }); }
  };

  /* ------------------------------------------------------------------ *
   * RemoteAdapter TEMPLATE — deliberately not registered.
   *
   * This is where a free serverless endpoint (e.g. Cloudflare Worker,
   * Netlify/Vercel function, Supabase RPC) would plug in. Rules:
   *   - NEVER embed API keys, tokens or service-role secrets in a static
   *     app: anything in this file ships to every visitor's browser.
   *   - Keep only the public endpoint URL here; if auth is needed, the user
   *     pastes their own token at runtime and it stays in memory.
   *   - Export/import must stay plain JSON so local and remote profiles can
   *     be moved between each other.
   *   - Set capabilities honestly; the transparency banner reads them.
   *
   * To use it: copy the object below into your own script, fill the TODOs,
   * then LQ.storage.register(myRemoteAdapter).
   * ------------------------------------------------------------------ */
  function remoteAdapterTemplate(endpoint) {
    var base = typeof endpoint === 'string' ? endpoint.replace(/\/+$/, '') : '';
    function notWired() {
      return Promise.reject(new Error('RemoteAdapter is only a template — connect your serverless endpoint first'));
    }
    function request(path, init) {
      if (!base) return notWired();
      var opts = init || {};
      opts.headers = { 'Content-Type': 'application/json' };
      /* If you need a user token, read it from memory at call time. Never
         hardcode it here and never put it in localStorage. */
      return fetch(base + path, opts).then(function (res) {
        if (!res.ok) throw new Error('Remote storage error ' + res.status);
        return res.status === 204 ? null : res.json();
      });
    }
    return {
      name: 'remote-template',
      label: 'Remote (template)',
      capabilities: { persist: true, sync: true, share: true },
      saveQuest: function (q) { return request('/quests', { method: 'PUT', body: JSON.stringify(q) }); },
      getQuest: function (id) { return request('/quests/' + encodeURIComponent(id)); },
      listQuests: function (ownerId) { return request('/quests?owner=' + encodeURIComponent(ownerId)); },
      saveResult: function (r) { return request('/results', { method: 'PUT', body: JSON.stringify(r) }); },
      getResult: function (id) { return request('/results/' + encodeURIComponent(id)); },
      listResults: function (ownerId) { return request('/results?owner=' + encodeURIComponent(ownerId)); },
      deleteResult: function (id) { return request('/results/' + encodeURIComponent(id), { method: 'DELETE' }); },
      deleteQuest: function (id) { return request('/quests/' + encodeURIComponent(id), { method: 'DELETE' }); },
      exportAll: function () { return request('/export'); },
      importAll: function (data) { return request('/import', { method: 'POST', body: JSON.stringify(data) }); },
      clear: function () { return request('/all', { method: 'DELETE' }); }
    };
  }

  /* ------------------------------------------------------------------ *
   * Registry                                                            *
   * ------------------------------------------------------------------ */
  var REQUIRED = ['saveQuest', 'getQuest', 'listQuests', 'saveResult', 'getResult',
    'listResults', 'deleteQuest', 'deleteResult', 'exportAll', 'importAll', 'clear'];

  function validateAdapter(adapter) {
    if (!adapter || typeof adapter !== 'object') throw new Error('An adapter must be an object');
    if (typeof adapter.name !== 'string' || !adapter.name.trim()) throw new Error('An adapter needs a name');
    if (typeof adapter.label !== 'string' || !adapter.label.trim()) throw new Error('Adapter "' + adapter.name + '" needs a label');
    if (!adapter.capabilities || typeof adapter.capabilities !== 'object') {
      throw new Error('Adapter "' + adapter.name + '" needs capabilities');
    }
    ['persist', 'sync', 'share'].forEach(function (flag) {
      if (typeof adapter.capabilities[flag] !== 'boolean') {
        throw new Error('Adapter "' + adapter.name + '" must set capabilities.' + flag + ' to true or false');
      }
    });
    var missing = REQUIRED.filter(function (m) { return typeof adapter[m] !== 'function'; });
    if (missing.length) {
      throw new Error('Adapter "' + adapter.name + '" is missing: ' + missing.join(', '));
    }
    return adapter;
  }

  function register(adapter, opts) {
    validateAdapter(adapter);
    var replace = !!(opts && opts.replace);
    if (adapters[adapter.name] && !replace) {
      throw new Error('An adapter named "' + adapter.name + '" is already registered');
    }
    if (!adapters[adapter.name]) order.push(adapter.name);
    adapters[adapter.name] = adapter;
    return adapter;
  }

  function list() {
    return order.map(function (name) {
      var a = adapters[name];
      return {
        name: a.name,
        label: a.label,
        capabilities: {
          persist: !!a.capabilities.persist,
          sync: !!a.capabilities.sync,
          share: !!a.capabilities.share
        }
      };
    });
  }

  function adapterNote(a) {
    if (!a) return 'No storage adapter selected.';
    if (a.name === 'local') return 'Answers stay in this browser on this device. Nothing is sent anywhere.';
    if (a.name === 'link') return 'Nothing is saved on this device. Everything lives inside the link you share.';
    if (a.capabilities.sync) return 'Answers are saved and synced by ' + a.label + '.';
    if (a.capabilities.persist) return 'Answers are saved by ' + a.label + ', on this device only.';
    return 'Nothing is saved on this device.';
  }

  function describe(name) {
    var a = adapters[name || activeName];
    if (!a) throw new Error('Unknown storage adapter: ' + (name || activeName));
    return {
      name: a.name,
      label: a.label,
      persists: !!a.capabilities.persist,
      syncs: !!a.capabilities.sync,
      shares: !!a.capabilities.share,
      note: adapterNote(a)
    };
  }

  function readPref() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      return localStorage.getItem(PREF_KEY);
    } catch (e) { return null; }
  }

  function writePref(name) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) localStorage.setItem(PREF_KEY, name);
    } catch (e) { /* storage blocked, selection stays for this page only */ }
  }

  function setActive(name) {
    if (!adapters[name]) throw new Error('Unknown storage adapter: ' + name);
    activeName = name;
    writePref(name);
    return describe(name);
  }

  function getAdapter(name) {
    return adapters[name] || null;
  }

  function getActive() {
    return adapters[activeName] || localAdapter;
  }

  /* Register the built-ins and restore the last choice when possible. */
  register(localAdapter);
  register(linkAdapter);
  var pref = readPref();
  if (pref && adapters[pref]) activeName = pref;

  var api = {
    register: register,
    getAdapter: getAdapter,
    getActive: getActive,
    list: list,
    setActive: setActive,
    describe: describe,
    remoteAdapterTemplate: remoteAdapterTemplate,
    linkAdapter: linkAdapter,
    localAdapter: localAdapter,
    /* helpers the share/quest views may reuse */
    encodePayload: encodePayload,
    decodePayload: decodePayload
  };

  Object.defineProperty(api, 'active', {
    get: function () { return getActive(); },
    enumerable: true
  });
  Object.defineProperty(api, 'activeName', {
    get: function () { return activeName; },
    enumerable: true
  });

  LQ.storage = api;
})();
