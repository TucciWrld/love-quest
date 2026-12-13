// LOVE QUEST — questions.js tests. Plain node, no dependencies:
//   node tests/questions.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const source = readFileSync(join(root, 'assets/js/questions.js'), 'utf8');

const sandbox = {};
new Function('window', source)(sandbox);
const LQ = sandbox.LQ;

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

const CATS = ['romantic', 'personality', 'future', 'funny', 'deep'];
const TYPES = ['mc', 'tf', 'yesno', 'text', 'emoji'];
const bank = LQ.QUESTION_BANK;

/* ---------------------------------------------------------------- */
/* Bank shape                                                        */
/* ---------------------------------------------------------------- */

test('QUESTION_BANK is a non-empty array', () => {
  assert.ok(Array.isArray(bank));
  assert.ok(bank.length > 0);
});

test('bank has at least 120 questions', () => {
  assert.ok(bank.length >= 120, 'only ' + bank.length);
});

test('every question has the required shape', () => {
  for (const q of bank) {
    assert.equal(typeof q.id, 'string', 'id on ' + JSON.stringify(q.text));
    assert.ok(q.id.length > 0);
    assert.ok(CATS.includes(q.category), 'bad category ' + q.category + ' on ' + q.id);
    assert.ok(TYPES.includes(q.type), 'bad type ' + q.type + ' on ' + q.id);
    assert.equal(typeof q.text, 'string');
    assert.ok(q.text.trim().length > 0, 'empty text on ' + q.id);
    assert.equal(typeof q.hint, 'string');
    assert.ok(Array.isArray(q.options), 'options array on ' + q.id);
    assert.equal(typeof q.subjective, 'boolean');
    assert.ok(Number.isInteger(q.weight) && q.weight >= 1 && q.weight <= 3,
      'weight 1..3 on ' + q.id + ' got ' + q.weight);
    assert.ok(Array.isArray(q.tags), 'tags array on ' + q.id);
  }
});

test('ids are unique', () => {
  const seen = new Set();
  for (const q of bank) {
    assert.ok(!seen.has(q.id), 'duplicate id ' + q.id);
    seen.add(q.id);
  }
  assert.equal(seen.size, bank.length);
});

test('mc and emoji questions have 2+ well-formed options', () => {
  for (const q of bank) {
    if (q.type !== 'mc' && q.type !== 'emoji') continue;
    assert.ok(q.options.length >= 2, q.id + ' has ' + q.options.length + ' options');
    const vals = new Set();
    for (const o of q.options) {
      assert.equal(typeof o.v, 'string');
      assert.ok(o.v.length > 0);
      assert.equal(typeof o.label, 'string');
      assert.ok(o.label.length > 0);
      assert.ok(Array.isArray(o.sim), 'sim array on ' + q.id);
      assert.ok(!vals.has(o.v), 'duplicate option value ' + o.v + ' on ' + q.id);
      vals.add(o.v);
    }
  }
});

test('sim entries reference real sibling options and are not self', () => {
  for (const q of bank) {
    if (!q.options.length) continue;
    const vals = new Set(q.options.map((o) => o.v));
    for (const o of q.options) {
      if (!Array.isArray(o.sim)) continue;
      for (const s of o.sim) {
        assert.ok(vals.has(s), q.id + ' sim "' + s + '" is not an option');
        assert.notEqual(s, o.v, q.id + ' sim points at itself');
      }
    }
  }
});

test('tf questions use withBinaryOptions(true/false)', () => {
  for (const q of bank) {
    if (q.type !== 'tf') continue;
    assert.deepEqual(q.options, [
      { v: 'true', label: 'True' },
      { v: 'false', label: 'False' }
    ], q.id);
  }
});

test('yesno questions use withBinaryOptions(yes/no)', () => {
  for (const q of bank) {
    if (q.type !== 'yesno') continue;
    assert.deepEqual(q.options, [
      { v: 'yes', label: 'Yes' },
      { v: 'no', label: 'No' }
    ], q.id);
  }
});

test('text questions have no options', () => {
  for (const q of bank) {
    if (q.type !== 'text') continue;
    assert.equal(q.options.length, 0, q.id);
    assert.equal(q.subjective, true, 'text should be subjective: ' + q.id);
  }
});

test('every category has at least 20 questions', () => {
  for (const cat of CATS) {
    const n = LQ.questionsByCategory(cat).length;
    assert.ok(n >= 20, cat + ' has only ' + n);
    console.log('     ' + cat + ': ' + n + ' questions');
  }
});

test('CATEGORIES has the five documented categories', () => {
  assert.equal(LQ.CATEGORIES.length, 5);
  for (const cat of LQ.CATEGORIES) {
    assert.ok(CATS.includes(cat.key));
    for (const field of ['label', 'emoji', 'blurb']) {
      assert.equal(typeof cat[field], 'string');
      assert.ok(cat[field].length > 0, cat.key + '.' + field);
    }
  }
  assert.deepEqual(LQ.CATEGORIES.map((c) => c.key), CATS);
});

test('the 10 brief-example questions are present', () => {
  const tagged = bank.filter((q) => q.tags.includes('brief-example'));
  assert.equal(tagged.length, 10, 'found ' + tagged.length);
});

test('known brief question is verbatim', () => {
  const q = LQ.getQuestionById('rom_first_impression');
  assert.ok(q, 'missing rom_first_impression');
  assert.equal(q.text, 'What was your first impression of me?');
});

/* ---------------------------------------------------------------- */
/* Helpers                                                           */
/* ---------------------------------------------------------------- */

test('getQuestionById finds questions and returns null otherwise', () => {
  const q = LQ.getQuestionById(bank[0].id);
  assert.equal(q, bank[0]);
  assert.equal(LQ.getQuestionById('nope_missing'), null);
  assert.equal(LQ.getQuestionById(null), null);
});

test('questionsByCategory returns copies', () => {
  const list = LQ.questionsByCategory('funny');
  assert.ok(list.length >= 20);
  assert.ok(list.every((q) => q.category === 'funny'));
  list.length = 0;
  assert.ok(LQ.questionsByCategory('funny').length >= 20);
  assert.deepEqual(LQ.questionsByCategory('nope'), []);
});

test('withBinaryOptions builds both binary sets', () => {
  assert.deepEqual(LQ.withBinaryOptions('tf'), [
    { v: 'true', label: 'True' }, { v: 'false', label: 'False' }
  ]);
  assert.deepEqual(LQ.withBinaryOptions('yesno'), [
    { v: 'yes', label: 'Yes' }, { v: 'no', label: 'No' }
  ]);
});

test('withBinaryOptions returns fresh arrays', () => {
  const a = LQ.withBinaryOptions('tf');
  a[0].label = 'MUTATED';
  const b = LQ.withBinaryOptions('tf');
  assert.equal(b[0].label, 'True');
  assert.notEqual(a, b);
});

test('withBinaryOptions accepts a question object copy', () => {
  const original = { id: 'x', type: 'yesno', text: 'T', options: [] };
  const copy = LQ.withBinaryOptions(original);
  assert.equal(copy.id, 'x');
  assert.deepEqual(copy.options.map((o) => o.v), ['yes', 'no']);
  assert.equal(original.options.length, 0, 'original must be untouched');
  assert.notEqual(copy, original);
});

test('withBinaryOptions rejects junk', () => {
  assert.throws(() => LQ.withBinaryOptions('mc'), TypeError);
  assert.throws(() => LQ.withBinaryOptions(42), TypeError);
});

/* ---------------------------------------------------------------- */
/* Daily + random + templates                                        */
/* ---------------------------------------------------------------- */

test('DAILY_QUESTIONS has 7+ resolvable questions', () => {
  assert.ok(LQ.DAILY_QUESTIONS.length >= 7);
  for (const q of LQ.DAILY_QUESTIONS) {
    assert.equal(LQ.getQuestionById(q.id), q);
  }
});

test('DAILY_QUESTION_FOR is deterministic per date', () => {
  const a = LQ.DAILY_QUESTION_FOR('2026-12-13');
  const b = LQ.DAILY_QUESTION_FOR('2026-12-13');
  const c = LQ.DAILY_QUESTION_FOR(new Date(2026, 11, 13, 23, 59));
  assert.ok(a && a.id);
  assert.equal(a.id, b.id);
  assert.equal(a.id, c.id, 'Date and string should agree for the same local day');
});

test('DAILY_QUESTION_FOR varies across a fortnight', () => {
  const ids = new Set();
  for (let d = 1; d <= 14; d++) {
    ids.add(LQ.DAILY_QUESTION_FOR('2026-12-' + String(d).padStart(2, '0')).id);
  }
  assert.ok(ids.size >= 7, 'only ' + ids.size + ' distinct daily questions');
});

test('randomQuestions respects count, categories and types', () => {
  const five = LQ.randomQuestions(5);
  assert.equal(five.length, 5);
  assert.equal(new Set(five.map((q) => q.id)).size, 5);

  const funny = LQ.randomQuestions(6, { categories: ['funny'] });
  assert.equal(funny.length, 6);
  assert.ok(funny.every((q) => q.category === 'funny'));

  const tf = LQ.randomQuestions(4, { types: ['tf'] });
  assert.equal(tf.length, 4);
  assert.ok(tf.every((q) => q.type === 'tf'));

  assert.equal(LQ.randomQuestions(0).length, 0);
  assert.equal(LQ.randomQuestions(999).length, bank.length);
});

test('randomQuestions does not hand out the same object twice', () => {
  const picked = LQ.randomQuestions(20);
  assert.equal(new Set(picked.map((q) => q.id)).size, picked.length);
});

test('QUEST_TEMPLATES are well formed with 12-20 real ids', () => {
  assert.ok(LQ.QUEST_TEMPLATES.length >= 4);
  const ids = new Set(bank.map((q) => q.id));
  for (const t of LQ.QUEST_TEMPLATES) {
    for (const field of ['key', 'title', 'category', 'blurb']) {
      assert.equal(typeof t[field], 'string', t.key + '.' + field);
      assert.ok(t[field].length > 0);
    }
    assert.ok(CATS.includes(t.category), 'bad template category ' + t.category);
    assert.ok(Array.isArray(t.questionIds));
    assert.ok(t.questionIds.length >= 12 && t.questionIds.length <= 20,
      t.key + ' has ' + t.questionIds.length + ' ids');
    assert.equal(new Set(t.questionIds).size, t.questionIds.length, t.key + ' duplicate ids');
    for (const id of t.questionIds) {
      assert.ok(ids.has(id), t.key + ' references unknown id ' + id);
    }
  }
  assert.equal(new Set(LQ.QUEST_TEMPLATES.map((t) => t.key)).size, LQ.QUEST_TEMPLATES.length);
});

/* ---------------------------------------------------------------- */
/* Custom questions                                                  */
/* ---------------------------------------------------------------- */

test('makeCustomQuestion builds a custom text question', () => {
  const q = LQ.makeCustomQuestion({ text: '  What is your favourite road?  ', category: 'future' });
  assert.ok(q.id.startsWith('custom_'));
  assert.equal(q.custom, true);
  assert.equal(q.text, 'What is your favourite road?');
  assert.equal(q.category, 'future');
  assert.equal(q.type, 'text');
  assert.equal(q.subjective, true);
  assert.equal(q.weight, 1);
  assert.deepEqual(q.options, []);
  assert.ok(q.tags.length === 0);
});

test('makeCustomQuestion never reuses an id', () => {
  const ids = new Set();
  for (let i = 0; i < 50; i++) ids.add(LQ.makeCustomQuestion({ text: 'Q' + i }).id);
  assert.equal(ids.size, 50);
});

test('makeCustomQuestion handles binary and choice types', () => {
  const yn = LQ.makeCustomQuestion({ text: 'Coffee?', type: 'yesno' });
  assert.deepEqual(yn.options.map((o) => o.v), ['yes', 'no']);
  const mc = LQ.makeCustomQuestion({
    text: 'Pick one',
    type: 'mc',
    options: ['One', 'Two']
  });
  assert.deepEqual(mc.options.map((o) => o.v), ['a', 'b']);
  assert.deepEqual(mc.options.map((o) => o.label), ['One', 'Two']);
  assert.equal(mc.subjective, false);
});

test('makeCustomQuestion falls back on unknown category and clamps weight', () => {
  const q = LQ.makeCustomQuestion({ text: 'Hi', category: 'nope', weight: 99 });
  assert.equal(q.category, 'romantic');
  assert.equal(q.weight, 3);
});

test('makeCustomQuestion keeps the custom pseudo-category', () => {
  const q = LQ.makeCustomQuestion({ text: 'Mine', category: 'custom' });
  assert.equal(q.category, 'custom');
});

test('makeCustomQuestion rejects empty text', () => {
  assert.throws(() => LQ.makeCustomQuestion({ text: '   ' }), TypeError);
  assert.throws(() => LQ.makeCustomQuestion(), TypeError);
});

/* ---------------------------------------------------------------- */
/* Purity / no-DOM                                                   */
/* ---------------------------------------------------------------- */

test('questions.js touches no DOM, storage or network', () => {
  assert.ok(!/\bdocument\b/.test(source), 'references document');
  assert.ok(!/\blocalStorage\b/.test(source), 'references localStorage');
  assert.ok(!/\bindexedDB\b/.test(source), 'references indexedDB');
  assert.ok(!/\bfetch\s*\(/.test(source), 'references fetch');
});

/* ---------------------------------------------------------------- */

console.log('\nPASS ' + pass + '  FAIL ' + fail);
if (fail > 0) process.exitCode = 1;
