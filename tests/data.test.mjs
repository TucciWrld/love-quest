/* LOVE QUEST — tests for database.js, auth.js, storage-adapter.js
 * Owner: Doer 3. Run with:  node tests/data.test.mjs
 * No dependencies required. If `fake-indexeddb` happens to be installed
 * (it is, under /root/.buddy/work/node_modules), the full IndexedDB and
 * auth flows run; otherwise those are skipped and named as skipped.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const jsDir = path.join(here, '..', 'assets', 'js');

let pass = 0;
let fail = 0;
const failures = [];
const skipped = [];

function ok(cond, name, detail) {
  if (cond) {
    pass++;
  } else {
    fail++;
    failures.push(name + (detail ? ' — ' + detail : ''));
    console.log('FAIL: ' + name + (detail ? ' — ' + detail : ''));
  }
}

function eq(actual, expected, name) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(a === e, name, 'expected ' + e + ', got ' + a);
}

async function rejects(fn, pattern, name) {
  try {
    await fn();
    ok(false, name, 'expected a rejection, but it resolved');
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (pattern instanceof RegExp ? pattern.test(msg) : msg.includes(pattern)) ok(true, name);
    else ok(false, name, 'wrong message: ' + msg);
  }
}

function throws(fn, pattern, name) {
  try {
    fn();
    ok(false, name, 'expected a throw, but nothing was thrown');
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (pattern instanceof RegExp ? pattern.test(msg) : msg.includes(pattern)) ok(true, name);
    else ok(false, name, 'wrong message: ' + msg);
  }
}

function makeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    key(i) { const keys = [...map.keys()]; return i < keys.length ? keys[i] : null; },
    get length() { return map.size; }
  };
}

async function loadFakeIDB() {
  try {
    const mod = await import('fake-indexeddb');
    return mod.IDBFactory ? new mod.IDBFactory() : null;
  } catch (e) {
    return null;
  }
}

/* Load the three scripts into one sandbox that looks like a browser. */
function makeSandbox(indexedDB, storage) {
  const sandbox = {
    console,
    crypto: globalThis.crypto,
    btoa: globalThis.btoa,
    atob: globalThis.atob,
    TextEncoder: globalThis.TextEncoder,
    TextDecoder: globalThis.TextDecoder,
    Uint8Array,
    ArrayBuffer,
    Buffer,
    Promise,
    setTimeout,
    clearTimeout,
    localStorage: storage || makeStorage(),
    navigator: {},
    location: { href: 'file:///love-quest/index.html', hash: '' },
    fetch: () => Promise.reject(new Error('no network in tests'))
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  if (indexedDB !== null) sandbox.indexedDB = indexedDB;
  vm.createContext(sandbox);
  for (const file of ['database.js', 'auth.js', 'storage-adapter.js']) {
    const code = fs.readFileSync(path.join(jsDir, file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }
  return sandbox;
}

const b64 = (n, ch = 'A') => ch.repeat(n);

async function main() {
  const fakeIDB = await loadFakeIDB();
  const storage = makeStorage();
  const win = makeSandbox(fakeIDB, storage);
  const LQ = win.LQ;

  ok(!!LQ && !!LQ.db && !!LQ.auth && !!LQ.storage, 'all three modules exported under window.LQ');
  ok(typeof LQ.db.open === 'function' && typeof LQ.db.exportAll === 'function', 'LQ.db has open/exportAll');

  /* ---------------- auth input rules (pure) ---------------- */
  ok(LQ.auth.validateUsername('love_bird').ok, 'username love_bird is valid');
  ok(LQ.auth.validateUsername('A.b_9').ok, 'username A.b_9 is valid');
  ok(!LQ.auth.validateUsername('ab').ok, 'username with 2 chars is rejected');
  ok(!LQ.auth.validateUsername('a'.repeat(21)).ok, 'username with 21 chars is rejected');
  ok(!LQ.auth.validateUsername('bad name').ok, 'username with a space is rejected');
  ok(!LQ.auth.validateUsername('bad-name').ok, 'username with a dash is rejected');
  ok(!LQ.auth.validateUsername('').ok, 'empty username is rejected');
  ok(!LQ.auth.validateUsername(undefined).ok, 'undefined username is rejected');
  ok(/3 to 20/.test(LQ.auth.validateUsername('ab').error), 'short username error mentions 3 to 20');

  ok(LQ.auth.validatePassword('12345678').ok, '8-char password passes');
  ok(!LQ.auth.validatePassword('1234567').ok, '7-char password fails');
  ok(!LQ.auth.validatePassword('').ok, 'empty password fails');
  ok(!LQ.auth.validatePassword('x'.repeat(201)).ok, 'over-long password fails');

  const emojiAvatar = LQ.auth.validateAvatar({ kind: 'emoji', value: '🦊' });
  ok(emojiAvatar.ok && emojiAvatar.value.kind === 'emoji', 'emoji avatar accepted');
  ok(LQ.auth.validateAvatar(undefined).value.value === '🦊', 'missing avatar defaults to 🦊');
  ok(LQ.auth.validateAvatar('🎧').ok, 'string avatar treated as emoji');
  ok(!LQ.auth.validateAvatar({ kind: 'emoji', value: '   ' }).ok, 'blank emoji avatar rejected');
  ok(!LQ.auth.validateAvatar({ kind: 'emoji', value: 'way too long for one emoji' }).ok, 'long emoji value rejected');
  const tinyPng = 'data:image/png;base64,' + b64(40);
  ok(LQ.auth.validateAvatar({ kind: 'image', value: tinyPng }).ok, 'small PNG data URL accepted');
  ok(!LQ.auth.validateAvatar({ kind: 'image', value: 'data:text/html;base64,PHNjcmlwdD4=' }).ok, 'non-image data URL rejected');
  ok(!LQ.auth.validateAvatar({ kind: 'image', value: 'https://example.com/a.png' }).ok, 'remote avatar URL rejected');
  ok(!LQ.auth.validateAvatar({ kind: 'image', value: 'data:image/png;base64,' + b64(170000) }).ok, 'avatar over 120KB rejected');
  ok(!LQ.auth.validateAvatar({ kind: 'video', value: 'x' }).ok, 'unknown avatar kind rejected');

  /* ---------------- crypto ---------------- */
  ok(LQ.auth.PBKDF2_ITERATIONS === 150000, 'PBKDF2 uses 150 000 iterations');
  ok(LQ.auth.isSecureContext() === true, 'isSecureContext() true with WebCrypto');
  const salt = 'AAAAAAAAAAAAAAAAAAAAAA=='; // 16 zero bytes, base64
  const h1 = await LQ.auth.hashPassword('correct horse 9', salt);
  const h2 = await LQ.auth.hashPassword('correct horse 9', salt);
  const h3 = await LQ.auth.hashPassword('correct horse 9', 'BBBBBBBBBBBBBBBBBBBBBA==');
  ok(typeof h1 === 'string' && h1.length >= 40, 'hashPassword returns a base64 string');
  ok(h1 === h2, 'same password + salt gives the same hash');
  ok(h1 !== h3, 'different salt gives a different hash');
  ok(!h1.includes('correct horse'), 'hash does not contain the password');
  ok(await LQ.auth.verifyPassword('correct horse 9', { passwordHash: h1, salt }), 'verifyPassword accepts the right password');
  ok(!(await LQ.auth.verifyPassword('wrong password', { passwordHash: h1, salt })), 'verifyPassword rejects the wrong password');
  ok(/^usr_[0-9a-z]{12}$/.test(LQ.auth.makeAccountId()), 'account ids look like usr_ + 12 base36 chars');
  ok(LQ.auth.makeAccountId() !== LQ.auth.makeAccountId(), 'account ids are random');

  /* no crypto.subtle (plain http://) must fail loudly, never fall back to plaintext */
  const insecure = makeSandbox(fakeIDB, makeStorage());
  insecure.crypto = {};
  ok(insecure.LQ.auth.isSecureContext() === false, 'isSecureContext() false without crypto.subtle');
  await rejects(() => insecure.LQ.auth.hashPassword('password123', null), 'needs HTTPS', 'hashPassword refuses without crypto.subtle');
  await rejects(
    () => insecure.LQ.auth.signup({ username: 'httpuser', password: 'password123' }),
    'needs HTTPS (or localhost) to hash passwords safely',
    'signup refuses without crypto.subtle'
  );

  /* ---------------- storage adapter registry (pure) ---------------- */
  const names = LQ.storage.list().map((a) => a.name);
  ok(names.includes('local') && names.includes('link'), 'local and link adapters registered');
  const localDesc = LQ.storage.describe();
  ok(localDesc.name === 'local' && localDesc.persists === true && localDesc.syncs === false, 'describe() defaults to local, persists, no sync');
  ok(typeof localDesc.note === 'string' && localDesc.note.length > 20, 'describe() has a banner note');
  ok(['name', 'label', 'persists', 'syncs', 'note'].every((k) => k in localDesc), 'describe() has the documented keys');
  ok(LQ.storage.active.name === 'local', 'active adapter defaults to local');
  const linkDesc = LQ.storage.setActive('link');
  ok(linkDesc.name === 'link' && linkDesc.persists === false, 'setActive(link) switches and reports no persistence');
  ok(LQ.storage.activeName === 'link' && LQ.storage.active.name === 'link', 'active getter follows setActive');
  ok(storage.getItem('lq.storage.adapter') === 'link', 'adapter choice is remembered in localStorage');
  throws(() => LQ.storage.setActive('nope'), 'Unknown storage adapter', 'setActive rejects unknown adapter');
  throws(() => LQ.storage.describe('nope'), 'Unknown storage adapter', 'describe rejects unknown adapter');
  LQ.storage.setActive('local');
  const noop0 = () => Promise.resolve(null);
  throws(() => LQ.storage.register({ name: 'local', label: 'x', capabilities: { persist: true, sync: false, share: false }, saveQuest: noop0, getQuest: noop0, listQuests: noop0, saveResult: noop0, getResult: noop0, listResults: noop0, deleteQuest: noop0, deleteResult: noop0, exportAll: noop0, importAll: noop0, clear: noop0 }), 'already registered', 'duplicate adapter name rejected');
  throws(() => LQ.storage.register({ name: 'half', label: 'Half', capabilities: { persist: true, sync: false, share: false } }), 'missing', 'adapter without methods rejected');
  throws(() => LQ.storage.register({ name: 'cap', label: 'Cap', capabilities: { persist: 'yes' } }), 'capabilities.persist', 'adapter with non-boolean capability rejected');
  const noop = () => Promise.resolve(null);
  const custom = LQ.storage.register({
    name: 'test-custom', label: 'Test', capabilities: { persist: false, sync: false, share: true },
    saveQuest: noop, getQuest: noop, listQuests: noop, saveResult: noop, getResult: noop,
    listResults: noop, deleteQuest: noop, deleteResult: noop, exportAll: noop, importAll: noop, clear: noop
  });
  ok(LQ.storage.getAdapter('test-custom') === custom, 'getAdapter returns the registered adapter');
  ok(LQ.storage.list().some((a) => a.name === 'test-custom'), 'list() includes the new adapter');
  ok(LQ.storage.describe('test-custom').persists === false, 'describe() reflects custom capabilities');

  /* ---------------- link adapter (pure) ---------------- */
  const quest = {
    id: 'qst_1', title: 'First date replay', category: 'romantic', intro: 'hi', anonymous: false,
    expiresAt: null, createdAt: '2026-01-01T00:00:00.000Z',
    questions: [{ id: 'q1', text: 'Coffee or tea?', options: [{ v: 'a', label: 'Coffee' }] }],
    answers: { q1: 'a' }
  };
  const saved = await LQ.storage.linkAdapter.saveQuest(quest);
  ok(saved.ok === true && saved.persisted === false, 'link adapter saves nothing');
  ok(typeof saved.link === 'string' && saved.link.includes('#q='), 'link adapter builds a #q= link');
  const round = LQ.storage.linkAdapter.parseLink(saved.link);
  ok(round.v === 1 && round.t === 'instant', 'link payload round-trips version and type');
  ok(round.quest.title === quest.title && round.quest.answers.q1 === 'a', 'link payload keeps quest title and answers');
  eq(await LQ.storage.linkAdapter.listQuests('usr_1'), [], 'link adapter lists no quests');
  throws(() => LQ.storage.linkAdapter.parseLink('https://example.com/'), 'does not contain', 'parseLink rejects a link without payload');
  throws(() => LQ.storage.linkAdapter.decodePayload('!!!'), /./, 'decodePayload throws on garbage');

  /* ---------------- IndexedDB unavailable ---------------- */
  const bare = makeSandbox(null, makeStorage());
  await rejects(() => bare.LQ.db.open(), 'IndexedDB is not available in this browser', 'db.open rejects cleanly without IndexedDB');
  await rejects(() => bare.LQ.db.all('quests'), 'IndexedDB is not available in this browser', 'db.all rejects without IndexedDB');
  await rejects(() => bare.LQ.db.exportAll(), 'IndexedDB is not available in this browser', 'db.exportAll rejects without IndexedDB');
  await rejects(
    () => bare.LQ.auth.signup({ username: 'nodb_user', password: 'password123' }),
    'IndexedDB is not available in this browser',
    'signup rejects without IndexedDB'
  );
  delete bare.LQ.db;
  await rejects(() => bare.LQ.storage.localAdapter.listQuests('usr_1'), 'Local database is unavailable', 'local adapter rejects without LQ.db');

  /* ---------------- database + auth flows ---------------- */
  if (!fakeIDB) {
    skipped.push('database CRUD / cascade / export / import (fake-indexeddb not installed)');
    skipped.push('auth signup / login / profile / password / delete flows (needs IndexedDB)');
  } else {
    const db = LQ.db;
    const auth = LQ.auth;

    /* schema sanity */
    const raw = await db.open();
    ok(['accounts', 'quests', 'results', 'meta'].every((s) => raw.objectStoreNames.contains(s)), 'all four stores exist');
    const tx = raw.transaction('accounts', 'readonly');
    const accStore = tx.objectStore('accounts');
    ok(accStore.indexNames.contains('usernameLower') && accStore.indexNames.contains('byCreated'), 'accounts has usernameLower and byCreated indexes');
    ok(accStore.index('usernameLower').unique === true, 'usernameLower index is unique');

    /* generic CRUD + errors */
    await rejects(() => db.get('nope', 1), 'Unknown store', 'unknown store rejected');
    await rejects(() => db.del('accounts'), 'Missing key', 'missing key rejected on del');
    await rejects(() => db.get('quests'), 'Missing key', 'missing key rejected on get');
    eq(await db.get('quests', 'missing'), null, 'get returns null for a missing key');
    await db.put('meta', { key: 'hello', value: 1 });
    eq((await db.get('meta', 'hello')).value, 1, 'put/get round-trip');
    await db.del('meta', 'hello');
    eq(await db.get('meta', 'hello'), null, 'del removes the key');
    await db.put('meta', { key: 'a', value: 1 });
    await db.put('meta', { key: 'b', value: 2 });
    ok((await db.all('meta')).length >= 2, 'all returns records');
    await db.clear('meta');
    eq((await db.all('meta')).length, 0, 'clear empties a store');

    /* account uniqueness */
    const mkAcc = (id, lower) => ({ id, username: lower, usernameLower: lower, displayName: lower, avatar: { kind: 'emoji', value: '🦊' }, passwordHash: 'h', salt: 's', createdAt: new Date().toISOString() });
    await db.putAccount(mkAcc('usr_seed1', 'seeduser'));
    eq((await db.getAccountByUsername('SEEDUSER')).id, 'usr_seed1', 'username lookup is case-insensitive');
    await rejects(() => db.putAccount(mkAcc('usr_seed2', 'seeduser')), 'already taken', 'duplicate username rejected by unique index');
    await db.putAccount(mkAcc('usr_seed2', 'otheruser'));
    eq((await db.getAccountByUsername('  SeedUser ')).id, 'usr_seed1', 'username lookup trims whitespace');

    /* quests + results */
    await db.putQuest({ id: 'qst_a', ownerId: 'usr_seed1', title: 'A', createdAt: 1 });
    await db.putQuest({ id: 'qst_b', ownerId: 'usr_seed1', title: 'B', createdAt: 2 });
    await db.putQuest({ id: 'qst_c', ownerId: 'usr_seed2', title: 'C', createdAt: 3 });
    eq((await db.listQuests('usr_seed1')).map((q) => q.id), ['qst_b', 'qst_a'], 'listQuests filters by owner, newest first');
    await db.putResult({ id: 'res_a1', ownerId: 'usr_seed1', questId: 'qst_a', overall: 70, createdAt: 1 });
    await db.putResult({ id: 'res_a2', ownerId: 'usr_seed1', questId: 'qst_a', overall: 80, createdAt: 2 });
    await db.putResult({ id: 'res_b1', ownerId: 'usr_seed1', questId: 'qst_b', overall: 90, createdAt: 3 });
    eq((await db.getAllByIndex('results', 'byQuest', 'qst_a')).length, 2, 'getAllByIndex byQuest works');
    const delQuest = await db.deleteQuest('qst_a');
    ok(delQuest.quest === 1, 'deleteQuest removes the quest');
    eq(await db.getQuest('qst_a'), null, 'deleted quest is gone');
    eq((await db.getAllByIndex('results', 'byQuest', 'qst_a')).length, 2, 'results survive quest deletion');
    eq((await db.listResults('usr_seed1')).map((r) => r.id), ['res_b1', 'res_a2', 'res_a1'], 'listResults filters by owner, newest first');

    /* export / import */
    const dump = await db.exportAll();
    ok(dump.app === 'lovequest' && dump.version === 1, 'exportAll has app and version');
    ok(Array.isArray(dump.accounts) && Array.isArray(dump.quests) && Array.isArray(dump.results) && Array.isArray(dump.meta), 'exportAll has the four arrays');
    ok(typeof dump.exportedAt === 'string' && !Number.isNaN(Date.parse(dump.exportedAt)), 'exportAll has an ISO exportedAt');
    ok(!('password' in dump.accounts[0]), 'exportAll strips plaintext password fields');
    ok(typeof dump.accounts[0].passwordHash === 'string', 'exportAll keeps hashes (needed for backup)');

    await db.putAccount({ ...mkAcc('usr_seed1', 'seeduser'), password: 'plaintext-should-not-leak' });
    const dump2 = await db.exportAll();
    ok(!('password' in dump2.accounts.find((a) => a.id === 'usr_seed1')), 'plaintext password never exported');

    await rejects(() => db.importAll(null), 'Invalid backup file', 'importAll rejects null');
    await rejects(() => db.importAll({ accounts: 'nope' }), 'Invalid backup file', 'importAll rejects a non-array store');
    await rejects(() => db.importAll({ accounts: [{ username: 'x' }] }), 'Invalid backup file', 'importAll rejects records without id');
    await rejects(() => db.importAll({ version: 99 }), 'unsupported version', 'importAll rejects a future version');
    await rejects(() => db.importAll({ quests: [{ id: 'q', title: 't' }] }), 'ownerId', 'importAll rejects quests without ownerId');

    const counts = await db.importAll(dump);
    eq(counts.accounts, dump.accounts.length, 'importAll returns account count');
    eq(counts.total, dump.accounts.length + dump.quests.length + dump.results.length + dump.meta.length, 'importAll returns total');
    const afterMerge = await db.exportAll();
    ok(afterMerge.accounts.length === dump.accounts.length, 'merge import keeps the same accounts');

    const backup = {
      app: 'lovequest', version: 1, exportedAt: new Date().toISOString(),
      accounts: [mkAcc('usr_imp1', 'imported')],
      quests: [{ id: 'qst_imp', ownerId: 'usr_imp1', title: 'Imported', createdAt: 9 }],
      results: [{ id: 'res_imp', ownerId: 'usr_imp1', questId: 'qst_imp', overall: 55, createdAt: 9 }],
      meta: []
    };
    const replaced = await db.importAll(backup, { merge: false });
    ok(replaced.total === 3, 'importAll(merge:false) reports 3 records');
    eq((await db.all('accounts')).map((a) => a.id), ['usr_imp1'], 'merge:false replaces accounts');
    eq((await db.all('quests')).map((q) => q.id), ['qst_imp'], 'merge:false replaces quests');
    eq((await db.all('results')).map((r) => r.id), ['res_imp'], 'merge:false replaces results');

    /* estimate */
    const est = await db.estimate();
    ok('supported' in est && typeof est.supported === 'boolean', 'estimate() reports support');

    /* ---- auth flows ---- */
    const signup = await auth.signup({ username: 'starlight', password: 'password123', displayName: 'Star', bio: 'hi' });
    ok(/^usr_/.test(signup.id), 'signup returns an account id');
    ok(signup.username === 'starlight' && signup.usernameLower === 'starlight', 'signup stores username and usernameLower');
    ok(signup.displayName === 'Star' && signup.bio === 'hi', 'signup keeps displayName and bio');
    ok(!('passwordHash' in signup) && !('salt' in signup) && !('password' in signup), 'signup result strips password material');
    ok(signup.avatar.kind === 'emoji', 'signup defaults to an emoji avatar');
    const stored = await db.getAccount(signup.id);
    ok(stored.passwordHash && stored.salt && stored.iterations === 150000, 'stored account keeps a 150k-iteration hash + salt');
    ok(!('password' in stored), 'nothing plaintext is stored');
    const session = auth.sessionInfo();
    ok(session && session.accountId === signup.id && session.storage === 'local', 'sessionInfo reports the local session');
    ok(storage.getItem('lq.session.v1') !== null, 'session lives under lq.session.v1');
    const current = await auth.currentUser();
    ok(current && current.id === signup.id, 'currentUser reloads the account from IndexedDB');
    ok(!('passwordHash' in current), 'currentUser strips the hash');

    await rejects(() => auth.signup({ username: 'STARLIGHT', password: 'password123' }), 'already taken', 'signup rejects a taken username (any case)');
    await rejects(() => auth.signup({ username: 'ab', password: 'password123' }), '3 to 20', 'signup rejects a short username');
    await rejects(() => auth.signup({ username: 'goodname', password: 'short' }), 'at least 8', 'signup rejects a short password');
    await rejects(() => auth.signup({ username: 'goodname', password: 'password123', avatar: { kind: 'emoji', value: '' } }), 'emoji', 'signup rejects an invalid avatar');

    auth.logout();
    ok(auth.sessionInfo() === null, 'logout clears the session');
    ok((await auth.currentUser()) === null, 'currentUser is null after logout');
    await rejects(() => auth.login({ username: 'starlight', password: 'nope-nope' }), 'Wrong password', 'login rejects a wrong password');
    await rejects(() => auth.login({ username: 'ghost_user', password: 'password123' }), 'No account', 'login rejects an unknown username');
    await rejects(() => auth.login({ username: 'starlight' }), 'password', 'login rejects a missing password');

    const logged = await auth.login({ username: 'StArLiGhT', password: 'password123' });
    ok(logged.id === signup.id && !('passwordHash' in logged), 'login works case-insensitively and strips the hash');

    const prof = await auth.updateProfile({ displayName: 'Nova', avatar: { kind: 'emoji', value: '🌙' }, bio: 'x'.repeat(400) });
    ok(prof.displayName === 'Nova' && prof.avatar.value === '🌙', 'updateProfile changes display name and avatar');
    ok(prof.bio.length === 300, 'updateProfile trims bio to 300 chars');
    await rejects(() => auth.updateProfile({ username: 'ab' }), '3 to 20', 'updateProfile validates the username');
    await rejects(() => auth.updateProfile({ username: 'imported' }), 'already taken', 'updateProfile rejects a taken username');
    await rejects(() => auth.updateProfile({ avatar: { kind: 'image', value: 'https://x/y.png' } }), 'PNG', 'updateProfile validates the avatar');
    const renamed = await auth.updateProfile({ username: 'nova.star' });
    ok(renamed.username === 'nova.star' && renamed.usernameLower === 'nova.star', 'updateProfile can rename the account');
    ok((await auth.login({ username: 'nova.star', password: 'password123' })).id === signup.id, 'the new username can log in');

    await rejects(() => auth.changePassword({ current: 'wrong-one', next: 'newpassword123' }), 'not your current password', 'changePassword rejects a wrong current password');
    await rejects(() => auth.changePassword({ current: 'password123', next: 'short' }), 'at least 8', 'changePassword validates the new password');
    const changed = await auth.changePassword({ current: 'password123', next: 'newpassword123' });
    ok(changed && changed.ok === true, 'changePassword succeeds');
    auth.logout();
    await rejects(() => auth.login({ username: 'nova.star', password: 'password123' }), 'Wrong password', 'old password stops working');
    ok((await auth.login({ username: 'nova.star', password: 'newpassword123' })).id === signup.id, 'new password works');

    /* delete account cascades */
    await db.putQuest({ id: 'qst_mine', ownerId: signup.id, title: 'Mine', createdAt: 5 });
    await db.putResult({ id: 'res_mine', ownerId: signup.id, questId: 'qst_mine', overall: 88, createdAt: 5 });
    await rejects(() => auth.deleteAccount({ password: 'nope-nope' }), 'Wrong password', 'deleteAccount requires the password');
    const gone = await auth.deleteAccount({ password: 'newpassword123' });
    ok(gone.ok === true && gone.removed.quests === 1 && gone.removed.results === 1, 'deleteAccount removes owned quests and results');
    ok((await db.getAccount(signup.id)) === null, 'deleteAccount removes the account');
    ok(auth.sessionInfo() === null, 'deleteAccount clears the session');
    ok((await db.getQuest('qst_mine')) === null, 'cascaded quest is gone after account deletion');

    await rejects(() => auth.updateProfile({ displayName: 'x' }), 'not signed in', 'updateProfile needs a session');

    /* clearAll */
    await db.clearAll();
    eq((await db.all('accounts')).length, 0, 'clearAll empties accounts');
    eq((await db.all('quests')).length, 0, 'clearAll empties quests');
    eq((await db.all('results')).length, 0, 'clearAll empties results');

    /* local adapter over LQ.db */
    const owner = 'usr_adapt';
    await db.putAccount(mkAcc(owner, 'adapteruser'));
    const viaAdapter = await LQ.storage.localAdapter.saveQuest({ id: 'qst_adapt', ownerId: owner, title: 'Via adapter', createdAt: 1 });
    ok(viaAdapter.id === 'qst_adapt', 'local adapter saves a quest');
    eq((await LQ.storage.localAdapter.listQuests(owner)).length, 1, 'local adapter lists quests');
    eq((await LQ.storage.localAdapter.getQuest('qst_adapt')).title, 'Via adapter', 'local adapter gets a quest');
    eq((await LQ.storage.localAdapter.exportAll()).app, 'lovequest', 'local adapter exports the backup shape');
  }

  /* ---------------- report ---------------- */
  if (skipped.length) {
    console.log('\nSKIPPED:');
    skipped.forEach((s) => console.log('  - ' + s));
  }
  console.log('\nPASS ' + pass + ' / FAIL ' + fail);
  if (fail) {
    console.log('Failures:');
    failures.forEach((f) => console.log('  - ' + f));
    process.exitCode = 1;
  } else {
    console.log('All data tests passed' + (skipped.length ? ' (with skips noted above)' : ''));
  }
}

main().catch((err) => {
  console.error('TEST RUNNER CRASHED:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
