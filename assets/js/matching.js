/* LOVE QUEST — answer comparison / scoring
 * Owner: Doer. Pure functions only: no DOM, no storage, no network.
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};
  var LQ = window.LQ;

  /* ------------------------------------------------------------------ */
  /* Constants                                                           */
  /* ------------------------------------------------------------------ */

  var SIMILAR_SCORE = 0.6;   // equivalent option (via sim) or "close enough"
  var MATCH_SCORE = 0.75;    // at or above this a comparison counts as a match
  var TEXT_CAP = 0.95;       // free text never scores above this
  var MAX_TEXT_LEN = 400;    // guard against huge inputs

  var DISCLAIMER = 'Compatibility here is a playful comparison of answers — not a scientific prediction.';

  var FALLBACK_CATEGORIES = [
    { key: 'romantic', label: 'Romantic', emoji: '❤️' },
    { key: 'personality', label: 'Personality', emoji: '🧩' },
    { key: 'future', label: 'Future', emoji: '🌅' },
    { key: 'funny', label: 'Funny', emoji: '😂' },
    { key: 'deep', label: 'Deep', emoji: '🌊' }
  ];

  var LEVELS = [
    {
      key: 'soul', min: 90, max: 100, title: 'Soul Connection', emoji: '❤️',
      message: 'Suspiciously in sync. Keep talking, you two.'
    },
    {
      key: 'beautiful', min: 75, max: 89, title: 'Beautiful Connection', emoji: '💕',
      message: 'Mostly the same page, with enough difference to keep it interesting.'
    },
    {
      key: 'closer', min: 55, max: 74, title: 'Getting Closer', emoji: '🌹',
      message: 'Plenty of overlap. The gaps are good conversation starters.'
    },
    {
      key: 'different', min: 35, max: 54, title: 'Different But Interesting', emoji: '✨',
      message: 'You see things differently — that can be a feature, not a bug.'
    },
    {
      key: 'discovering', min: 0, max: 34, title: 'Still Discovering Each Other', emoji: '💫',
      message: 'Early days. Curiosity beats guessing every time.'
    }
  ];

  /* ------------------------------------------------------------------ */
  /* Small utilities                                                     */
  /* ------------------------------------------------------------------ */

  function clamp01(n) {
    if (!isFinite(n)) return 0;
    if (n < 0) return 0;
    if (n > 1) return 1;
    return n;
  }

  function round(n, places) {
    var f = Math.pow(10, places || 3);
    return Math.round(n * f) / f;
  }

  function categoryMeta(key) {
    var list = Array.isArray(LQ.CATEGORIES) ? LQ.CATEGORIES : FALLBACK_CATEGORIES;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].key === key) return list[i];
    }
    for (var j = 0; j < FALLBACK_CATEGORIES.length; j++) {
      if (FALLBACK_CATEGORIES[j].key === key) return FALLBACK_CATEGORIES[j];
    }
    return { key: key, label: String(key || 'Other'), emoji: '•' };
  }

  function canonicalValue(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') return isFinite(value) ? String(value) : '';
    if (typeof value === 'string') return value.trim();
    return '';
  }

  function isEmptyAnswer(value) {
    var v = canonicalValue(value);
    return v === '';
  }

  /* ------------------------------------------------------------------ */
  /* Text comparison                                                     */
  /* ------------------------------------------------------------------ */

  var EMOJI_NOISE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu;

  function normalizeText(value) {
    if (value === null || value === undefined) return '';
    var s = String(value);
    try { s = s.normalize('NFKC'); } catch (e) { /* older engines */ }
    s = s.toLowerCase();
    s = s.replace(EMOJI_NOISE, ' ');
    s = s.replace(/[^\p{L}\p{N}\s]+/gu, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  function tokenSet(normalized) {
    var set = {};
    var tokens = normalized ? normalized.split(' ') : [];
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i]) set[tokens[i]] = true;
    }
    return set;
  }

  function jaccard(aTokens, bTokens) {
    var keysA = Object.keys(aTokens);
    var keysB = Object.keys(bTokens);
    if (!keysA.length || !keysB.length) return 0;
    var inter = 0;
    for (var i = 0; i < keysA.length; i++) {
      if (Object.prototype.hasOwnProperty.call(bTokens, keysA[i])) inter++;
    }
    var union = keysA.length + keysB.length - inter;
    return union ? inter / union : 0;
  }

  function bigrams(compact) {
    var counts = {};
    if (compact.length < 2) {
      if (compact) counts[compact] = 1;
      return counts;
    }
    for (var i = 0; i < compact.length - 1; i++) {
      var g = compact.substr(i, 2);
      counts[g] = (counts[g] || 0) + 1;
    }
    return counts;
  }

  function bigramDice(a, b) {
    var A = bigrams(a.replace(/ /g, ''));
    var B = bigrams(b.replace(/ /g, ''));
    var keysA = Object.keys(A);
    var keysB = Object.keys(B);
    if (!keysA.length || !keysB.length) return 0;
    var totalA = 0, totalB = 0, inter = 0;
    var i;
    for (i = 0; i < keysA.length; i++) totalA += A[keysA[i]];
    for (i = 0; i < keysB.length; i++) totalB += B[keysB[i]];
    for (i = 0; i < keysA.length; i++) {
      var k = keysA[i];
      if (Object.prototype.hasOwnProperty.call(B, k)) {
        inter += Math.min(A[k], B[k]);
      }
    }
    return (totalA + totalB) ? (2 * inter) / (totalA + totalB) : 0;
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (!la) return lb;
    if (!lb) return la;
    var prev = new Array(lb + 1);
    var cur = new Array(lb + 1);
    var i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      cur[0] = i;
      for (j = 1; j <= lb; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      var tmp = prev;
      prev = cur;
      cur = tmp;
    }
    return prev[lb];
  }

  function textSimilarity(a, b) {
    var na = normalizeText(a);
    var nb = normalizeText(b);
    if (!na || !nb) return 0;
    if (na.length > MAX_TEXT_LEN) na = na.slice(0, MAX_TEXT_LEN);
    if (nb.length > MAX_TEXT_LEN) nb = nb.slice(0, MAX_TEXT_LEN);
    if (na === nb) return 1;

    var jac = jaccard(tokenSet(na), tokenSet(nb));
    var dice = bigramDice(na, nb);
    var lev = 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
    return clamp01(0.45 * jac + 0.35 * dice + 0.20 * lev);
  }

  /* ------------------------------------------------------------------ */
  /* Answer helpers                                                      */
  /* ------------------------------------------------------------------ */

  function findOption(options, value) {
    var v = canonicalValue(value);
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      if (!o) continue;
      if (canonicalValue(o.v) === v) return o;
    }
    return null;
  }

  function optionsEquivalent(aOpt, bOpt) {
    if (!aOpt || !bOpt) return false;
    if (canonicalValue(aOpt.v) === canonicalValue(bOpt.v)) return true;
    var aSim = Array.isArray(aOpt.sim) ? aOpt.sim : [];
    var bSim = Array.isArray(bOpt.sim) ? bOpt.sim : [];
    var bv = canonicalValue(bOpt.v);
    var av = canonicalValue(aOpt.v);
    var i;
    for (i = 0; i < aSim.length; i++) {
      if (canonicalValue(aSim[i]) === bv) return true;
    }
    for (i = 0; i < bSim.length; i++) {
      if (canonicalValue(bSim[i]) === av) return true;
    }
    return false;
  }

  function labelFor(question, value) {
    if (isEmptyAnswer(value)) return '—';
    var options = question && Array.isArray(question.options) ? question.options : [];
    var opt = findOption(options, value);
    if (opt && opt.label !== undefined) return String(opt.label);
    return String(canonicalValue(value));
  }

  function verdictFor(score) {
    if (score >= MATCH_SCORE) return 'match';
    if (score >= SIMILAR_SCORE) return 'close';
    return 'different';
  }

  /* ------------------------------------------------------------------ */
  /* Scoring one question                                                */
  /* ------------------------------------------------------------------ */

  function scoreAnswer(question, a, b) {
    var q = question || {};
    var av = canonicalValue(a);
    var bv = canonicalValue(b);

    if (!av || !bv) {
      return { score: 0, verdict: 'different', reason: 'One side left this unanswered.' };
    }

    var options = Array.isArray(q.options) ? q.options : [];
    var aOpt = findOption(options, av);
    var bOpt = findOption(options, bv);
    var isChoice = options.length > 0 && !!(aOpt && bOpt) && q.type !== 'text';

    if (isChoice) {
      if (av === bv) {
        return {
          score: 1,
          verdict: 'match',
          reason: 'Same answer: ' + String(aOpt.label) + '.'
        };
      }
      if (optionsEquivalent(aOpt, bOpt)) {
        return {
          score: SIMILAR_SCORE,
          verdict: 'close',
          reason: 'Equivalent answers: ' + String(aOpt.label) + ' and ' + String(bOpt.label) + '.'
        };
      }
      return {
        score: 0,
        verdict: 'different',
        reason: 'Different answers: ' + String(aOpt.label) + ' vs ' + String(bOpt.label) + '.'
      };
    }

    // Free text, or a value that is not one of the declared options.
    // Binary answers still compare as choices even when options are absent.
    var binaryPair = /^(true|false)$/;
    var yesNoPair = /^(yes|no)$/;
    if ((binaryPair.test(av) && binaryPair.test(bv)) ||
        (yesNoPair.test(av) && yesNoPair.test(bv))) {
      if (av === bv) {
        return {
          score: 1,
          verdict: 'match',
          reason: 'Same answer: ' + av + '.'
        };
      }
      return {
        score: 0,
        verdict: 'different',
        reason: 'Opposite answers: ' + av + ' vs ' + bv + '.'
      };
    }

    var sim = Math.min(textSimilarity(av, bv), TEXT_CAP);
    var verdict = verdictFor(sim);
    var reason;
    if (verdict === 'match') {
      reason = 'Your wording overlaps strongly (' + Math.round(sim * 100) + '%).';
    } else if (verdict === 'close') {
      reason = 'Some overlap in what you wrote (' + Math.round(sim * 100) + '%).';
    } else {
      reason = 'Your answers say different things (' + Math.round(sim * 100) + '% overlap).';
    }
    return { score: round(sim, 3), verdict: verdict, reason: reason };
  }

  /* ------------------------------------------------------------------ */
  /* Level                                                               */
  /* ------------------------------------------------------------------ */

  function levelFor(score) {
    var n = Number(score);
    if (!isFinite(n)) n = 0;
    for (var i = 0; i < LEVELS.length; i++) {
      if (n >= LEVELS[i].min) return LEVELS[i];
    }
    return LEVELS[LEVELS.length - 1];
  }

  /* ------------------------------------------------------------------ */
  /* Compare two answer sets                                             */
  /* ------------------------------------------------------------------ */

  function compare(questions, answersA, answersB, opts) {
    opts = opts || {};
    var list = Array.isArray(questions) ? questions : [];
    var A = (answersA && typeof answersA === 'object') ? answersA : {};
    var B = (answersB && typeof answersB === 'object') ? answersB : {};
    var catFilter = Array.isArray(opts.categories) && opts.categories.length ? opts.categories : null;
    var typeFilter = Array.isArray(opts.types) && opts.types.length ? opts.types : null;

    var catTotals = {};
    var catWeights = {};
    var totals = { weight: 0, scored: 0 };
    var breakdown = [];
    var exact = 0, close = 0, different = 0;

    var categoryKeys = (LQ.CATEGORY_KEYS && LQ.CATEGORY_KEYS.length)
      ? LQ.CATEGORY_KEYS.slice()
      : FALLBACK_CATEGORIES.map(function (c) { return c.key; });

    for (var i = 0; i < categoryKeys.length; i++) {
      catTotals[categoryKeys[i]] = 0;
      catWeights[categoryKeys[i]] = 0;
    }

    for (var j = 0; j < list.length; j++) {
      var q = list[j];
      if (!q || !q.id) continue;
      if (catFilter && catFilter.indexOf(q.category) === -1) continue;
      if (typeFilter && typeFilter.indexOf(q.type) === -1) continue;

      var aVal = A[q.id];
      var bVal = B[q.id];
      if (isEmptyAnswer(aVal) || isEmptyAnswer(bVal)) continue;

      var result = scoreAnswer(q, aVal, bVal);
      var weight = Number(q.weight);
      if (!isFinite(weight) || weight <= 0) weight = 1;

      if (result.verdict === 'match') exact++;
      else if (result.verdict === 'close') close++;
      else different++;

      if (!(q.category in catTotals)) {
        catTotals[q.category] = 0;
        catWeights[q.category] = 0;
      }
      catTotals[q.category] += result.score * weight;
      catWeights[q.category] += weight;

      totals.scored += result.score * weight;
      totals.weight += weight;

      breakdown.push({
        qid: q.id,
        text: q.text,
        category: q.category,
        type: q.type,
        aLabel: labelFor(q, aVal),
        bLabel: labelFor(q, bVal),
        score: round(result.score, 3),
        verdict: result.verdict,
        subjective: !!q.subjective,
        weight: weight
      });
    }

    var categories = {};
    var strongest = null;
    var weakest = null;
    var allKeys = Object.keys(catTotals);

    for (var k = 0; k < allKeys.length; k++) {
      var key = allKeys[k];
      var w = catWeights[key];
      var score = null;
      if (w > 0) {
        score = Math.round((catTotals[key] / w) * 100);
        score = Math.max(0, Math.min(100, score));
        var meta = categoryMeta(key);
        var entry = { category: key, label: meta.label, emoji: meta.emoji, score: score };
        if (!strongest || entry.score > strongest.score) strongest = entry;
        if (!weakest || entry.score < weakest.score) weakest = entry;
      }
      categories[key] = score;
    }

    var overall = totals.weight > 0
      ? Math.max(0, Math.min(100, Math.round((totals.scored / totals.weight) * 100)))
      : 0;

    var funniest = null;
    for (var f = 0; f < breakdown.length; f++) {
      var item = breakdown[f];
      if (item.category !== 'funny') continue;
      if (!funniest || item.score < funniest.score) {
        funniest = {
          qid: item.qid,
          text: item.text,
          aLabel: item.aLabel,
          bLabel: item.bLabel,
          score: item.score
        };
      }
    }

    var subjective = [];
    var objective = [];
    for (var s = 0; s < breakdown.length; s++) {
      if (breakdown[s].subjective) subjective.push(breakdown[s]);
      else objective.push(breakdown[s]);
    }

    return {
      overall: overall,
      categories: categories,
      compared: breakdown.length,
      exact: exact,
      close: close,
      different: different,
      breakdown: breakdown,
      strongest: strongest,
      weakest: weakest,
      funniest: funniest,
      subjective: subjective,
      objective: objective,
      level: levelFor(overall),
      matchedCount: exact + close,
      disclaimer: DISCLAIMER
    };
  }

  /* ------------------------------------------------------------------ */
  /* Exports                                                             */
  /* ------------------------------------------------------------------ */

  LQ.matching = {
    SIMILAR_SCORE: SIMILAR_SCORE,
    MATCH_SCORE: MATCH_SCORE,
    TEXT_CAP: TEXT_CAP,
    DISCLAIMER: DISCLAIMER,
    LEVELS: LEVELS,
    normalizeText: normalizeText,
    textSimilarity: textSimilarity,
    scoreAnswer: scoreAnswer,
    labelFor: labelFor,
    verdictFor: verdictFor,
    levelFor: levelFor,
    compare: compare
  };
})();
