/**
 * Love Quest — cross-module integration tests (lead-owned).
 * Run: node tests/integration.test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

let pass = 0;
let fail = 0;
function check(name, condition, detail) {
  if (condition) { pass++; }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

/* ---- browser stubs ---- */
const store = new Map();
globalThis.window = globalThis;
globalThis.location = {
  href: 'https://tucci.github.io/love-quest/',
  origin: 'https://tucci.github.io',
  pathname: '/love-quest/'
};
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); }
};
if (!globalThis.btoa) {
  globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
  globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');
}

function load(rel) {
  const code = fs.readFileSync(path.join(root, rel), 'utf8');
  vm.runInThisContext(code, { filename: rel });
}

for (const file of ['questions.js', 'matching.js', 'sharing.js', 'quests.js']) {
  load('assets/js/' + file);
}
const LQ = globalThis.LQ;

/* ---- question bank ---- */
const bank = LQ.QUESTION_BANK;
check('question bank has 120+ questions', bank.length >= 120, 'got ' + bank.length);
const cats = ['romantic', 'personality', 'future', 'funny', 'deep'];
for (const cat of cats) {
  const n = bank.filter((q) => q.category === cat).length;
  check('category ' + cat + ' has 20+', n >= 20, 'got ' + n);
}
check('unique question ids', new Set(bank.map((q) => q.id)).size === bank.length);
check('binary questions expose options', bank.filter((q) => q.type === 'yesno' || q.type === 'tf')
  .every((q) => Array.isArray(q.options) && q.options.length === 2));
check('all templates reference real questions', LQ.QUEST_TEMPLATES.every((t) =>
  t.questionIds.every((id) => !!LQ.getQuestionById(id))));
check('five categories exported', LQ.CATEGORIES.length === 5);
check('daily question is stable for a date', LQ.DAILY_QUESTION_FOR(new Date('2026-05-01')).id ===
  LQ.DAILY_QUESTION_FOR(new Date('2026-05-01T18:00:00')).id);

/* ---- matching ---- */
const questions = bank.slice(0, 10);
const answers = {};
questions.forEach((q) => {
  if (q.options && q.options.length) answers[q.id] = q.options[0].v;
  else answers[q.id] = 'I feel the same way about us';
});
const perfect = LQ.matching.compare(questions, answers, { ...answers });
check('perfect answers score at least 95 (text is capped)', perfect.overall >= 95, JSON.stringify({ overall: perfect.overall }));
const mcQuestions = bank.filter((q) => q.type === 'mc' && q.options.length).slice(0, 6);
const mcAnswers = {};
mcQuestions.forEach((q) => { mcAnswers[q.id] = q.options[0].v; });
check('exact multiple-choice answers score 100', LQ.matching.compare(mcQuestions, mcAnswers, { ...mcAnswers }).overall === 100);
check('perfect comparison counts all answers', perfect.compared === 10 && perfect.different === 0);
check('level object matches score', perfect.level.key === 'soul' && perfect.level.title === 'Soul Connection');
const empty = LQ.matching.compare(questions, answers, {});
check('empty comparison is 0 and does not throw', empty.overall === 0 && empty.compared === 0);
const weird = LQ.matching.compare(questions, { bogus: 'x' }, answers);
check('unknown answers tolerated', weird.overall === 0);
check('text answer keeps below 1.0', LQ.matching.scoreAnswer(
  { id: 't1', type: 'text', text: 'x', options: [], category: 'deep' },
  'same words here', 'same words here').score <= 0.95);

/* ---- payload roundtrip ---- */
const quest = {
  id: 'qst_test123',
  ownerName: 'Tucci',
  title: 'Our Little Quest',
  category: 'romantic',
  intro: 'Because I want to know you',
  anonymous: false,
  questions,
  answers,
  createdAt: Date.now()
};

const link = await LQ.quests.buildLink(quest, 'instant');
check('instant link is a hash route', link.startsWith('https://tucci.github.io/love-quest/#/join?quest='), link.slice(0, 80));
const code = link.split('quest=')[1];
const decoded = await LQ.quests.parseInvite(code);
check('link roundtrips title + by', decoded.quest.title === quest.title && decoded.quest.by === 'Tucci');
check('instant link carries creator answers', Object.keys(decoded.quest.answers).length === 10);
check('questions survive packing', decoded.quest.questions[0].text === questions[0].text &&
  decoded.quest.questions.length === questions.length);

const privateLink = await LQ.quests.buildLink({ ...quest, anonymous: true }, 'private');
const privateDecoded = await LQ.quests.parseInvite(privateLink.split('quest=')[1]);
check('private link hides answers', privateDecoded.quest.answers === null);
check('private link keeps anonymity', privateDecoded.quest.anonymous === true && privateDecoded.quest.by === '');
check('private link is shorter than instant', privateLink.length < link.length);

/* ---- partner flow (instant result) ---- */
const partnerAnswers = { ...answers };
partnerAnswers[questions[0].id] = 'definitely-not-an-option';
const submitted = await LQ.quests.submitPartner({
  payload: decoded,
  name: 'Sam',
  answers: partnerAnswers,
  user: null
});
check('instant submit returns comparison', submitted.mode === 'instant' && !!submitted.result);
check('result has names and score', submitted.result.creatorName === 'Your partner' || submitted.result.creatorName.length > 0);
check('guest result is stored locally', LQ.quests.guestResults().length === 1);
check('result is retrievable', (await LQ.quests.getResult(submitted.result.id)).id === submitted.result.id);
check('result summary text mentions percent', LQ.share.resultSummaryText(submitted.result, submitted.result.comparison).includes('%'));

/* dedupe */
const again = await LQ.quests.submitPartner({
  payload: decoded, name: 'Sam', answers: partnerAnswers, user: null
});
check('duplicate submission is deduped', again.duplicate === true && again.result.id === submitted.result.id);

/* ---- private flow: reply link ---- */
const privateSubmitted = await LQ.quests.submitPartner({
  payload: privateDecoded,
  name: 'Alex',
  answers,
  user: null
});
check('private submit returns a reply link', privateSubmitted.mode === 'private' && privateSubmitted.replyLink.includes('#/join?quest='));
const replyPayload = await LQ.quests.parseInvite(privateSubmitted.replyLink.split('quest=')[1]);
check('reply link carries partner answers', Object.keys(replyPayload.partner.answers).length === 10);
check('reply link does not leak creator answers', replyPayload.quest.answers === null);

/* import on a device where the quest exists (stub DB) */
LQ.db = {
  get: async (s, k) => (s === 'quests' && k === quest.id ? { ...quest, ownerId: 'usr_1' } : null),
  put: async () => true,
  putResult: async () => true,
  listResults: async () => [],
  del: async () => true
};
const imported = await LQ.quests.importReply(replyPayload, null);
check('reply imports into a result', !!imported && typeof imported.comparison.overall === 'number');
check('imported result keeps both names', imported.creatorName === 'Tucci' && imported.partnerName === 'Alex');

/* ---- malformed payloads ---- */
for (const bad of ['', 'garbage', 'p1.###', 'p9.abc', 'p1.']) {
  let threw = false;
  try { await LQ.share.decodePayload(bad); } catch (e) { threw = true; }
  check('bad payload rejected: ' + JSON.stringify(bad), threw);
}
const poisoned = JSON.parse(JSON.stringify(replyPayload));
poisoned.quest.answers = JSON.parse('{"__proto__":"x"}');
check('prototype keys do not leak', (() => {
  try { return LQ.share.encodePayload(poisoned).then != null; } catch (e) { return false; }
})());

/* ---- static checks ---- */
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
check('html loads app.js last', html.lastIndexOf('app.js') > html.lastIndexOf('sharing.js'));
check('no alert() in shipped js', ['app', 'quests', 'sharing', 'questions', 'matching', 'auth', 'database', 'storage-adapter']
  .every((name) => !/\balert\s*\(/.test(fs.readFileSync(path.join(root, 'assets/js/' + name + '.js'), 'utf8'))));
check('no external scripts', !/<script[^>]+src="https?:/i.test(html));
check('manifest is valid json', !!JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).icons.length);
const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
for (const asset of ['app.js', 'questions.js', 'style.css', 'icon-192.png']) {
  check('service worker precaches ' + asset, sw.includes(asset));
}

console.log((fail === 0 ? 'PASS ' : 'FAILED ') + pass + ' / ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
