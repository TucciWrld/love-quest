// LOVE QUEST — matching.js tests. Plain node, no dependencies:
//   node tests/matching.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const qSource = readFileSync(join(root, 'assets/js/questions.js'), 'utf8');
const mSource = readFileSync(join(root, 'assets/js/matching.js'), 'utf8');

const sandbox = {};
new Function('window', qSource)(sandbox);
new Function('window', mSource)(sandbox);
const LQ = sandbox.LQ;
const M = LQ.matching;

let pass = 0;
let fail = 0;
function test(name, fn) {
  try {
    fn();
    pass++;
    console.log('PASS ' + name);
  } catch (err) {
    fail++;
    console.log('FAIL ' + name + ' — ' + (err && err.message ? err.message : err));
  }
}

const CHOICE = (id, category, weight, subjective) => ({
  id,
  category,
  type: 'mc',
  text: 'Text for ' + id,
  hint: '',
  options: [
    { v: 'a', label: 'Option A', sim: ['b'] },
    { v: 'b', label: 'Option B', sim: ['a'] },
    { v: 'c', label: 'Option C', sim: [] }
  ],
  subjective: !!subjective,
  weight: weight,
  tags: []
});

/* ---------------------------------------------------------------- */
/* normalizeText                                                     */
/* ---------------------------------------------------------------- */

test('normalizeText lowercases, strips punctuation and collapses spaces', () => {
  assert.equal(M.normalizeText('  Hello,   WORLD!!  '), 'hello world');
});

test('normalizeText strips emoji noise', () => {
  assert.equal(M.normalizeText('Love ❤️ you 🔥'), 'love you');
});

test('normalizeText handles null and non-strings safely', () => {
  assert.equal(M.normalizeText(null), '');
  assert.equal(M.normalizeText(undefined), '');
  assert.equal(M.normalizeText(42), '42');
});

/* ---------------------------------------------------------------- */
/* textSimilarity                                                    */
/* ---------------------------------------------------------------- */

test('textSimilarity is 1 for identical text and 0 for empty', () => {
  assert.equal(M.textSimilarity('the beach at sunset', 'the beach at sunset'), 1);
  assert.equal(M.textSimilarity('', ''), 0);
  assert.equal(M.textSimilarity('hello', ''), 0);
});

test('textSimilarity is symmetric and inside 0..1', () => {
  const pairs = [
    ['I love long walks on the beach', 'I really love walking on the beach'],
    ['pizza', 'sushi'],
    ['we should travel more', 'we should travel more often']
  ];
  for (const [a, b] of pairs) {
    const ab = M.textSimilarity(a, b);
    const ba = M.textSimilarity(b, a);
    assert.ok(ab >= 0 && ab <= 1, 'range ' + ab);
    assert.ok(Math.abs(ab - ba) < 1e-9, 'symmetry ' + ab + ' vs ' + ba);
  }
});

test('textSimilarity ranks related text above unrelated text', () => {
  const related = M.textSimilarity(
    'I want a quiet life near the sea',
    'I would like a quiet life by the sea'
  );
  const unrelated = M.textSimilarity('I want a quiet life near the sea', 'pineapple pizza');
  assert.ok(related > unrelated, related + ' !> ' + unrelated);
  assert.ok(related > 0.55, 'related scored only ' + related);
  assert.ok(related - unrelated > 0.3, 'poor separation');
  assert.ok(unrelated < 0.35, 'unrelated scored ' + unrelated);
});

test('textSimilarity tolerates very long input', () => {
  const long = 'word '.repeat(500);
  const score = M.textSimilarity(long, long + 'extra');
  assert.ok(score >= 0 && score <= 1);
});

/* ---------------------------------------------------------------- */
/* scoreAnswer                                                       */
/* ---------------------------------------------------------------- */

const mc = CHOICE('q_mc', 'romantic', 1);

test('scoreAnswer: same option scores 1 / match', () => {
  const r = M.scoreAnswer(mc, 'a', 'a');
  assert.equal(r.score, 1);
  assert.equal(r.verdict, 'match');
  assert.ok(r.reason.length > 0);
});

test('scoreAnswer: equivalent option scores SIMILAR_SCORE / close', () => {
  const r = M.scoreAnswer(mc, 'a', 'b');
  assert.equal(r.score, M.SIMILAR_SCORE);
  assert.equal(r.verdict, 'close');
});

test('scoreAnswer: equivalence works in both directions', () => {
  const forward = M.scoreAnswer(mc, 'a', 'b').score;
  const backward = M.scoreAnswer(mc, 'b', 'a').score;
  assert.equal(forward, backward);
});

test('scoreAnswer: different options score 0 / different', () => {
  const r = M.scoreAnswer(mc, 'a', 'c');
  assert.equal(r.score, 0);
  assert.equal(r.verdict, 'different');
});

test('scoreAnswer: missing answers score 0 and say so', () => {
  for (const [a, b] of [[null, 'a'], ['a', undefined], ['   ', 'a'], ['', '']]) {
    const r = M.scoreAnswer(mc, a, b);
    assert.equal(r.score, 0);
    assert.equal(r.verdict, 'different');
    assert.ok(/unanswered/i.test(r.reason), r.reason);
  }
});

test('scoreAnswer: booleans compare against tf options', () => {
  const tf = LQ.getQuestionById('fut_kids');
  assert.ok(tf && tf.type === 'tf');
  assert.equal(M.scoreAnswer(tf, true, 'true').score, 1);
  assert.equal(M.scoreAnswer(tf, false, 'false').score, 1);
  assert.equal(M.scoreAnswer(tf, true, 'false').score, 0);
});

test('scoreAnswer: yes/no works with real bank question', () => {
  const yn = LQ.getQuestionById('rom_pda');
  assert.equal(M.scoreAnswer(yn, 'yes', 'yes').score, 1);
  assert.equal(M.scoreAnswer(yn, 'yes', 'no').score, 0);
});

test('scoreAnswer: identical text is capped at 0.95', () => {
  const textQ = { id: 't', category: 'deep', type: 'text', text: 'Why?', options: [], weight: 1, subjective: true };
  const r = M.scoreAnswer(textQ, 'I feel safe with you', 'I feel safe with you');
  assert.ok(r.score <= M.TEXT_CAP, 'score ' + r.score);
  assert.equal(r.score, 0.95);
  assert.equal(r.verdict, 'match');
});

test('scoreAnswer: similar text lands in close/match band, never above cap', () => {
  const textQ = { id: 't', category: 'deep', type: 'text', text: 'Why?', options: [], weight: 1, subjective: true };
  const r = M.scoreAnswer(textQ, 'I want a quiet life by the sea', 'I want a quiet life near the sea');
  assert.ok(r.score > 0.6 && r.score <= M.TEXT_CAP, 'score ' + r.score);
  assert.ok(r.verdict === 'close' || r.verdict === 'match');
});

test('scoreAnswer: unrelated text scores low', () => {
  const textQ = { id: 't', category: 'deep', type: 'text', text: 'Why?', options: [], weight: 1, subjective: true };
  const r = M.scoreAnswer(textQ, 'pizza', 'quantum physics');
  assert.ok(r.score < M.SIMILAR_SCORE, 'score ' + r.score);
  assert.equal(r.verdict, 'different');
});

test('scoreAnswer: tolerates a question with no options', () => {
  const q = { id: 'x', category: 'funny', type: 'mc', text: 'T', weight: 1 };
  const r = M.scoreAnswer(q, 'a', 'a');
  assert.equal(r.score, 0.95);
  assert.equal(r.verdict, 'match');
});

test('scoreAnswer: tolerates a missing question object', () => {
  const r = M.scoreAnswer(undefined, 'a', 'b');
  assert.equal(r.score, 0);
  assert.equal(r.verdict, 'different');
});

/* ---------------------------------------------------------------- */
/* Levels                                                            */
/* ---------------------------------------------------------------- */

test('levelFor covers every documented boundary', () => {
  assert.equal(M.levelFor(100).key, 'soul');
  assert.equal(M.levelFor(90).key, 'soul');
  assert.equal(M.levelFor(89).key, 'beautiful');
  assert.equal(M.levelFor(75).key, 'beautiful');
  assert.equal(M.levelFor(74).key, 'closer');
  assert.equal(M.levelFor(55).key, 'closer');
  assert.equal(M.levelFor(54).key, 'different');
  assert.equal(M.levelFor(35).key, 'different');
  assert.equal(M.levelFor(34).key, 'discovering');
  assert.equal(M.levelFor(0).key, 'discovering');
});

test('levels have title, emoji, message and sane ranges', () => {
  for (const l of M.LEVELS) {
    assert.equal(typeof l.title, 'string');
    assert.equal(typeof l.emoji, 'string');
    assert.equal(typeof l.message, 'string');
    assert.ok(l.min >= 0 && l.max <= 100 && l.min <= l.max, l.key);
    assert.ok(l.message.length > 0);
  }
});

/* ---------------------------------------------------------------- */
/* compare                                                           */
/* ---------------------------------------------------------------- */

test('compare: overall respects question weights', () => {
  const questions = [CHOICE('q1', 'romantic', 1), CHOICE('q2', 'romantic', 3)];
  const a = { q1: 'a', q2: 'a' };
  const b = { q1: 'a', q2: 'c' };
  const r = M.compare(questions, a, b);
  assert.equal(r.compared, 2);
  assert.equal(r.overall, 25, 'got ' + r.overall); // (1*1 + 0*3) / 4
  assert.equal(r.categories.romantic, 25);
  assert.equal(r.exact, 1);
  assert.equal(r.different, 1);
  assert.equal(r.close, 0);
  assert.equal(r.matchedCount, 1);
});

test('compare: perfect answers score 100 with soul level', () => {
  const questions = [CHOICE('q1', 'romantic', 1), CHOICE('q2', 'funny', 2)];
  const a = { q1: 'a', q2: 'c' };
  const r = M.compare(questions, a, a);
  assert.equal(r.overall, 100);
  assert.equal(r.level.key, 'soul');
  assert.equal(r.exact, 2);
  assert.equal(r.different, 0);
});

test('compare: unfilled categories are null, not 0', () => {
  const questions = [CHOICE('q1', 'funny', 1)];
  const r = M.compare(questions, { q1: 'a' }, { q1: 'a' });
  assert.equal(r.categories.funny, 100);
  for (const key of ['romantic', 'personality', 'future', 'deep']) {
    assert.equal(r.categories[key], null, key + ' should be null');
  }
});

test('compare: no answers at all is safe (overall 0, discovering)', () => {
  const r = M.compare([CHOICE('q1', 'romantic', 1)], {}, {});
  assert.equal(r.overall, 0);
  assert.equal(r.compared, 0);
  assert.equal(r.matchedCount, 0);
  assert.equal(r.breakdown.length, 0);
  assert.equal(r.level.key, 'discovering');
  for (const key of Object.keys(r.categories)) {
    assert.equal(r.categories[key], null);
  }
});

test('compare: skips unanswered and unknown ids', () => {
  const questions = [CHOICE('q1', 'romantic', 1), CHOICE('q2', 'funny', 1)];
  const r = M.compare(questions, { q1: 'a', q2: '', nope: 'x' }, { q1: 'a', q2: 'b' });
  assert.equal(r.compared, 1);
  assert.equal(r.breakdown[0].qid, 'q1');
});

test('compare: counts add up and breakdown is complete', () => {
  const questions = [
    CHOICE('q1', 'romantic', 1),
    CHOICE('q2', 'future', 2),
    CHOICE('q3', 'deep', 3, true)
  ];
  const a = { q1: 'a', q2: 'a', q3: 'a' };
  const b = { q1: 'a', q2: 'b', q3: 'c' };
  const r = M.compare(questions, a, b);
  assert.equal(r.compared, r.breakdown.length);
  assert.equal(r.exact + r.close + r.different, r.compared);
  assert.equal(r.matchedCount, r.exact + r.close);
  for (const item of r.breakdown) {
    assert.equal(typeof item.qid, 'string');
    assert.equal(typeof item.text, 'string');
    assert.equal(typeof item.category, 'string');
    assert.equal(typeof item.type, 'string');
    assert.equal(typeof item.aLabel, 'string');
    assert.equal(typeof item.bLabel, 'string');
    assert.ok(item.score >= 0 && item.score <= 1);
    assert.ok(['match', 'close', 'different'].includes(item.verdict));
    assert.equal(typeof item.subjective, 'boolean');
  }
});

test('compare: labels resolve option text, not raw values', () => {
  const r = M.compare([CHOICE('q1', 'romantic', 1)], { q1: 'a' }, { q1: 'b' });
  assert.equal(r.breakdown[0].aLabel, 'Option A');
  assert.equal(r.breakdown[0].bLabel, 'Option B');
});

test('compare: splits subjective and objective items', () => {
  const questions = [CHOICE('q1', 'romantic', 1), CHOICE('q2', 'deep', 1, true)];
  const r = M.compare(questions, { q1: 'a', q2: 'a' }, { q1: 'a', q2: 'a' });
  assert.equal(r.subjective.length, 1);
  assert.equal(r.objective.length, 1);
  assert.equal(r.subjective[0].qid, 'q2');
});

test('compare: strongest and weakest categories', () => {
  const questions = [CHOICE('q1', 'romantic', 1), CHOICE('q2', 'funny', 1)];
  const r = M.compare(questions, { q1: 'a', q2: 'a' }, { q1: 'a', q2: 'c' });
  assert.equal(r.strongest.category, 'romantic');
  assert.equal(r.strongest.score, 100);
  assert.equal(r.weakest.category, 'funny');
  assert.equal(r.weakest.score, 0);
  assert.equal(typeof r.strongest.label, 'string');
  assert.equal(typeof r.strongest.emoji, 'string');
});

test('compare: funniest is the lowest scoring funny question', () => {
  const questions = [CHOICE('f1', 'funny', 1), CHOICE('f2', 'funny', 1), CHOICE('x1', 'deep', 1)];
  const r = M.compare(questions, { f1: 'a', f2: 'a', x1: 'a' }, { f1: 'a', f2: 'c', x1: 'c' });
  assert.ok(r.funniest, 'expected a funniest item');
  assert.equal(r.funniest.qid, 'f2');
  assert.equal(r.funniest.score, 0);
  assert.equal(typeof r.funniest.text, 'string');
});

test('compare: funniest is null when no funny question was answered', () => {
  const r = M.compare([CHOICE('x1', 'deep', 1)], { x1: 'a' }, { x1: 'a' });
  assert.equal(r.funniest, null);
});

test('compare: category filter limits the comparison', () => {
  const questions = [CHOICE('q1', 'romantic', 1), CHOICE('q2', 'funny', 1)];
  const r = M.compare(questions, { q1: 'a', q2: 'a' }, { q1: 'a', q2: 'c' }, { categories: ['funny'] });
  assert.equal(r.compared, 1);
  assert.equal(r.categories.funny, 0);
  assert.equal(r.categories.romantic, null);
});

test('compare: overall is always an integer 0..100', () => {
  const questions = LQ.QUESTION_BANK;
  const a = {};
  const b = {};
  for (const q of questions) {
    if (q.type === 'mc' || q.type === 'emoji') {
      a[q.id] = q.options[0].v;
      b[q.id] = q.options[1] ? q.options[1].v : q.options[0].v;
    } else if (q.type === 'tf') {
      a[q.id] = true;
      b[q.id] = 'false';
    } else if (q.type === 'yesno') {
      a[q.id] = 'yes';
      b[q.id] = 'no';
    } else {
      a[q.id] = 'I want a quiet life by the sea';
      b[q.id] = 'I want a loud life in the city';
    }
  }
  const r = M.compare(questions, a, b);
  assert.ok(Number.isInteger(r.overall), 'not an int: ' + r.overall);
  assert.ok(r.overall >= 0 && r.overall <= 100);
  assert.equal(r.compared, questions.length);
  assert.ok(r.level && r.level.key);
});

test('compare: works with real bank questions and sim options', () => {
  const q = LQ.getQuestionById('rom_love_emoji');
  const r = M.compare([q], { [q.id]: '❤️' }, { [q.id]: '🥰' });
  assert.equal(r.breakdown[0].score, M.SIMILAR_SCORE);
  assert.equal(r.breakdown[0].verdict, 'close');
});

test('compare: handles booleans and missing options defensively', () => {
  const tf = { id: 'b1', category: 'future', type: 'tf', text: 'Kids?', weight: 1, options: [] };
  const r = M.compare([tf], { b1: true }, { b1: false });
  assert.equal(r.compared, 1);
  assert.equal(r.breakdown[0].score, 0);
  assert.equal(r.breakdown[0].aLabel, 'true');
  assert.equal(r.breakdown[0].bLabel, 'false');
});

test('compare: returns the documented top-level shape and disclaimer', () => {
  const r = M.compare([CHOICE('q1', 'romantic', 1)], { q1: 'a' }, { q1: 'a' });
  for (const key of [
    'overall', 'categories', 'compared', 'exact', 'close', 'different',
    'breakdown', 'strongest', 'weakest', 'funniest', 'subjective',
    'objective', 'level', 'matchedCount', 'disclaimer'
  ]) {
    assert.ok(Object.prototype.hasOwnProperty.call(r, key), 'missing ' + key);
  }
  assert.equal(r.disclaimer, M.DISCLAIMER);
  assert.match(r.disclaimer, /not a scientific prediction/);
});

test('compare: malformed input does not throw', () => {
  assert.doesNotThrow(() => M.compare(null, null, null));
  assert.doesNotThrow(() => M.compare([], 'nope', 5));
  const r = M.compare(undefined, 'x', {});
  assert.equal(r.compared, 0);
});

/* ---------------------------------------------------------------- */
/* Purity                                                            */
/* ---------------------------------------------------------------- */

test('matching.js has no DOM, storage or network access', () => {
  assert.ok(!/\bdocument\b/.test(mSource), 'references document');
  assert.ok(!/\blocalStorage\b/.test(mSource), 'references localStorage');
  assert.ok(!/\bindexedDB\b/.test(mSource), 'references indexedDB');
  assert.ok(!/\bfetch\s*\(/.test(mSource), 'references fetch');
  assert.ok(!/console\.(log|error)/.test(mSource), 'logs in normal flow');
});

/* ---------------------------------------------------------------- */

console.log('\nPASS ' + pass + '  FAIL ' + fail);
if (fail > 0) process.exitCode = 1;
