/**
 * Love Quest — quests.js
 * Quest lifecycle: creation, invitation links, partner submissions, reply
 * imports and result persistence. Everything is local unless a link is shared.
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};

  var GUEST_KEY = 'lq.guestResults.v1';
  var GUEST_LIMIT = 25;

  function randomId(prefix) {
    var bytes = new Uint8Array(9);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    var out = '';
    for (var j = 0; j < bytes.length; j++) out += bytes[j].toString(36).padStart(2, '0');
    return prefix + '_' + out.slice(0, 14);
  }

  function db() {
    return LQ.db || null;
  }

  function adapter() {
    if (LQ.storage && typeof LQ.storage.getActive === 'function') return LQ.storage.getActive();
    var store = db();
    if (!store) return null;
    // Keep the quest layer usable in isolated tests and older embeds that
    // provide only the original IndexedDB facade.
    return {
      saveQuest: function (q) { return store.putQuest ? store.putQuest(q) : store.put('quests', q); },
      getQuest: function (id) { return store.getQuest ? store.getQuest(id) : store.get('quests', id); },
      listQuests: function (ownerId) { return store.listQuests(ownerId); },
      saveResult: function (r) { return store.putResult(r); },
      getResult: function (id) { return store.get('results', id); },
      listResults: function (ownerId) { return store.listResults(ownerId); },
      deleteQuest: function (id) { return store.deleteQuest(id); },
      deleteResult: function (id) { return store.del('results', id); }
    };
  }

  function answeredCount(answers) {
    if (!answers || typeof answers !== 'object') return 0;
    return Object.keys(answers).filter(function (key) {
      var value = answers[key];
      return value !== '' && value !== null && value !== undefined;
    }).length;
  }

  function isExpired(quest) {
    return !!(quest && quest.expiresAt && Date.now() > quest.expiresAt);
  }

  function displayName(user, fallback) {
    if (!user) return fallback || 'Someone';
    return user.displayName || user.username || fallback || 'Someone';
  }

  /* ------------------------------------------------------------------ */
  /* Local guest result storage (for partners without an account)        */
  /* ------------------------------------------------------------------ */

  function guestResults() {
    try {
      var raw = localStorage.getItem(GUEST_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function saveGuestResult(result) {
    try {
      var list = guestResults().filter(function (item) { return item.id !== result.id; });
      list.unshift(result);
      localStorage.setItem(GUEST_KEY, JSON.stringify(list.slice(0, GUEST_LIMIT)));
    } catch (e) { /* storage full or blocked: the live result still renders */ }
  }

  function removeGuestResult(id) {
    try {
      localStorage.setItem(GUEST_KEY, JSON.stringify(guestResults().filter(function (item) {
        return item.id !== id;
      })));
    } catch (e) { /* ignore */ }
  }

  function clearGuestResults() {
    try { localStorage.removeItem(GUEST_KEY); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /* Quests                                                             */
  /* ------------------------------------------------------------------ */

  async function createQuest(input) {
    var questions = Array.isArray(input.questions) ? input.questions : [];
    if (!questions.length) throw new Error('Pick at least one question.');
    if (!input.user || !input.user.id) throw new Error('Create a local account first — quests are saved on your device.');

    var expiryDays = Number(input.expiryDays) || 0;
    var quest = {
      id: randomId('qst'),
      ownerId: input.user.id,
      ownerName: displayName(input.user, 'You'),
      title: String(input.title || 'A Love Quest').slice(0, 120),
      relationship: String(input.relationship || 'crush').slice(0, 30),
      category: String(input.category || 'custom').slice(0, 30),
      intro: String(input.intro || '').slice(0, 500),
      anonymous: !!input.anonymous,
      shareAnswers: input.shareAnswers !== false,
      questions: questions,
      answers: input.answers || {},
      status: 'open',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      expiresAt: expiryDays > 0 ? Date.now() + expiryDays * 86400000 : null
    };

    var store = adapter();
    if (store && store.saveQuest) {
      var saved = await store.saveQuest(quest);
      if (saved && saved.persisted === false) quest.shareLink = saved.link;
    } else if (db() && db().put) {
      await db().put('quests', quest);
    } else {
      throw new Error('Local storage for quests is unavailable in this browser.');
    }
    return quest;
  }

  async function getQuest(id) {
    var store = adapter();
    if (!store || !store.getQuest || !id) return null;
    try {
      return await store.getQuest(id);
    } catch (e) { return null; }
  }

  async function listQuests(ownerId) {
    var store = adapter();
    if (!store || !store.listQuests || !ownerId) return [];
    try {
      var list = await store.listQuests(ownerId);
      return (list || []).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    } catch (e) { return []; }
  }

  async function updateQuest(quest, patch) {
    var store = adapter();
    var next = Object.assign({}, quest, patch, { updatedAt: Date.now() });
    if (store && store.saveQuest) await store.saveQuest(next);
    else if (db() && db().put) await db().put('quests', next);
    return next;
  }

  async function deleteQuest(id) {
    var store = adapter();
    if (!store || !store.deleteQuest) return false;
    await store.deleteQuest(id);
    // Results made from this quest stay, they are their own memories.
    return true;
  }

  async function buildLink(quest, mode) {
    if (!LQ.share || !LQ.share.questLink) throw new Error('Sharing is unavailable.');
    if (mode === 'private') return LQ.share.questLink(quest, 'private');
    return LQ.share.questLink(quest, 'instant');
  }

  async function parseInvite(code) {
    if (!LQ.share || !LQ.share.decodePayload) throw new Error('Sharing is unavailable.');
    return LQ.share.decodePayload(code);
  }

  /* ------------------------------------------------------------------ */
  /* Comparison + results                                               */
  /* ------------------------------------------------------------------ */

  function buildComparison(questions, answersA, answersB) {
    if (!LQ.matching || !LQ.matching.compare) throw new Error('The matching engine did not load.');
    return LQ.matching.compare(questions, answersA, answersB);
  }

  function buildResult(opts) {
    var comparison = buildComparison(opts.questions, opts.answersA, opts.answersB);
    return {
      id: randomId('res'),
      questId: opts.questId,
      ownerId: opts.ownerId || null,
      role: opts.role || 'partner',
      title: opts.title || 'Love Quest',
      relationship: opts.relationship || 'crush',
      category: opts.category || 'custom',
      creatorName: opts.creatorName || 'They',
      partnerName: opts.partnerName || 'You',
      questions: opts.questions,
      answersA: opts.answersA || {},
      answersB: opts.answersB || {},
      comparison: comparison,
      createdAt: Date.now()
    };
  }

  function sameAnswers(a, b) {
    try {
      var left = JSON.stringify(a || {});
      var right = JSON.stringify(b || {});
      return left === right;
    } catch (e) { return false; }
  }

  async function findDuplicate(ownerId, questId, partnerName, answers) {
    var list = ownerId ? await listResults(ownerId) : guestResults();
    return list.find(function (item) {
      return item.questId === questId &&
        String(item.partnerName) === String(partnerName) &&
        sameAnswers(item.answersB, answers);
    }) || null;
  }

  async function saveResult(result) {
    var store = adapter();
    if (result.ownerId && store && store.saveResult) {
      await store.saveResult(result);
    } else {
      saveGuestResult(result);
    }
    return result;
  }

  async function listResults(ownerId) {
    if (!ownerId) return guestResults().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var store = adapter();
    if (!store || !store.listResults) return [];
    try {
      var list = await store.listResults(ownerId);
      return (list || []).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    } catch (e) { return []; }
  }

  async function getResult(id) {
    var store = adapter();
    if (store && store.getResult) {
      try {
        var found = await store.getResult(id);
        if (found) return found;
      } catch (e) { /* fall through to guest results */ }
    }
    return guestResults().find(function (item) { return item.id === id; }) || null;
  }

  async function deleteResult(result) {
    if (!result) return;
    if (result.ownerId) {
      var store = adapter();
      if (store && store.deleteResult) {
        try { await store.deleteResult(result.id); } catch (e) { /* ignore */ }
      }
    } else {
      removeGuestResult(result.id);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Partner flow                                                       */
  /* ------------------------------------------------------------------ */

  /**
   * A partner submits answers.
   * - If the creator's answers are in the payload (instant link), or the quest
   *   exists on this device, the comparison is computed right away.
   * - Otherwise the partner gets a reply link/code to send back.
   */
  async function submitPartner(opts) {
    var payload = opts.payload;
    var invite = payload.quest;
    var partnerName = String(opts.name || 'Partner').slice(0, 60);
    var answers = opts.answers || {};

    if (isExpired(invite)) throw new Error('This quest has expired. Ask your partner for a fresh link.');

    var creatorAnswers = invite.answers && Object.keys(invite.answers).length ? invite.answers : null;
    var localQuest = await getQuest(invite.id);
    if (!creatorAnswers && localQuest && localQuest.answers) {
      creatorAnswers = localQuest.answers;
    }

    if (creatorAnswers && answeredCount(creatorAnswers) > 0) {
      var duplicate = await findDuplicate(opts.user ? opts.user.id : null, invite.id, partnerName, answers);
      if (duplicate) return { mode: 'instant', result: duplicate, duplicate: true };

      var result = buildResult({
        questId: invite.id,
        ownerId: opts.user ? opts.user.id : null,
        role: 'partner',
        title: invite.title,
        relationship: invite.relationship,
        category: invite.category,
        creatorName: (localQuest && localQuest.ownerName) || invite.by || 'Your partner',
        partnerName: partnerName,
        questions: invite.questions,
        answersA: creatorAnswers,
        answersB: answers
      });
      await saveResult(result);
      return { mode: 'instant', result: result };
    }

    // Private quest: no creator answers here, so hand back a reply link.
    var link = await LQ.share.replyLink(payload, partnerName, answers);
    return {
      mode: 'private',
      replyLink: link,
      replyCode: link.split('quest=')[1] || '',
      invite: invite,
      partnerName: partnerName,
      answers: answers
    };
  }

  /**
   * Creator imports a partner's reply link and gets the comparison.
   */
  async function importReply(payload, user) {
    var invite = payload.quest;
    var partner = payload.partner;
    if (!partner || !partner.answers) throw new Error('That reply link has no answers in it.');

    var quest = await getQuest(invite.id);
    if (!quest) {
      // Fall back to an instant payload that carries the creator answers.
      if (!invite.answers) throw new Error('Open this link on the device where you created the quest.');
      quest = {
        id: invite.id,
        title: invite.title,
        category: invite.category,
        ownerName: 'You',
        answers: invite.answers,
        questions: invite.questions
      };
    }
    if (user && quest.ownerId && quest.ownerId !== user.id) {
      throw new Error('This quest belongs to another local account on this device.');
    }

    var duplicate = await findDuplicate(user ? user.id : null, quest.id, partner.name, partner.answers);
    if (duplicate) return duplicate;

    var result = buildResult({
      questId: quest.id,
      ownerId: user ? user.id : (quest.ownerId || null),
      role: 'creator',
      title: quest.title,
      relationship: quest.relationship || invite.relationship,
      category: quest.category,
      creatorName: quest.ownerName || displayName(user, 'You'),
      partnerName: partner.name,
      questions: quest.questions || invite.questions,
      answersA: quest.answers || {},
      answersB: partner.answers
    });
    await saveResult(result);
    return result;
  }

  /** Build a link containing a finished result, so both people can open it. */
  async function resultLinkFor(result) {
    return LQ.share.resultLink({
      questId: result.questId,
      title: result.title,
      relationship: result.relationship,
      category: result.category,
      questions: result.questions,
      answersA: result.answersA,
      answersB: result.answersB,
      creatorName: result.creatorName,
      partnerName: result.partnerName
    });
  }

  LQ.quests = {
    createQuest: createQuest,
    getQuest: getQuest,
    listQuests: listQuests,
    updateQuest: updateQuest,
    deleteQuest: deleteQuest,
    buildLink: buildLink,
    parseInvite: parseInvite,
    submitPartner: submitPartner,
    importReply: importReply,
    saveResult: saveResult,
    listResults: listResults,
    getResult: getResult,
    deleteResult: deleteResult,
    resultLinkFor: resultLinkFor,
    guestResults: guestResults,
    clearGuestResults: clearGuestResults,
    buildComparison: buildComparison,
    answeredCount: answeredCount,
    isExpired: isExpired,
    randomId: randomId
  };
})();
