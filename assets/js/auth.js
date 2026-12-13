/* LOVE QUEST — local accounts (PBKDF2 + Web Crypto)
 * Owner: Doer 3. Plain script. Exposes window.LQ.auth.
 *
 * Security notes
 *  - Passwords are never stored. Only PBKDF2-SHA256 (150 000 iterations,
 *    16-byte random salt) hashes are kept, inside IndexedDB on this device.
 *  - If crypto.subtle is missing (plain http://) every hashing call throws
 *    Error('This browser needs HTTPS (or localhost) to hash passwords safely').
 *    There is no plaintext fallback.
 *  - The session is only an account id in localStorage; currentUser() reloads
 *    the account from IndexedDB.
 *  - Returned user objects never contain passwordHash or salt.
 *
 * No DOM work happens here.
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};

  var PBKDF2_ITERATIONS = 150000;
  var HASH_BITS = 256;
  var SALT_BYTES = 16;
  var SESSION_KEY = 'lq.session.v1';
  var AVATAR_MAX_BYTES = 120 * 1024;
  var USERNAME_RE = /^[a-zA-Z0-9_.]{3,20}$/;
  var PASSWORD_MIN = 8;
  var PASSWORD_MAX = 200;

  var NO_CRYPTO = 'This browser needs HTTPS (or localhost) to hash passwords safely';
  var NO_DB = 'Local database is unavailable in this browser';

  function cryptoObj() {
    try {
      if (typeof crypto !== 'undefined' && crypto) return crypto;
    } catch (e) { /* ignore */ }
    try {
      if (typeof window !== 'undefined' && window.crypto) return window.crypto;
    } catch (e2) { /* ignore */ }
    return null;
  }

  function hasSubtle() {
    var c = cryptoObj();
    return !!(c && c.subtle && typeof c.subtle.deriveBits === 'function' &&
      typeof c.subtle.importKey === 'function');
  }

  function isSecureContext() {
    return hasSubtle();
  }

  function ensureCrypto() {
    if (!hasSubtle()) throw new Error(NO_CRYPTO);
    return cryptoObj();
  }

  function db() {
    if (!window.LQ || !window.LQ.db) throw new Error(NO_DB);
    return window.LQ.db;
  }

  function randomBytes(n) {
    var c = ensureCrypto();
    var bytes = new Uint8Array(n);
    if (typeof c.getRandomValues !== 'function') throw new Error(NO_CRYPTO);
    c.getRandomValues(bytes);
    return bytes;
  }

  /* ---- base64 (works in browsers and in Node for tests) ---- */
  function b64encode(bytes) {
    var i, bin = '';
    for (i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    if (typeof btoa === 'function') return btoa(bin);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    throw new Error('This browser cannot encode binary data');
  }

  function b64decode(str) {
    var raw, out, i;
    if (typeof atob === 'function') {
      raw = atob(String(str));
      out = new Uint8Array(raw.length);
      for (i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(String(str), 'base64'));
    throw new Error('This browser cannot decode binary data');
  }

  function toBytes(input) {
    if (!input) return randomBytes(SALT_BYTES);
    if (input instanceof Uint8Array) return input;
    if (typeof input === 'string') return b64decode(input);
    if (Array.isArray(input)) return new Uint8Array(input);
    throw new Error('Unsupported salt format');
  }

  function enc(text) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(String(text));
    var s = unescape(encodeURIComponent(String(text)));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function constantTimeEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  /* hashPassword(password, salt) -> base64 hash
   * salt may be a base64 string or Uint8Array; omitted = fresh 16-byte salt
   * (the caller must then store the salt itself — see hashPasswordWithSalt). */
  function hashPassword(password, salt) {
    var c;
    try {
      c = ensureCrypto();
    } catch (e) {
      return Promise.reject(e);
    }
    if (typeof password !== 'string' || !password) {
      return Promise.reject(new Error('Password is required'));
    }
    var saltBytes;
    try {
      saltBytes = toBytes(salt);
    } catch (e) {
      return Promise.reject(e);
    }
    return c.subtle.importKey('raw', enc(password), 'PBKDF2', false, ['deriveBits'])
      .then(function (key) {
        return c.subtle.deriveBits({
          name: 'PBKDF2',
          salt: saltBytes,
          iterations: PBKDF2_ITERATIONS,
          hash: 'SHA-256'
        }, key, HASH_BITS);
      })
      .then(function (bits) { return b64encode(new Uint8Array(bits)); });
  }

  /* Convenience: fresh salt + hash, ready to store. */
  function hashPasswordWithSalt(password) {
    var saltBytes;
    try {
      saltBytes = randomBytes(SALT_BYTES);
    } catch (e) {
      return Promise.reject(e);
    }
    return hashPassword(password, saltBytes).then(function (hash) {
      return {
        passwordHash: hash,
        salt: b64encode(saltBytes),
        iterations: PBKDF2_ITERATIONS,
        algo: 'PBKDF2-SHA256'
      };
    });
  }

  function verifyPassword(password, account) {
    if (!account || !account.passwordHash || !account.salt) return Promise.resolve(false);
    return hashPassword(password, account.salt).then(function (hash) {
      return constantTimeEqual(hash, account.passwordHash);
    });
  }

  /* ---- validation ---- */
  function validateUsername(u) {
    var value = typeof u === 'string' ? u.trim() : '';
    if (!value) return { ok: false, valid: false, value: value, error: 'Choose a username' };
    if (value.length < 3 || value.length > 20) {
      return { ok: false, valid: false, value: value, error: 'Usernames are 3 to 20 characters' };
    }
    if (!USERNAME_RE.test(value)) {
      return { ok: false, valid: false, value: value, error: 'Usernames can use letters, numbers, dots and underscores only' };
    }
    return { ok: true, valid: true, value: value, error: null };
  }

  function validatePassword(pw) {
    if (typeof pw !== 'string' || !pw) return { ok: false, error: 'Enter a password' };
    if (pw.length < PASSWORD_MIN) return { ok: false, error: 'Use at least ' + PASSWORD_MIN + ' characters' };
    if (pw.length > PASSWORD_MAX) return { ok: false, error: 'Keep the password under ' + PASSWORD_MAX + ' characters' };
    return { ok: true, error: null };
  }

  function utf8Length(s) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(s).length;
    try { return unescape(encodeURIComponent(s)).length; } catch (e) { return s.length; }
  }

  function validateAvatar(avatar) {
    var fallback = { kind: 'emoji', value: '🦊' };
    if (avatar === undefined || avatar === null || avatar === '') {
      return { ok: true, error: null, value: fallback };
    }
    if (typeof avatar === 'string') avatar = { kind: 'emoji', value: avatar };
    if (typeof avatar !== 'object') {
      return { ok: false, error: 'Avatar must be an emoji or a small image' };
    }
    if (avatar.kind === 'emoji') {
      var v = typeof avatar.value === 'string' ? avatar.value.trim() : '';
      var glyphs = Array.from(v);
      if (!glyphs.length) return { ok: false, error: 'Pick an emoji for your avatar' };
      if (glyphs.length > 8) return { ok: false, error: 'Use a single emoji, not a sentence' };
      return { ok: true, error: null, value: { kind: 'emoji', value: v } };
    }
    if (avatar.kind === 'image') {
      var src = typeof avatar.value === 'string' ? avatar.value : '';
      if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(src)) {
        return { ok: false, error: 'Avatar images must be a small PNG, JPEG, WebP or GIF' };
      }
      if (Math.ceil(src.length * 0.75) > AVATAR_MAX_BYTES) {
        return { ok: false, error: 'That image is larger than 120KB — pick a smaller one' };
      }
      return { ok: true, error: null, value: { kind: 'image', value: src } };
    }
    return { ok: false, error: 'Avatar kind must be "emoji" or "image"' };
  }

  function normalizeAvatar(avatar) {
    var check = validateAvatar(avatar);
    if (!check.ok) return Promise.reject(new Error(check.error));
    return Promise.resolve(check.value);
  }

  /* ---- session ---- */
  function sessionStore() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (e) { /* blocked storage */ }
    try {
      if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    } catch (e2) { /* blocked storage */ }
    return null;
  }

  function readSession() {
    var store = sessionStore();
    if (!store) return null;
    var raw;
    try { raw = store.getItem(SESSION_KEY); } catch (e) { return null; }
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.accountId !== 'string' || !parsed.accountId) return null;
      return { accountId: parsed.accountId, startedAt: parsed.startedAt || null };
    } catch (e) {
      return null;
    }
  }

  function writeSession(accountId) {
    var store = sessionStore();
    var session = { accountId: accountId, startedAt: new Date().toISOString() };
    if (store) {
      try { store.setItem(SESSION_KEY, JSON.stringify(session)); } catch (e) { /* ignore */ }
    }
    return session;
  }

  function clearSession() {
    var store = sessionStore();
    if (store) {
      try { store.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
    }
    return true;
  }

  function sessionInfo() {
    var s = readSession();
    if (!s) return null;
    return { accountId: s.accountId, startedAt: s.startedAt, storage: 'local' };
  }

  /* ---- helpers ---- */
  function nowIso() { return new Date().toISOString(); }

  function makeAccountId() {
    var alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
    var out = '';
    while (out.length < 12) {
      var bytes = randomBytes(8);
      for (var i = 0; i < bytes.length && out.length < 12; i++) {
        out += alphabet.charAt(bytes[i] % 36);
      }
    }
    return 'usr_' + out;
  }

  function publicUser(account) {
    if (!account) return null;
    var out = {};
    Object.keys(account).forEach(function (k) {
      if (k === 'password' || k === 'passwordHash' || k === 'salt') return;
      out[k] = account[k];
    });
    return out;
  }

  function safeDisplayName(name, username) {
    var value = typeof name === 'string' ? name.trim() : '';
    if (!value) value = username;
    if (value.length > 40) value = value.slice(0, 40);
    return value;
  }

  function safeBio(bio) {
    var value = typeof bio === 'string' ? bio.trim() : '';
    return value.length > 300 ? value.slice(0, 300) : value;
  }

  function requireSessionAccount() {
    var s = readSession();
    if (!s) return Promise.reject(new Error('You are not signed in'));
    return db().getAccount(s.accountId).then(function (account) {
      if (!account) {
        clearSession();
        throw new Error('You are not signed in');
      }
      return account;
    });
  }

  /* ---- api ---- */
  var api = {
    PBKDF2_ITERATIONS: PBKDF2_ITERATIONS,
    SESSION_KEY: SESSION_KEY,
    AVATAR_MAX_BYTES: AVATAR_MAX_BYTES,
    USERNAME_RE: USERNAME_RE,

    hashPassword: hashPassword,
    hashPasswordWithSalt: hashPasswordWithSalt,
    verifyPassword: verifyPassword,
    isSecureContext: isSecureContext,
    validateUsername: validateUsername,
    validatePassword: validatePassword,
    validateAvatar: validateAvatar,
    makeAccountId: makeAccountId,
    publicUser: publicUser,
    sessionInfo: sessionInfo,

    signup: function (input) {
      var opts = input || {};
      var usernameCheck = validateUsername(opts.username);
      if (!usernameCheck.ok) return Promise.reject(new Error(usernameCheck.error));
      var username = usernameCheck.value;
      var passwordCheck = validatePassword(opts.password);
      if (!passwordCheck.ok) return Promise.reject(new Error(passwordCheck.error));
      if (!hasSubtle()) return Promise.reject(new Error(NO_CRYPTO));
      var database;
      try { database = db(); } catch (e) { return Promise.reject(e); }

      var usernameLower = username.toLowerCase();
      return database.getAccountByUsername(usernameLower).then(function (existing) {
        if (existing) throw new Error('That username is already taken');
        return normalizeAvatar(opts.avatar);
      }).then(function (avatar) {
        return hashPasswordWithSalt(opts.password).then(function (creds) {
          var stamp = nowIso();
          var account = {
            id: makeAccountId(),
            username: username,
            usernameLower: usernameLower,
            displayName: safeDisplayName(opts.displayName, username),
            bio: safeBio(opts.bio),
            avatar: avatar,
            passwordHash: creds.passwordHash,
            salt: creds.salt,
            iterations: creds.iterations,
            algo: creds.algo,
            createdAt: stamp,
            updatedAt: stamp,
            lastLoginAt: stamp
          };
          return database.putAccount(account).then(function () {
            writeSession(account.id);
            return publicUser(account);
          });
        });
      });
    },

    login: function (input) {
      var opts = input || {};
      var usernameCheck = validateUsername(opts.username);
      if (!usernameCheck.ok) return Promise.reject(new Error(usernameCheck.error));
      if (typeof opts.password !== 'string' || !opts.password) {
        return Promise.reject(new Error('Enter your password'));
      }
      if (!hasSubtle()) return Promise.reject(new Error(NO_CRYPTO));
      var database;
      try { database = db(); } catch (e) { return Promise.reject(e); }
      var usernameLower = usernameCheck.value.toLowerCase();

      return database.getAccountByUsername(usernameLower).then(function (account) {
        if (!account) {
          // Burn the same work so a missing username is not faster than a wrong one.
          return hashPassword(opts.password, randomBytes(SALT_BYTES)).then(function () {
            throw new Error('No account with that username');
          });
        }
        return verifyPassword(opts.password, account).then(function (ok) {
          if (!ok) throw new Error('Wrong password');
          var stamp = nowIso();
          var updated = {};
          Object.keys(account).forEach(function (k) { updated[k] = account[k]; });
          updated.lastLoginAt = stamp;
          updated.updatedAt = stamp;
          return database.putAccount(updated).then(function () {
            writeSession(account.id);
            return publicUser(updated);
          });
        });
      });
    },

    logout: function () {
      clearSession();
      return Promise.resolve(true);
    },

    currentUser: function () {
      var s = readSession();
      if (!s) return Promise.resolve(null);
      return db().getAccount(s.accountId).then(function (account) {
        if (!account) {
          clearSession();
          return null;
        }
        return publicUser(account);
      });
    },

    updateProfile: function (patch) {
      var p = patch || {};
      return requireSessionAccount().then(function (account) {
        var updated = {};
        Object.keys(account).forEach(function (k) { updated[k] = account[k]; });
        var chain = Promise.resolve();

        if (p.username !== undefined && p.username !== null) {
          var check = validateUsername(p.username);
          if (!check.ok) throw new Error(check.error);
          var lower = check.value.toLowerCase();
          if (lower !== account.usernameLower) {
            chain = chain.then(function () {
              return db().getAccountByUsername(lower).then(function (existing) {
                if (existing && existing.id !== account.id) throw new Error('That username is already taken');
                updated.username = check.value;
                updated.usernameLower = lower;
              });
            });
          } else {
            updated.username = check.value;
            updated.usernameLower = lower;
          }
        }

        if (p.displayName !== undefined) {
          updated.displayName = safeDisplayName(p.displayName, updated.username || account.username);
        }
        if (p.bio !== undefined) updated.bio = safeBio(p.bio);
        if (p.avatar !== undefined) {
          chain = chain.then(function () { return normalizeAvatar(p.avatar); }).then(function (avatar) {
            updated.avatar = avatar;
          });
        }

        return chain.then(function () {
          updated.updatedAt = nowIso();
          return db().putAccount(updated).then(function () { return publicUser(updated); });
        });
      });
    },

    changePassword: function (input) {
      var opts = input || {};
      if (typeof opts.current !== 'string' || !opts.current) {
        return Promise.reject(new Error('Enter your current password'));
      }
      var nextCheck = validatePassword(opts.next);
      if (!nextCheck.ok) return Promise.reject(new Error(nextCheck.error));
      if (!hasSubtle()) return Promise.reject(new Error(NO_CRYPTO));
      return requireSessionAccount().then(function (account) {
        return verifyPassword(opts.current, account).then(function (ok) {
          if (!ok) throw new Error('That is not your current password');
          return hashPasswordWithSalt(opts.next).then(function (creds) {
            var updated = {};
            Object.keys(account).forEach(function (k) { updated[k] = account[k]; });
            updated.passwordHash = creds.passwordHash;
            updated.salt = creds.salt;
            updated.iterations = creds.iterations;
            updated.algo = creds.algo;
            updated.updatedAt = nowIso();
            return db().putAccount(updated).then(function () {
              return { ok: true, updatedAt: updated.updatedAt };
            });
          });
        });
      });
    },

    deleteAccount: function (input) {
      var opts = input || {};
      if (typeof opts.password !== 'string' || !opts.password) {
        return Promise.reject(new Error('Enter your password to delete the account'));
      }
      if (!hasSubtle()) return Promise.reject(new Error(NO_CRYPTO));
      return requireSessionAccount().then(function (account) {
        return verifyPassword(opts.password, account).then(function (ok) {
          if (!ok) throw new Error('Wrong password');
          return db().deleteAccountCascade(account.id).then(function (counts) {
            clearSession();
            return { ok: true, removed: counts };
          });
        });
      });
    }
  };

  LQ.auth = api;
})();
