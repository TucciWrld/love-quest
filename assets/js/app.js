/**
 * Love Quest — app.js
 * Single-page application: hash router, views, create/join flows, results.
 * No framework, no network, no build step.
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};

  var PREF_KEY = 'lq.prefs.v1';
  var AVATAR_EMOJI = ['💜', '❤️', '🦊', '🐻', '🌹', '🌙', '✨', '🦋', '🐱', '🐶', '🍓', '🎧', '🎨', '📚', '🌊', '🔥'];
  var CATEGORY_META = {
    romantic: { label: 'Romantic', emoji: '❤️' },
    personality: { label: 'Personality', emoji: '🫶' },
    future: { label: 'Future', emoji: '🌍' },
    funny: { label: 'Funny', emoji: '😄' },
    deep: { label: 'Deep', emoji: '💫' },
    custom: { label: 'Custom', emoji: '✨' }
  };
  var CAT_ORDER = ['romantic', 'personality', 'future', 'funny', 'deep'];
  var RELATIONSHIPS = [
    { key: 'crush', label: 'New Crush', emoji: '❤️', blurb: 'That first spark' },
    { key: 'dating', label: 'Dating', emoji: '💕', blurb: 'Building something' },
    { key: 'married', label: 'Married Couples', emoji: '💍', blurb: 'Deep roots' },
    { key: 'friends', label: 'Best Friends', emoji: '🫂', blurb: 'Platonic love' },
    { key: 'longdistance', label: 'Long Distance', emoji: '🌍', blurb: 'Miles apart, close' },
    { key: 'gettingtoknow', label: 'Getting To Know Each Other', emoji: '🌱', blurb: 'Early days' },
    { key: 'secret', label: 'Secret Admirer', emoji: '🤫', blurb: 'Anonymous invite' },
    { key: 'custom', label: 'Custom Quest', emoji: '✨', blurb: 'Your own rules' }
  ];

  var state = {
    user: null,
    prefs: { theme: 'dark' },
    installPrompt: null,
    route: { name: 'home', id: null, params: new URLSearchParams() }
  };

  var createDraft = null;
  var joinDraft = null;
  var prefill = null;
  var renderToken = 0;
  var confirmResolver = null;
  var avatarDraft = null;
  var lastRouteKey = '';
  var toastTimer = null;

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                      */
  /* ------------------------------------------------------------------ */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function attr(value) { return esc(value); }

  function truncate(value, max) {
    var s = String(value == null ? '' : value);
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function fmtDate(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) { return ''; }
  }

  function fmtRelative(ts) {
    if (!ts) return '';
    var diff = Date.now() - ts;
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return Math.round(diff / 60000) + ' min ago';
    if (diff < 86400000) return Math.round(diff / 3600000) + ' h ago';
    if (diff < 604800000) return Math.round(diff / 86400000) + ' d ago';
    return fmtDate(ts);
  }

  function catMeta(key) { return CATEGORY_META[key] || CATEGORY_META.custom; }
  function relationshipMeta(key) {
    for (var i = 0; i < RELATIONSHIPS.length; i++) {
      if (RELATIONSHIPS[i].key === key) return RELATIONSHIPS[i];
    }
    return RELATIONSHIPS[RELATIONSHIPS.length - 1];
  }

  function relationshipChip(key) {
    var meta = relationshipMeta(key);
    return '<span class="badge badge-rel">' + esc(meta.emoji + ' ' + meta.label) + '</span>';
  }

  function optionsFor(question) {
    if (Array.isArray(question.options) && question.options.length) return question.options;
    if (question.type === 'yesno') return [{ v: 'yes', label: 'Yes' }, { v: 'no', label: 'No' }];
    if (question.type === 'tf') return [{ v: 'true', label: 'True' }, { v: 'false', label: 'False' }];
    return [];
  }

  function labelFor(question, value) {
    if (value === undefined || value === null || value === '') return '—';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    var found = optionsFor(question).find(function (option) { return String(option.v) === String(value); });
    return found ? found.label : String(value);
  }

  function answeredCount(answers) {
    if (!answers || typeof answers !== 'object') return 0;
    return Object.keys(answers).filter(function (key) {
      var value = answers[key];
      return value !== '' && value !== null && value !== undefined;
    }).length;
  }

  function escAttr(value) { return esc(value); }

  /* ------------------------------------------------------------------ */
  /* Preferences + theme                                                */
  /* ------------------------------------------------------------------ */

  function loadPrefs() {
    try {
      var raw = localStorage.getItem(PREF_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return Object.assign({ theme: 'dark', daily: null, dailyPick: null, randomPick: null }, parsed && typeof parsed === 'object' ? parsed : {});
    } catch (e) { return { theme: 'dark', daily: null, dailyPick: null, randomPick: null }; }
  }

  function savePrefs(patch) {
    state.prefs = Object.assign({}, state.prefs, patch || {});
    try { localStorage.setItem(PREF_KEY, JSON.stringify(state.prefs)); } catch (e) { /* private mode */ }
    applyTheme();
  }

  function effectiveTheme() {
    var mode = state.prefs.theme || 'dark';
    if (mode === 'system') {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    return mode === 'light' ? 'light' : 'dark';
  }

  function applyTheme() {
    var mode = effectiveTheme();
    document.documentElement.setAttribute('data-theme', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'light' ? '#fdf3f8' : '#170b24');
  }

  /* ------------------------------------------------------------------ */
  /* Toast + modal                                                      */
  /* ------------------------------------------------------------------ */

  function toast(message, kind) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = String(message || '');
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 3800);
  }

  var lastFocus = null;

  function openModal(html, label) {
    var root = $('#modalRoot');
    if (!root) return;
    lastFocus = document.activeElement;
    root.innerHTML =
      '<div class="modal-backdrop" data-action="modal-bg">' +
        '<div class="modal glass" role="dialog" aria-modal="true" aria-label="' + attr(label || 'Dialog') + '">' +
          html +
        '</div>' +
      '</div>';
    document.body.classList.add('modal-open');
    var focusable = root.querySelector('input, textarea, select, button:not([disabled])');
    if (focusable) {
      try { focusable.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    }
  }

  function closeModal() {
    var root = $('#modalRoot');
    if (root) root.innerHTML = '';
    document.body.classList.remove('modal-open');
    if (lastFocus && document.contains(lastFocus)) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
    lastFocus = null;
  }

  function trapModalFocus(event) {
    var modal = $('#modalRoot .modal');
    if (!modal) return;
    var focusable = Array.prototype.filter.call(
      modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      function (el) { return el.offsetParent !== null || el === document.activeElement; }
    );
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function askConfirm(opts) {
    var options = opts || {};
    return new Promise(function (resolve) {
      confirmResolver = resolve;
      openModal(
        '<div class="modal-head">' +
          '<h2>' + esc(options.title || 'Are you sure?') + '</h2>' +
        '</div>' +
        '<div class="modal-body">' +
          '<p class="modal-text">' + esc(options.body || 'This cannot be undone.') + '</p>' +
          (options.detail ? '<p class="notice notice-warn">' + esc(options.detail) + '</p>' : '') +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" data-action="confirm-no">' + esc(options.cancelLabel || 'Keep it') + '</button>' +
          '<button type="button" class="btn ' + (options.danger ? 'btn-danger' : 'btn-primary') + '" data-action="confirm-yes">' + esc(options.confirmLabel || 'Confirm') + '</button>' +
        '</div>',
        options.title || 'Confirm'
      );
    });
  }

  function settleConfirm(answer) {
    var resolver = confirmResolver;
    confirmResolver = null;
    closeModal();
    if (resolver) resolver(answer);
  }

  /* ------------------------------------------------------------------ */
  /* Avatars                                                            */
  /* ------------------------------------------------------------------ */

  function avatarHtml(user, sizeClass) {
    var avatar = user && user.avatar;
    var cls = 'avatar' + (sizeClass ? ' ' + sizeClass : '');
    if (avatar && avatar.kind === 'image' && typeof avatar.value === 'string' && avatar.value.indexOf('data:image/') === 0) {
      return '<span class="' + cls + ' avatar-img" style="background-image:url(\'' + escAttr(avatar.value) + '\')" aria-hidden="true"></span>';
    }
    var glyph = avatar && avatar.value ? avatar.value : (user && user.username ? String(user.username).charAt(0).toUpperCase() : '💜');
    return '<span class="' + cls + '" aria-hidden="true">' + esc(glyph) + '</span>';
  }

  function displayName(user) {
    if (!user) return 'Guest';
    return user.displayName || user.username || 'Guest';
  }

  /* ------------------------------------------------------------------ */
  /* Router                                                             */
  /* ------------------------------------------------------------------ */

  function parseRoute() {
    var raw = String(location.hash || '').replace(/^#\/?/, '');
    var queryIndex = raw.indexOf('?');
    var pathPart = queryIndex === -1 ? raw : raw.slice(0, queryIndex);
    var queryPart = queryIndex === -1 ? '' : raw.slice(queryIndex + 1);
    var segments = pathPart.split('/').filter(function (segment) { return segment.length; });
    return {
      name: segments[0] || 'home',
      id: segments[1] ? decodeURIComponent(segments[1]) : null,
      params: new URLSearchParams(queryPart)
    };
  }

  function navigate(path) {
    var target = '#' + (path.charAt(0) === '/' ? path : '/' + path);
    if (location.hash === target) {
      render();
    } else {
      location.hash = target;
    }
  }

  function routeKey(route) {
    return route.name + ':' + (route.id || '') + ':' + (route.params.get('quest') || '').slice(0, 24);
  }

  async function render() {
    var token = ++renderToken;
    var route = parseRoute();
    state.route = route;
    var view = $('#view');
    if (!view) return;

    var html;
    try {
      html = await buildView(route);
    } catch (err) {
      html = errorView(err);
    }
    if (token !== renderToken) return;

    view.innerHTML = html;
    updateChrome(route);

    var key = routeKey(route);
    if (key !== lastRouteKey) {
      lastRouteKey = key;
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
    }
    afterRender(route);
  }

  async function buildView(route) {
    switch (route.name) {
      case 'home': return viewHome();
      case 'create': return viewCreate();
      case 'join': return viewJoin(route);
      case 'quests': return viewQuests();
      case 'results': return viewResults();
      case 'result': return viewResultDetail(route.id);
      case 'profile': return viewProfile();
      case 'settings': return viewSettings();
      default: return notFoundView();
    }
  }

  function updateChrome(route) {
    var active = route.name === 'result' ? 'results' : route.name;
    $$('#tabbar .tab').forEach(function (tab) {
      var match = tab.getAttribute('data-route') === active;
      tab.classList.toggle('active', match);
      if (match) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });

    var nameEl = $('#accountName');
    var btn = $('#accountBtn');
    if (nameEl) nameEl.textContent = state.user ? truncate(displayName(state.user), 14) : 'Guest';
    if (btn) btn.setAttribute('aria-label', state.user ? 'Your profile, ' + displayName(state.user) : 'Guest profile, sign in');
    var avatarEl = $('#accountAvatar');
    if (avatarEl) {
      var holder = document.createElement('span');
      holder.innerHTML = avatarHtml(state.user, 'avatar-sm');
      var replacement = holder.firstElementChild;
      if (replacement) {
        replacement.id = 'accountAvatar';
        avatarEl.replaceWith(replacement);
      }
    }
  }

  function afterRender(route) {
    if (route.name === 'result' && route.id) {
      animateScore($('#view'));
    }
    if (route.name === 'join' && joinDraft && joinDraft.payload && joinDraft.stage === 'answer') {
      var field = $('[data-autofocus="answer"]');
      if (field) {
        try { field.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }
    var themeBtns = $$('[data-theme-option]');
    themeBtns.forEach(function (button) {
      button.classList.toggle('active', button.getAttribute('data-theme-option') === (state.prefs.theme || 'dark'));
    });
  }

  function animateScore(root) {
    if (!root) return;
    var ring = root.querySelector('.score-ring');
    var valueEl = root.querySelector('.score-value');
    if (!ring || !valueEl) return;
    var target = Number(ring.getAttribute('data-score')) || 0;
    var start = null;
    var duration = 1400;
    function tick(time) {
      if (!start) start = time;
      var progress = Math.min(1, (time - start) / duration);
      var eased = 1 - Math.pow(1 - progress, 3);
      valueEl.textContent = Math.round(target * eased) + '%';
      ring.style.setProperty('--paint', (target * eased).toFixed(1));
      if (progress < 1) requestAnimationFrame(tick);
    }
    ring.style.setProperty('--paint', '0');
    requestAnimationFrame(tick);

    var layer = root.querySelector('.hearts-burst');
    if (layer && !layer.dataset.done) {
      layer.dataset.done = '1';
      var glyphs = ['❤️', '💖', '💕', '💗', '💘'];
      for (var i = 0; i < 14; i++) {
        var heart = document.createElement('span');
        heart.className = 'burst-heart';
        heart.textContent = glyphs[i % glyphs.length];
        heart.style.setProperty('--x', (6 + Math.random() * 88).toFixed(1) + '%');
        heart.style.setProperty('--delay', (Math.random() * 0.7).toFixed(2) + 's');
        heart.style.setProperty('--drift', (Math.random() * 70 - 35).toFixed(0) + 'px');
        heart.style.setProperty('--size', (12 + Math.random() * 18).toFixed(0) + 'px');
        layer.appendChild(heart);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Shared view fragments                                              */
  /* ------------------------------------------------------------------ */

  function errorView(err) {
    return '<section class="page">' +
      '<div class="empty card glass">' +
        '<div class="empty-emoji">💔</div>' +
        '<h2>Something went sideways</h2>' +
        '<p>' + esc(err && err.message ? err.message : 'Please try again.') + '</p>' +
        '<button class="btn btn-primary" data-action="reload">Try again</button>' +
      '</div>' +
    '</section>';
  }

  function notFoundView() {
    return '<section class="page">' +
      '<div class="empty card glass">' +
        '<div class="empty-emoji">🧭</div>' +
        '<h2>This page wandered off</h2>' +
        '<p>The link may be old, or the page never existed.</p>' +
        '<a class="btn btn-primary" href="#/home">Back home</a>' +
      '</div>' +
    '</section>';
  }

  function signInGate(what) {
    return '<section class="page narrow">' +
      '<div class="card glass gate-card">' +
        '<div class="gate-emoji">🔐</div>' +
        '<h1 class="page-title">' + esc(what || 'Your quests') + ' live on this device</h1>' +
        '<p class="page-sub">Create a free local account to keep your quests and results together. It only exists in this browser — no email, no server, no password ever leaves your phone.</p>' +
        '<div class="hero-actions">' +
          '<button class="btn btn-primary" data-action="open-signup">Create my account</button>' +
          '<button class="btn btn-ghost" data-action="open-login">I already have one</button>' +
        '</div>' +
        '<p class="hint">Heads up: a browser account does not sync across devices. Use Export in Settings to move your data.</p>' +
      '</div>' +
    '</section>';
  }

  function categoryChip(key) {
    var meta = catMeta(key);
    return '<span class="badge badge-cat badge-' + esc(key) + '">' + esc(meta.emoji + ' ' + meta.label) + '</span>';
  }

  function levelName(comparison) {
    if (comparison && comparison.level) return comparison.level;
    var score = comparison ? comparison.overall : 0;
    if (score >= 90) return { key: 'soul', title: 'Soul Connection', emoji: '❤️', message: 'You finish each other’s sentences.' };
    if (score >= 75) return { key: 'beautiful', title: 'Beautiful Connection', emoji: '💕', message: 'A warm, easy rhythm together.' };
    if (score >= 55) return { key: 'closer', title: 'Getting Closer', emoji: '🌹', message: 'Plenty of room to discover each other.' };
    if (score >= 35) return { key: 'different', title: 'Different But Interesting', emoji: '✨', message: 'Different answers, good conversations ahead.' };
    return { key: 'discovering', title: 'Still Discovering Each Other', emoji: '💫', message: 'There is a whole story still to learn.' };
  }

  function questionBank() {
    return Array.isArray(LQ.QUESTION_BANK) ? LQ.QUESTION_BANK : [];
  }

  function resolveQuestion(id) {
    if (LQ.getQuestionById) {
      try {
        var found = LQ.getQuestionById(id);
        if (found) return found;
      } catch (e) { /* fall through */ }
    }
    return questionBank().find(function (q) { return q.id === id; }) || null;
  }

  function randomQuestion() {
    var list = questionBank();
    if (!list.length) return null;
    return list[Math.floor(Math.random() * list.length)];
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  async function statsFor(user) {
    var results = [];
    var quests = [];
    try {
      var both = await Promise.all([
        LQ.quests.listQuests(user.id),
        LQ.quests.listResults(user.id)
      ]);
      quests = both[0] || [];
      results = both[1] || [];
    } catch (e) { /* stay empty */ }
    var scored = results.filter(function (item) { return item.comparison && typeof item.comparison.overall === 'number'; });
    var avg = scored.length
      ? Math.round(scored.reduce(function (sum, item) { return sum + item.comparison.overall; }, 0) / scored.length)
      : null;
    return { quests: quests.length, results: results.length, avg: avg };
  }

  /* ------------------------------------------------------------------ */
  /* Home                                                               */
  /* ------------------------------------------------------------------ */

  async function viewHome() {
    var user = state.user;
    var stats = user ? await statsFor(user) : null;
    var daily = dailyCard();
    var random = randomCard();

    var welcome = user
      ? '<div class="card glass welcome-card">' +
          '<div class="welcome-main">' + avatarHtml(user, 'avatar-md') +
            '<div><p class="eyebrow">Welcome back</p><h2>' + esc(displayName(user)) + '</h2>' +
            '<p class="hint">@' + esc(user.username) + ' · local account on this device</p></div>' +
          '</div>' +
          '<div class="mini-stats">' +
            '<div class="mini-stat"><strong>' + (stats ? stats.quests : 0) + '</strong><span>quests</span></div>' +
            '<div class="mini-stat"><strong>' + (stats ? stats.results : 0) + '</strong><span>results</span></div>' +
            '<div class="mini-stat"><strong>' + (stats && stats.avg != null ? stats.avg + '%' : '—') + '</strong><span>avg match</span></div>' +
          '</div>' +
        '</div>'
      : '';

    return '<section class="hero">' +
        '<div class="hero-orb" aria-hidden="true"></div>' +
        '<p class="eyebrow">A compatibility quest for two</p>' +
        '<h1 class="hero-title">How well do you <em>really</em> know each other?</h1>' +
        '<p class="hero-text">Create a quest, answer the questions, and send one link. Your person answers the same ones — then see where you match and where you are beautifully different.</p>' +
        '<div class="hero-actions">' +
          '<a class="btn btn-primary btn-lg" href="#/create">Create a quest ❤️</a>' +
          '<a class="btn btn-ghost btn-lg" href="#/join">I have an invite</a>' +
        '</div>' +
        '<p class="hero-note">No email, no servers, no tracking. Your answers stay in this browser.</p>' +
        '<div class="hero-hearts" aria-hidden="true"><span>💜</span><span>💗</span><span>✨</span><span>💞</span><span>🌹</span></div>' +
      '</section>' +
      welcome +
      '<section class="section">' +
        '<div class="section-head"><h2>Today, just for you</h2><p class="hint">Small questions make deep conversations.</p></div>' +
        '<div class="grid grid-2">' + daily + random + '</div>' +
      '</section>' +
      '<section class="section">' +
        '<div class="section-head"><h2>How Love Quest works</h2></div>' +
        '<div class="grid grid-3">' +
          '<div class="card glass step-card"><span class="step-num">1</span><h3>Create</h3><p>Pick a relationship vibe and answer 12–20 questions about how you love, think and dream.</p></div>' +
          '<div class="card glass step-card"><span class="step-num">2</span><h3>Share one link</h3><p>Send your invite. Your person answers the same set, privately, on their own device.</p></div>' +
          '<div class="card glass step-card"><span class="step-num">3</span><h3>Compare</h3><p>Get a compatibility score, every match and difference, and a card worth keeping.</p></div>' +
        '</div>' +
      '</section>' +
      templateSection() +
      '<section class="section">' +
        '<div class="notice notice-soft">' +
          '<strong>💜 Private by design.</strong> Accounts, quests and results live in this browser with IndexedDB. ' +
          'Links carry only the questions (and, if you choose, your answers) in the URL hash — never to a server. ' +
          'This also means Love Quest does not sync between devices; export your data in Settings to move it.' +
        '</div>' +
      '</section>';
  }

  function dailyCard() {
    var picked = state.prefs.dailyPick ? resolveQuestion(state.prefs.dailyPick) : null;
    var question = picked;
    if (!question && LQ.DAILY_QUESTION_FOR) {
      try { question = LQ.DAILY_QUESTION_FOR(new Date()); } catch (e) { question = null; }
    }
    if (!question) question = randomQuestion();
    if (!question) {
      return '<div class="card glass daily-card"><h3>Daily love question</h3><p class="hint">Questions could not load.</p></div>';
    }
    var saved = state.prefs.daily && state.prefs.daily.qid === question.id ? state.prefs.daily : null;
    var isToday = saved && saved.date === todayKey();
    return '<div class="card glass daily-card">' +
        '<div class="card-topline"><span class="badge">' + esc(catMeta(question.category).emoji + ' Daily question') + '</span>' +
        '<button class="btn btn-ghost btn-sm" data-action="daily-shuffle">Shuffle</button></div>' +
        '<h3 class="daily-q">' + esc(question.text) + '</h3>' +
        '<form data-form="daily-save">' +
          '<input type="hidden" name="qid" value="' + attr(question.id) + '">' +
          '<textarea class="input" name="answer" rows="2" maxlength="400" placeholder="Your answer, just for you…">' + esc(isToday ? saved.answer : '') + '</textarea>' +
          '<button class="btn btn-soft btn-block" type="submit">' + (isToday ? 'Update my answer' : 'Save privately') + '</button>' +
        '</form>' +
        (isToday ? '<p class="hint ok-text">Saved on this device for ' + esc(todayKey()) + '.</p>' : '<p class="hint">Nothing is posted or sent anywhere.</p>') +
      '</div>';
  }

  function randomCard() {
    var question = state.prefs.randomPick ? resolveQuestion(state.prefs.randomPick) : null;
    if (!question) question = randomQuestion();
    if (!question) {
      return '<div class="card glass daily-card"><h3>Random question</h3><p class="hint">Questions could not load.</p></div>';
    }
    return '<div class="card glass daily-card random-card">' +
        '<div class="card-topline"><span class="badge">' + esc(catMeta(question.category).emoji + ' ' + catMeta(question.category).label) + '</span>' +
        '<button class="btn btn-ghost btn-sm" data-action="random-question">New one</button></div>' +
        '<h3 class="daily-q">' + esc(question.text) + '</h3>' +
        '<p class="hint">Ask it out loud on your next call, walk or late-night talk.</p>' +
        '<a class="btn btn-soft btn-block" href="#/create">Turn it into a quest</a>' +
      '</div>';
  }

  function templateSection() {
    var templates = Array.isArray(LQ.QUEST_TEMPLATES) ? LQ.QUEST_TEMPLATES : [];
    if (!templates.length) return '';
    var cards = templates.map(function (template) {
      var meta = catMeta(template.category);
      return '<button type="button" class="template-card glass" data-action="start-template" data-key="' + attr(template.key) + '">' +
          '<span class="template-emoji">' + esc(meta.emoji) + '</span>' +
          '<span class="template-title">' + esc(template.title) + '</span>' +
          '<span class="template-blurb">' + esc(truncate(template.blurb || '', 90)) + '</span>' +
          '<span class="template-meta">' + esc((template.questionIds || []).length) + ' questions</span>' +
        '</button>';
    }).join('');
    return '<section class="section">' +
        '<div class="section-head"><h2>Start from a vibe</h2><p class="hint">Templates you can edit question by question.</p></div>' +
        '<div class="template-row">' + cards + '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ */
  /* Create flow                                                        */
  /* ------------------------------------------------------------------ */

  async function viewCreate() {
    if (!state.user) return signInGate('Quests');
    if (!createDraft) initDraft();

    if (createDraft.step === 4) {
      if (!createDraft.link && !createDraft.linkError && !createDraft.linkBusy) ensureLink();
    }

    var steps = ['Setup', 'Questions', 'Answers', 'Share'];
    var progress = (createDraft.step / steps.length) * 100;
    return '<section class="page create-page">' +
        '<div class="wizard-head">' +
          '<div><p class="eyebrow">Create a quest</p><h1 class="page-title">' + esc(steps[createDraft.step - 1]) + '</h1></div>' +
          '<span class="wizard-step">Step ' + createDraft.step + ' of 3</span>' +
        '</div>' +
        '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(progress) + '"><span style="width:' + progress + '%"></span></div>' +
        (createDraft.step === 1 ? createStepSetup() :
         createDraft.step === 2 ? createStepQuestions() :
         createDraft.step === 3 ? createStepAnswers() : createStepShare()) +
      '</section>';
  }

  function initDraft() {
    createDraft = {
      step: 1, title: '', relationship: 'crush', category: 'romantic', intro: '', mode: 'instant',
      anonymous: false, expiryDays: 0, questions: [], answers: {}, index: 0,
      quest: null, link: '', linkMode: '', linkBusy: false, linkError: '', loading: false
    };
    if (prefill && prefill.templateKey) {
      applyTemplate(prefill.templateKey);
    } else if (prefill && prefill.category) {
      createDraft.category = prefill.category;
      applyCategoryDefaults();
    } else {
      applyCategoryDefaults();
    }
    prefill = null;
  }

  function applyTemplate(key) {
    var templates = Array.isArray(LQ.QUEST_TEMPLATES) ? LQ.QUEST_TEMPLATES : [];
    var template = templates.find(function (item) { return item.key === key; });
    if (!template) { applyCategoryDefaults(); return; }
    createDraft.category = template.category;
    createDraft.title = template.title;
    var questions = (template.questionIds || []).map(resolveQuestion).filter(Boolean);
    createDraft.questions = questions.length ? questions : defaultQuestionsFor(template.category);
  }

  function defaultQuestionsFor(category) {
    var templates = Array.isArray(LQ.QUEST_TEMPLATES) ? LQ.QUEST_TEMPLATES : [];
    var template = templates.find(function (item) { return item.category === category; });
    if (template && template.questionIds) {
      var resolved = template.questionIds.map(resolveQuestion).filter(Boolean);
      if (resolved.length) return resolved;
    }
    if (LQ.randomQuestions) {
      try {
        var picked = LQ.randomQuestions(14, { categories: category === 'custom' ? null : [category] });
        if (Array.isArray(picked) && picked.length) return picked;
      } catch (e) { /* fall through */ }
    }
    return questionBank().filter(function (q) {
      return category === 'custom' || q.category === category;
    }).slice(0, 14);
  }

  function applyCategoryDefaults() {
    createDraft.questions = defaultQuestionsFor(createDraft.category);
    createDraft.answers = {};
    createDraft.index = 0;
  }

  function createStepSetup() {
    var relationships = RELATIONSHIPS.map(function (item) {
      return '<button type="button" class="chip chip-rel' + (createDraft.relationship === item.key ? ' active' : '') + '" data-action="create-relationship" data-rel="' + attr(item.key) + '" title="' + attr(item.blurb) + '">' +
          esc(item.emoji + ' ' + item.label) + '</button>';
    }).join('');

    var categories = CAT_ORDER.concat(['custom']).map(function (key) {
      var meta = catMeta(key);
      return '<button type="button" class="chip chip-cat' + (createDraft.category === key ? ' active' : '') + '" data-action="create-category" data-cat="' + attr(key) + '">' +
          esc(meta.emoji + ' ' + meta.label) + '</button>';
    }).join('');

    var templates = Array.isArray(LQ.QUEST_TEMPLATES) ? LQ.QUEST_TEMPLATES : [];
    var templateOptions = templates.map(function (template) {
      return '<option value="' + attr(template.key) + '">' + esc(template.title) + '</option>';
    }).join('');

    return '<div class="card glass form-card">' +
        '<label class="field"><span class="label">What is this quest called?</span>' +
          '<input class="input" id="questTitle" maxlength="100" placeholder="Our little love quest" value="' + attr(createDraft.title) + '">' +
        '</label>' +
        (templateOptions ? '<label class="field"><span class="label">Start from a template <span class="muted">(optional)</span></span>' +
          '<select class="input" id="questTemplate" data-action="create-template"><option value="">Choose one…</option>' + templateOptions + '</select></label>' : '') +
        '<div class="field"><span class="label">What kind of connection is this?</span><div class="chip-row">' + relationships + '</div></div>' +
        '<div class="field"><span class="label">Question mix</span><div class="chip-row">' + categories + '</div>' +
          '<p class="hint">The mix decides which themes your questions come from. You can fine-tune them next.</p></div>' +
        '<label class="field"><span class="label">A short intro for your partner <span class="muted">(optional)</span></span>' +
          '<textarea class="input" id="questIntro" rows="2" maxlength="300" placeholder="I made this because I want to know you better…">' + esc(createDraft.intro) + '</textarea>' +
        '</label>' +
        '<div class="grid grid-2">' +
          '<label class="field"><span class="label">Quest expires</span>' +
            '<select class="input" id="questExpiry">' +
              expiryOption(0, 'Never') + expiryOption(3, 'In 3 days') + expiryOption(7, 'In 7 days') + expiryOption(30, 'In 30 days') +
            '</select>' +
          '</label>' +
          '<label class="check-row"><input type="checkbox" id="questAnon"' + (createDraft.anonymous ? ' checked' : '') + '> <span>Hide my name (secret admirer)</span></label>' +
        '</div>' +
        '<div class="field"><span class="label">When your partner finishes</span>' +
          '<div class="seg">' +
            '<button type="button" class="seg-btn' + (createDraft.mode === 'instant' ? ' active' : '') + '" data-action="create-mode" data-mode="instant">See results instantly</button>' +
            '<button type="button" class="seg-btn' + (createDraft.mode === 'private' ? ' active' : '') + '" data-action="create-mode" data-mode="private">Keep my answers private</button>' +
          '</div>' +
          '<p class="hint">' + (createDraft.mode === 'instant'
            ? 'Your answers travel inside the link (readable by anyone who has it) so your partner sees the result immediately.'
            : 'Only the questions travel in the link. Your partner sends their answers back, and you see the result on this device.') + '</p>' +
        '</div>' +
        '<div class="form-actions"><button class="btn btn-primary btn-block" data-action="create-next">Next: choose questions</button></div>' +
      '</div>';
  }

  function expiryOption(days, label) {
    return '<option value="' + days + '"' + (Number(createDraft.expiryDays) === days ? ' selected' : '') + '>' + esc(label) + '</option>';
  }

  function createStepQuestions() {
    var rows = createDraft.questions.map(function (question, index) {
      return '<li class="pick-row">' +
          '<span class="pick-index">' + (index + 1) + '</span>' +
          '<span class="pick-text">' + esc(question.text) + '<span class="pick-cat">' + esc(catMeta(question.category).emoji + ' ' + catMeta(question.category).label) + '</span></span>' +
          '<button type="button" class="icon-btn pick-remove" data-action="question-remove" data-id="' + attr(question.id) + '" aria-label="Remove question">✕</button>' +
        '</li>';
    }).join('');

    return '<div class="card glass form-card">' +
        '<div class="card-topline"><span class="hint">' + createDraft.questions.length + ' questions chosen</span>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="questions-clear">Clear all</button></div>' +
        (rows ? '<ul class="pick-list">' + rows + '</ul>' : '<p class="empty-inline">No questions yet — add a few below.</p>') +
        '<div class="row-actions">' +
          '<button type="button" class="btn btn-soft" data-action="library-open">＋ Add from library</button>' +
          '<button type="button" class="btn btn-ghost" data-action="custom-open">✍️ Write my own</button>' +
        '</div>' +
        '<p class="hint">Aim for 12–20 questions. Shorter quests are easier to finish; longer ones go deeper.</p>' +
        '<div class="form-actions">' +
          '<button class="btn btn-ghost" data-action="create-back">Back</button>' +
          '<button class="btn btn-primary" data-action="create-next">Next: answer them</button>' +
        '</div>' +
      '</div>';
  }

  function createStepAnswers() {
    var total = createDraft.questions.length;
    if (!total) return createStepQuestions();
    if (createDraft.index >= total) createDraft.index = total - 1;
    var question = createDraft.questions[createDraft.index];
    return '<div class="answering">' +
        '<div class="answer-progress"><span>' + (createDraft.index + 1) + ' of ' + total + ' · ' + answeredCount(createDraft.answers) + ' answered</span>' +
          '<div class="progress"><span style="width:' + Math.round((((createDraft.index + 1) / total) * 100)) + '%"></span></div></div>' +
        answerCard('create', question, createDraft.answers[question.id], createDraft.index, total) +
        '<p class="hint center">Only you see these answers. Nothing is uploaded.</p>' +
      '</div>';
  }

  function answerCard(flow, question, value, index, total) {
    var options = optionsFor(question);
    var isText = question.type === 'text' || !options.length;
    var body;

    if (isText) {
      body = '<textarea class="input answer-text" data-flow="' + flow + '" data-qid="' + attr(question.id) + '" rows="4" maxlength="500" placeholder="Write what you feel…">' + esc(value || '') + '</textarea>' +
        '<button type="button" class="btn btn-primary btn-block" data-action="answer-text-next" data-flow="' + flow + '">Save &amp; continue</button>';
    } else {
      body = '<div class="options">' + options.map(function (option) {
        var selected = value !== undefined && value !== null && String(value) === String(option.v);
        return '<button type="button" class="option' + (selected ? ' selected' : '') + '" data-action="answer-pick" data-flow="' + flow + '" data-qid="' + attr(question.id) + '" data-value="' + attr(option.v) + '">' +
            '<span class="option-dot" aria-hidden="true"></span><span>' + esc(option.label) + '</span>' +
          '</button>';
      }).join('') + '</div>';
    }

    return '<div class="qcard glass">' +
        '<div class="qcard-top">' + categoryChip(question.category) + '<span class="qstep">' + (index + 1) + ' / ' + total + '</span></div>' +
        '<h2 class="qtext">' + esc(question.text) + '</h2>' +
        (question.hint ? '<p class="qmeta">' + esc(question.hint) + '</p>' : '') +
        body +
        '<div class="qcard-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="answer-back" data-flow="' + flow + '"' + (index === 0 ? ' disabled' : '') + '>← Back</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="answer-skip" data-flow="' + flow + '">Skip →</button>' +
        '</div>' +
      '</div>';
  }

  function createStepShare() {
    if (createDraft.linkError) {
      return '<div class="card glass form-card">' +
          '<h2>Could not build the link</h2><p class="error-text">' + esc(createDraft.linkError) + '</p>' +
          '<button class="btn btn-primary" data-action="retry-link">Try again</button>' +
        '</div>';
    }
    if (!createDraft.link) {
      return '<div class="card glass form-card center-card"><div class="spinner" aria-hidden="true"></div><h2>Packing your quest…</h2><p class="hint">Compressing the invitation into a link.</p></div>';
    }

    var quest = createDraft.quest || {};
    var publicMode = createDraft.mode === 'instant';
    return '<div class="share-wrap">' +
        '<div class="card glass share-card">' +
          '<div class="share-burst" aria-hidden="true">❤️</div>' +
          '<h2>Your quest is ready</h2>' +
          '<p class="page-sub">' + esc(truncate(quest.title || 'A Love Quest', 80)) + ' · ' + createDraft.questions.length + ' questions</p>' +
          '<label class="field"><span class="label">Invitation link</span>' +
            '<div class="link-box"><input class="input" id="inviteLink" readonly value="' + attr(createDraft.link) + '"><button type="button" class="btn btn-primary btn-sm" data-action="copy-link">Copy</button></div>' +
          '</label>' +
          '<div class="row-actions">' +
            '<button type="button" class="btn btn-soft" data-action="share-invite">Share…</button>' +
            '<a class="btn btn-ghost" href="' + attr(createDraft.link) + '" target="_blank" rel="noopener">Preview as partner</a>' +
          '</div>' +
          '<div class="field"><span class="label">Who can see your answers?</span>' +
            '<div class="seg">' +
              '<button type="button" class="seg-btn' + (publicMode ? ' active' : '') + '" data-action="create-mode" data-mode="instant">In the link</button>' +
              '<button type="button" class="seg-btn' + (!publicMode ? ' active' : '') + '" data-action="create-mode" data-mode="private">Private</button>' +
            '</div>' +
            '<p class="hint">' + (publicMode
              ? 'Anyone with this link can decode your answers. That is what makes the instant result possible.'
              : 'Your answers stay on this device. Your partner sends theirs back as a reply link, then you see the result here.') + '</p>' +
          '</div>' +
          '<div class="notice notice-soft">The link contains only your quest — no account details, no email, nothing about your device. It travels in the URL hash, which browsers never send to a web server.</div>' +
        '</div>' +
        '<div class="card glass next-steps">' +
          '<h3>What happens next</h3>' +
          '<ol class="steps-list">' +
            '<li>Send the link the way you normally talk — WhatsApp, SMS, anywhere.</li>' +
            '<li>They open it, type their name and answer the same questions.</li>' +
            '<li>' + (publicMode
              ? 'They see your compatibility right away, and can send the result back to you.'
              : 'They send you a reply link. Open it here and the comparison appears in Results.') + '</li>' +
          '</ol>' +
          '<div class="row-actions">' +
            '<a class="btn btn-primary" href="#/quests">My quests</a>' +
            '<button type="button" class="btn btn-ghost" data-action="create-another">Create another</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  async function ensureLink() {
    if (!createDraft || !createDraft.quest) return;
    if (createDraft.link && createDraft.linkMode === createDraft.mode) return;
    if (createDraft.linkBusy) return;
    createDraft.linkBusy = true;
    createDraft.linkError = '';
    try {
      createDraft.link = await LQ.quests.buildLink(createDraft.quest, createDraft.mode);
      createDraft.linkMode = createDraft.mode;
    } catch (err) {
      createDraft.linkError = err && err.message ? err.message : 'Could not build the link.';
    }
    createDraft.linkBusy = false;
    render();
  }

  async function finishCreate() {
    if (!createDraft || createDraft.loading) return;
    if (answeredCount(createDraft.answers) < 1) {
      toast('Answer at least one question first.', 'error');
      return;
    }
    createDraft.loading = true;
    render();
    try {
      var quest = await LQ.quests.createQuest({
        user: state.user,
        title: (createDraft.title || '').trim() || 'Our ' + catMeta(createDraft.category).label + ' Quest',
        relationship: createDraft.relationship,
        category: createDraft.category,
        intro: createDraft.intro,
        questions: createDraft.questions,
        answers: createDraft.answers,
        anonymous: createDraft.anonymous,
        expiryDays: createDraft.expiryDays,
        shareAnswers: createDraft.mode === 'instant'
      });
      createDraft.quest = quest;
      createDraft.step = 4;
      createDraft.link = '';
      createDraft.linkMode = '';
      createDraft.loading = false;
      toast('Quest saved on this device ❤️', 'ok');
      render();
    } catch (err) {
      createDraft.loading = false;
      createDraft.step = 3;
      toast(err && err.message ? err.message : 'Could not save the quest.', 'error');
      render();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Library + custom question modals                                   */
  /* ------------------------------------------------------------------ */

  function openLibrary() {
    var selected = {};
    createDraft.questions.forEach(function (question) { selected[question.id] = true; });
    var rows = questionBank().map(function (question) {
      return '<label class="lib-row" data-cat="' + attr(question.category) + '" data-text="' + attr(String(question.text || '').toLowerCase()) + '">' +
          '<input type="checkbox" name="qid" value="' + attr(question.id) + '"' + (selected[question.id] ? ' checked' : '') + '>' +
          '<span class="lib-text">' + esc(question.text) + '</span>' +
          '<span class="lib-cat">' + esc(catMeta(question.category).emoji) + '</span>' +
        '</label>';
    }).join('');

    var cats = ['all'].concat(CAT_ORDER).map(function (key) {
      var label = key === 'all' ? 'All' : catMeta(key).emoji + ' ' + catMeta(key).label;
      return '<button type="button" class="chip' + (key === 'all' ? ' active' : '') + '" data-action="library-filter" data-cat="' + attr(key) + '">' + esc(label) + '</button>';
    }).join('');

    openModal('<div class="modal-head"><h2>Question library</h2><button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">✕</button></div>' +
      '<div class="modal-body">' +
        '<input class="input" id="libSearch" data-action="library-search" placeholder="Search 100+ questions…" autocomplete="off">' +
        '<div class="chip-row" id="libFilters">' + cats + '</div>' +
        '<form data-form="library-add">' +
          '<div class="lib-list" id="libList">' + rows + '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-ghost" data-action="modal-close">Cancel</button>' +
            '<button type="submit" class="btn btn-primary">Add selected</button>' +
          '</div>' +
        '</form>' +
      '</div>', 'Question library');
  }

  function filterLibrary() {
    var input = $('#libSearch');
    var term = input ? String(input.value || '').trim().toLowerCase() : '';
    var activeChip = $('#libFilters .chip.active');
    var category = activeChip ? activeChip.getAttribute('data-cat') : 'all';
    $$('#libList .lib-row').forEach(function (row) {
      var matchesCat = category === 'all' || row.getAttribute('data-cat') === category;
      var matchesText = !term || String(row.getAttribute('data-text') || '').indexOf(term) !== -1;
      row.hidden = !(matchesCat && matchesText);
    });
  }

  function openCustomQuestion() {
    openModal('<div class="modal-head"><h2>Write a custom question</h2><button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">✕</button></div>' +
      '<form data-form="custom-add" class="modal-body">' +
        '<label class="field"><span class="label">Your question</span>' +
          '<textarea class="input" name="text" rows="2" maxlength="200" required placeholder="What is a tiny thing I do that makes you smile?"></textarea>' +
        '</label>' +
        '<label class="field"><span class="label">Answer type</span>' +
          '<select class="input" name="type" id="customType">' +
            '<option value="text">Short written answer</option>' +
            '<option value="mc">Multiple choice</option>' +
            '<option value="emoji">Emoji scale</option>' +
            '<option value="yesno">Yes / No</option>' +
            '<option value="tf">True / False</option>' +
          '</select>' +
        '</label>' +
        '<label class="field" id="customOptionsField" hidden><span class="label">Choices <span class="muted">(one per line, 2–6)</span></span>' +
          '<textarea class="input" name="labels" rows="4" placeholder="Morning person\nNight owl"></textarea>' +
        '</label>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" data-action="modal-close">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Add question</button>' +
        '</div>' +
      '</form>', 'Custom question');

    var typeField = $('#customType');
    if (typeField) {
      typeField.addEventListener('change', function () {
        var field = $('#customOptionsField');
        if (field) field.hidden = ['mc', 'emoji'].indexOf(typeField.value) === -1;
      });
    }
  }

  function buildCustomQuestion(text, type, labels) {
    var question = {
      id: 'custom_' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
      category: createDraft && createDraft.category ? createDraft.category : 'custom',
      type: type,
      text: text,
      hint: '',
      options: [],
      subjective: type === 'text',
      weight: 1,
      custom: true
    };
    if (type === 'mc' || type === 'emoji') {
      question.options = labels.slice(0, 6).map(function (label, index) {
        return { v: 'o' + index, label: label, sim: [] };
      });
    } else if (type === 'yesno') {
      question.options = [{ v: 'yes', label: 'Yes' }, { v: 'no', label: 'No' }];
    } else if (type === 'tf') {
      question.options = [{ v: 'true', label: 'True' }, { v: 'false', label: 'False' }];
    }
    return question;
  }

  /* ------------------------------------------------------------------ */
  /* Join flow                                                          */
  /* ------------------------------------------------------------------ */

  async function decodeJoin(draft) {
    draft.decoding = true;
    try {
      draft.payload = await LQ.quests.parseInvite(draft.code);
      draft.error = '';
    } catch (err) {
      draft.error = err && err.message ? err.message : 'That invitation could not be read.';
      draft.payload = null;
    }
    draft.decoding = false;
  }

  async function viewJoin(route) {
    var code = route.params.get('quest') || '';
    if (!joinDraft || joinDraft.code !== code) {
      joinDraft = {
        code: code, payload: null, error: '', stage: code ? 'intro' : 'code',
        index: 0, answers: {}, name: '', replyLink: '', submitting: false, decoding: false, autoDone: false
      };
      if (code) await decodeJoin(joinDraft);
    } else if (joinDraft.code && !joinDraft.payload && !joinDraft.error && !joinDraft.decoding) {
      await decodeJoin(joinDraft);
    }

    if (!joinDraft.payload) {
      return joinCodeLanding(joinDraft);
    }

    var payload = joinDraft.payload;
    var invite = payload.quest;

    if (LQ.quests.isExpired(invite)) {
      return '<section class="page narrow"><div class="card glass center-card">' +
          '<div class="empty-emoji">⌛</div><h1 class="page-title">This quest has expired</h1>' +
          '<p class="page-sub">' + esc(invite.title) + ' closed on ' + esc(fmtDate(invite.expiresAt)) + '. Ask your person for a fresh link — or make one of your own.</p>' +
          '<a class="btn btn-primary" href="#/create">Create my own quest</a>' +
        '</div></section>';
    }

    if (payload.t === 'result' && payload.partner && answeredCount(payload.partner.answers) > 0 && !joinDraft.autoDone) {
      joinDraft.autoDone = true;
      try {
        var imported = await LQ.quests.submitPartner({
          payload: payload,
          name: payload.partner.name,
          answers: payload.partner.answers,
          user: state.user
        });
        if (imported.result) {
          location.replace(location.pathname + location.search + '#/result/' + imported.result.id);
          return '<section class="page narrow"><div class="card glass center-card"><div class="spinner"></div><h2>Opening the result…</h2></div></section>';
        }
      } catch (err) {
        joinDraft.error = err.message;
      }
    }

    if (payload.partner && answeredCount(payload.partner.answers) > 0) {
      return joinReplyView(payload);
    }

    if (joinDraft.stage === 'sent') return joinSentView(joinDraft);
    if (joinDraft.stage === 'answer') return joinAnswerView(joinDraft);
    return joinIntroView(joinDraft);
  }

  function joinCodeLanding(draft) {
    return '<section class="page narrow">' +
        '<div class="card glass join-card">' +
          '<div class="join-emoji">💌</div>' +
          '<h1 class="page-title">You have an invitation?</h1>' +
          '<p class="page-sub">Paste the link or code you were sent. It opens right here — no account needed to answer.</p>' +
          (draft.error ? '<p class="error-text">' + esc(draft.error) + '</p>' : '') +
          '<form data-form="join-code" class="form-stack">' +
            '<label class="field"><span class="label">Invitation link or code</span>' +
              '<input class="input" name="code" autocomplete="off" spellcheck="false" placeholder="Paste the whole link or just the code" value="' + attr(draft.code) + '">' +
            '</label>' +
            '<button class="btn btn-primary btn-block" type="submit">Open invitation</button>' +
          '</form>' +
          '<div class="divider"><span>or</span></div>' +
          '<p class="hint">Want to be the one asking? Create a quest and send your own link.</p>' +
          '<a class="btn btn-ghost btn-block" href="#/create">Create a quest ❤️</a>' +
        '</div>' +
        '<div class="notice notice-soft">Invitations carry the questions inside the link itself. Love Quest has no server, so nothing is stored online.</div>' +
      '</section>';
  }

  function joinIntroView(draft) {
    var payload = draft.payload;
    var invite = payload.quest;
    var from = invite.anonymous ? 'A secret admirer' : (invite.by || 'Someone special');
    var meta = catMeta(invite.category);
    return '<section class="page narrow">' +
        '<div class="card glass invite-card">' +
          '<div class="invite-flap" aria-hidden="true">💌</div>' +
          '<p class="eyebrow">You are invited</p>' +
          '<h1 class="invite-title">' + esc(invite.title) + '</h1>' +
          '<p class="invite-from">from <strong>' + esc(from) + '</strong></p>' +
          '<div class="invite-meta">' + relationshipChip(invite.relationship) +
            '<span class="badge">' + esc(invite.questions.length + ' questions') + '</span>' +
            '<span class="badge">' + esc(meta.emoji + ' ' + meta.label) + '</span>' +
          '</div>' +
          (invite.intro ? '<p class="invite-intro">“' + esc(invite.intro) + '”</p>' : '') +
          '<form data-form="join-start" class="form-stack">' +
            '<label class="field"><span class="label">Your name <span class="muted">(shown with your answers)</span></span>' +
              '<input class="input" name="name" maxlength="50" required autocomplete="nickname" placeholder="What should they call you?" value="' + attr(state.user ? displayName(state.user) : '') + '">' +
            '</label>' +
            '<button class="btn btn-primary btn-lg btn-block" type="submit">Start the quest ❤️</button>' +
          '</form>' +
          '<p class="hint">Takes about 5 minutes. Your answers stay on this device; only the result travels back.</p>' +
          (invite.expiresAt ? '<p class="hint">Open until ' + esc(fmtDate(invite.expiresAt)) + '.</p>' : '') +
        '</div>' +
      '</section>';
  }

  function joinAnswerView(draft) {
    var questions = draft.payload.quest.questions;
    var total = questions.length;
    if (draft.index >= total) draft.index = total - 1;
    var question = questions[draft.index];
    return '<section class="page narrow answering">' +
        '<div class="wizard-head"><div><p class="eyebrow">' + esc(draft.payload.quest.title) + '</p><h1 class="page-title">Your answers</h1></div>' +
          '<span class="wizard-step">' + (draft.index + 1) + ' of ' + total + '</span></div>' +
        '<div class="progress"><span style="width:' + Math.round((((draft.index + 1) / total) * 100)) + '%"></span></div>' +
        answerCard('join', question, draft.answers[question.id], draft.index, total) +
        '<p class="hint center">No peeking possible: your partner never sees these one by one, only the comparison.</p>' +
      '</section>';
  }

  function joinSentView(draft) {
    return '<section class="page narrow">' +
        '<div class="card glass center-card">' +
          '<div class="empty-emoji">📨</div>' +
          '<h1 class="page-title">Your answers are ready</h1>' +
          '<p class="page-sub">' + esc(draft.payload.quest.by || 'Your partner') + ' kept their answers private, so send this reply link back. Opening it shows both of you the comparison.</p>' +
          '<label class="field"><span class="label">Reply link</span>' +
            '<div class="link-box"><input class="input" id="replyLink" readonly value="' + attr(draft.replyLink) + '"><button class="btn btn-primary btn-sm" data-action="copy-reply">Copy</button></div>' +
          '</label>' +
          '<button class="btn btn-soft btn-block" data-action="share-reply">Send it back</button>' +
          '<p class="hint">Keep this link if you want to see the result later — it contains your answers.</p>' +
        '</div>' +
      '</section>';
  }

  function joinReplyView(payload) {
    var partner = payload.partner;
    var invite = payload.quest;
    return '<section class="page narrow">' +
        '<div class="card glass center-card">' +
          '<div class="empty-emoji">💞</div>' +
          '<p class="eyebrow">Answers arrived</p>' +
          '<h1 class="page-title">' + esc(partner.name) + ' answered your quest</h1>' +
          '<p class="page-sub">' + esc(invite.title) + ' · ' + invite.questions.length + ' questions. See how your answers line up.</p>' +
          (joinDraft && joinDraft.error ? '<p class="error-text">' + esc(joinDraft.error) + '</p>' : '') +
          '<button class="btn btn-primary btn-lg btn-block" data-action="join-import">Reveal our result ❤️</button>' +
          '<p class="hint">' + (state.user ? 'The result will be saved in your account on this device.' : 'Sign in first if you want the result saved to your account.') + '</p>' +
        '</div>' +
      '</section>';
  }

  async function submitJoin() {
    if (!joinDraft || !joinDraft.payload || joinDraft.submitting) return;
    if (answeredCount(joinDraft.answers) < 1) {
      toast('Answer at least one question first.', 'error');
      return;
    }
    joinDraft.submitting = true;
    render();
    try {
      var out = await LQ.quests.submitPartner({
        payload: joinDraft.payload,
        name: (joinDraft.name || '').trim() || 'Partner',
        answers: joinDraft.answers,
        user: state.user
      });
      if (out.mode === 'instant' && out.result) {
        joinDraft.submitting = false;
        toast(out.duplicate ? 'You already answered this quest ❤️' : 'Here is your result ❤️', 'ok');
        navigate('/result/' + out.result.id);
        return;
      }
      joinDraft.replyLink = out.replyLink || '';
      joinDraft.stage = 'sent';
      joinDraft.submitting = false;
      render();
    } catch (err) {
      joinDraft.submitting = false;
      toast(err && err.message ? err.message : 'Could not submit your answers.', 'error');
      render();
    }
  }

  async function importReplyFromJoin() {
    if (!joinDraft || !joinDraft.payload) return;
    try {
      var result = await LQ.quests.importReply(joinDraft.payload, state.user);
      toast('Result saved ❤️', 'ok');
      navigate('/result/' + result.id);
    } catch (err) {
      joinDraft.error = err && err.message ? err.message : 'Could not read that reply.';
      toast(joinDraft.error, 'error');
      render();
    }
  }

  async function openCode(code) {
    var clean = String(code || '').trim();
    if (!clean) { toast('Paste an invitation link first.', 'error'); return; }
    var marker = clean.indexOf('quest=');
    if (marker !== -1) clean = clean.slice(marker + 6).split('&')[0].split('#')[0];
    if (!joinDraft) joinDraft = { code: '', payload: null, error: '', stage: 'code', index: 0, answers: {}, name: '', replyLink: '', submitting: false, decoding: false, autoDone: false };
    joinDraft.code = clean;
    joinDraft.payload = null;
    joinDraft.error = '';
    joinDraft.stage = 'intro';
    joinDraft.autoDone = false;
    await decodeJoin(joinDraft);
    if (location.hash.indexOf('quest=') === -1) navigate('/join?quest=' + clean);
    else render();
  }

  /* ------------------------------------------------------------------ */
  /* My quests                                                          */
  /* ------------------------------------------------------------------ */

  async function viewQuests() {
    if (!state.user) return signInGate('Your quests');

    var quests = [];
    var results = [];
    try {
      quests = await LQ.quests.listQuests(state.user.id);
      results = await LQ.quests.listResults(state.user.id);
    } catch (e) { /* show empty state */ }

    var head = '<div class="page-head">' +
        '<div><p class="eyebrow">Your invitations</p><h1 class="page-title">My quests</h1></div>' +
        '<a class="btn btn-primary" href="#/create">New quest</a>' +
      '</div>';

    if (!quests.length) {
      return '<section class="page">' + head +
          '<div class="empty card glass">' +
            '<div class="empty-emoji">💌</div>' +
            '<h2>No quests yet</h2>' +
            '<p>Make one, answer it, and send the link to the person you cannot stop thinking about.</p>' +
            '<a class="btn btn-primary" href="#/create">Create my first quest</a>' +
          '</div>' +
        '</section>';
    }

    var cards = quests.map(function (quest) {
      var related = results.filter(function (result) { return result.questId === quest.id; });
      var expired = LQ.quests.isExpired(quest);
      var status = expired ? '<span class="badge badge-expired">Expired</span>' :
        '<span class="badge badge-open">Open</span>';
      return '<article class="card glass quest-card">' +
          '<div class="quest-top">' + relationshipChip(quest.relationship) + status + '</div>' +
          '<h2 class="quest-title">' + esc(quest.title) + '</h2>' +
          '<p class="hint">' + esc(quest.questions.length + ' questions · ' + answeredCount(quest.answers) + ' answered by you · created ' + fmtDate(quest.createdAt)) + '</p>' +
          '<div class="quest-stats">' +
            '<span class="quest-stat"><strong>' + related.length + '</strong> results</span>' +
            '<span class="quest-stat"><strong>' + (quest.shareAnswers ? 'Link' : 'Private') + '</strong> answers</span>' +
          '</div>' +
          '<div class="quest-actions">' +
            '<button class="btn btn-soft btn-sm" data-action="quest-link" data-id="' + attr(quest.id) + '">Copy link</button>' +
            '<button class="btn btn-ghost btn-sm" data-action="quest-share" data-id="' + attr(quest.id) + '">Share…</button>' +
            (related.length ? '<a class="btn btn-ghost btn-sm" href="#/results">Results</a>' : '') +
            '<button class="btn btn-ghost btn-sm danger-text" data-action="quest-delete" data-id="' + attr(quest.id) + '">Delete</button>' +
          '</div>' +
        '</article>';
    }).join('');

    return '<section class="page">' + head +
        '<div class="quest-grid">' + cards + '</div>' +
      '</section>';
  }

  async function copyQuestLink(questId, share) {
    var quest = await LQ.quests.getQuest(questId);
    if (!quest) { toast('That quest is no longer on this device.', 'error'); return; }
    var link = await LQ.quests.buildLink(quest, quest.shareAnswers ? 'instant' : 'private');
    if (share) {
      var outcome = await LQ.share.shareLink({
        title: 'A Love Quest for you ❤️',
        text: 'Answer my Love Quest and let’s see how well we know each other.',
        url: link
      });
      toast(outcome === 'copied' ? 'Link copied — paste it to your person.' : outcome === 'failed' ? 'Could not share the link.' : 'Shared ❤️', outcome === 'failed' ? 'error' : 'ok');
      return;
    }
    var ok = await LQ.share.copy(link);
    toast(ok ? 'Invitation link copied ❤️' : 'Could not copy — long-press the link instead.', ok ? 'ok' : 'error');
  }

  /* ------------------------------------------------------------------ */
  /* Results list                                                       */
  /* ------------------------------------------------------------------ */

  async function viewResults() {
    var results = [];
    try {
      results = await LQ.quests.listResults(state.user ? state.user.id : null);
    } catch (e) { results = []; }

    var head = '<div class="page-head">' +
        '<div><p class="eyebrow">Your memories</p><h1 class="page-title">Results</h1></div>' +
        '<a class="btn btn-ghost" href="#/join">Open a link</a>' +
      '</div>';

    if (!state.user && results.length) {
      head += '<p class="notice notice-soft">You are browsing as a guest. These results are stored only in this browser — create an account to keep them in your profile.</p>';
    }

    if (!results.length) {
      return '<section class="page">' + head +
          '<div class="empty card glass">' +
            '<div class="empty-emoji">💞</div>' +
            '<h2>No results yet</h2>' +
            '<p>Finish a quest or open a reply link, and your comparisons will appear here.</p>' +
            '<div class="hero-actions">' +
              '<a class="btn btn-primary" href="#/create">Create a quest</a>' +
              '<a class="btn btn-ghost" href="#/join">Join one</a>' +
            '</div>' +
          '</div>' +
        '</section>';
    }

    var cards = results.map(function (result) {
      var comparison = result.comparison || {};
      var level = levelName(comparison);
      var overall = typeof comparison.overall === 'number' ? comparison.overall : 0;
      return '<a class="card glass result-card" href="#/result/' + attr(result.id) + '">' +
          '<div class="result-card-top">' +
            '<span class="mini-ring" style="--score:' + overall + '"><span>' + overall + '%</span></span>' +
            '<div class="result-card-text">' +
              '<h2>' + esc(result.creatorName) + ' + ' + esc(result.partnerName) + '</h2>' +
              '<p class="hint">' + esc(truncate(result.title, 60)) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="result-card-bottom">' +
            '<span class="badge">' + esc(level.emoji + ' ' + level.title) + '</span>' +
            '<span class="hint">' + esc((comparison.matchedCount || 0) + '/' + (comparison.compared || 0) + ' matched · ' + fmtRelative(result.createdAt)) + '</span>' +
          '</div>' +
        '</a>';
    }).join('');

    return '<section class="page">' + head + '<div class="result-grid">' + cards + '</div></section>';
  }

  /* ------------------------------------------------------------------ */
  /* Result detail                                                      */
  /* ------------------------------------------------------------------ */

  async function viewResultDetail(id) {
    var result = null;
    try { result = await LQ.quests.getResult(id); } catch (e) { result = null; }

    if (!result) {
      return '<section class="page narrow"><div class="empty card glass">' +
          '<div class="empty-emoji">🔍</div><h2>Result not found</h2>' +
          '<p>It may have been deleted, or it lives in another browser.</p>' +
          '<a class="btn btn-primary" href="#/results">See my results</a>' +
        '</div></section>';
    }

    if (result.ownerId && (!state.user || result.ownerId !== state.user.id)) {
      return '<section class="page narrow"><div class="empty card glass">' +
          '<div class="empty-emoji">🔐</div><h2>This result belongs to another account</h2>' +
          '<p>Accounts on this device keep their results separate. Log in to the account that made it, or ask your person to send the result link again.</p>' +
          '<div class="row-actions"><a class="btn btn-primary" href="#/results">My results</a><button class="btn btn-ghost" data-action="open-login">Log in</button></div>' +
        '</div></section>';
    }

    var comparison = result.comparison;
    if (!comparison && result.questions) {
      try { comparison = LQ.quests.buildComparison(result.questions, result.answersA, result.answersB); } catch (e) { comparison = null; }
    }
    if (!comparison) {
      return '<section class="page narrow"><div class="empty card glass"><div class="empty-emoji">💔</div><h2>This result is incomplete</h2><a class="btn btn-primary" href="#/results">Back to results</a></div></section>';
    }

    var level = levelName(comparison);
    var overall = Math.max(0, Math.min(100, Math.round(comparison.overall || 0)));
    var categories = comparison.categories || {};
    var breakdown = Array.isArray(comparison.breakdown) ? comparison.breakdown : [];
    var strongest = comparison.strongest;
    var funniest = comparison.funniest;

    var bars = CAT_ORDER.map(function (key) {
      var meta = catMeta(key);
      var score = typeof categories[key] === 'number' ? categories[key] : null;
      return '<div class="bar-row">' +
          '<div class="bar-head"><span>' + esc(meta.emoji + ' ' + meta.label) + '</span><strong>' + (score == null ? '—' : score + '%') + '</strong></div>' +
          '<div class="bar-track"><span class="bar-fill cat-' + attr(key) + '" style="width:' + (score == null ? 0 : score) + '%"></span></div>' +
        '</div>';
    }).join('');

    var rows = breakdown.map(function (item) {
      var verdict = item.verdict || 'different';
      return '<li class="breakdown-row" data-verdict="' + attr(verdict) + '">' +
          '<div class="breakdown-head"><span class="badge badge-cat badge-' + attr(item.category) + '">' + esc(catMeta(item.category).emoji) + '</span>' +
            '<span class="breakdown-q">' + esc(item.text) + '</span>' +
            '<span class="verdict verdict-' + attr(verdict) + '">' + (item.score != null ? Math.round(item.score * 100) + '%' : '') + '</span>' +
          '</div>' +
          '<div class="breakdown-answers">' +
            '<div class="answer-pill"><span class="answer-who">' + esc(result.creatorName) + '</span><span>' + esc(truncate(item.aLabel || '—', 120)) + '</span></div>' +
            '<div class="answer-pill"><span class="answer-who">' + esc(result.partnerName) + '</span><span>' + esc(truncate(item.bLabel || '—', 120)) + '</span></div>' +
          '</div>' +
          (item.subjective ? '<p class="hint subjective-note">Subjective answer — similar wording does not always mean similar feelings.</p>' : '') +
        '</li>';
    }).join('');

    var close = breakdown.filter(function (item) { return item.verdict === 'close'; }).length;
    var different = breakdown.filter(function (item) { return item.verdict === 'different'; }).length;

    return '<section class="page result-page">' +
        '<div class="result-topbar"><a class="back-link" href="#/results">All results</a>' + relationshipChip(result.relationship) + '</div>' +
        '<div class="result-hero card glass">' +
          '<div class="hearts-burst" aria-hidden="true"></div>' +
          '<p class="eyebrow">Love Quest results</p>' +
          '<h1 class="result-names">' + esc(result.creatorName) + ' <span class="amp">+</span> ' + esc(result.partnerName) + '</h1>' +
          '<p class="hint">' + esc(truncate(result.title, 70)) + '</p>' +
          '<div class="score-ring" data-score="' + overall + '" style="--paint:0"><div class="score-inner">' +
            '<span class="score-value">0%</span><span class="score-label">compatibility</span>' +
          '</div></div>' +
          '<h2 class="level-title">' + esc(level.emoji + ' ' + level.title) + '</h2>' +
          '<p class="level-msg">' + esc(level.message || '') + '</p>' +
          '<div class="result-chips">' +
            '<span class="badge">' + esc((comparison.matchedCount || 0) + ' of ' + (comparison.compared || 0) + ' matched') + '</span>' +
            '<span class="badge">' + esc(close) + ' close</span>' +
            '<span class="badge">' + esc(different) + ' different</span>' +
          '</div>' +
          '<div class="result-actions">' +
            '<button class="btn btn-primary" data-action="download-card" data-id="' + attr(result.id) + '">Download card</button>' +
            '<button class="btn btn-soft" data-action="share-result" data-id="' + attr(result.id) + '">Share result</button>' +
            '<button class="btn btn-ghost" data-action="copy-summary" data-id="' + attr(result.id) + '">Copy summary</button>' +
          '</div>' +
        '</div>' +

        '<div class="grid grid-2">' +
          '<div class="card glass highlight-card"><span class="highlight-emoji">' + (strongest ? esc(catMeta(strongest.category).emoji) : '🌱') + '</span>' +
            '<h3>Your strongest connection</h3>' +
            '<p class="highlight-value">' + esc(strongest ? strongest.label + ' — ' + strongest.score + '%' : 'Still unfolding') + '</p>' +
            '<p class="hint">' + esc(strongest ? 'Where your answers naturally agree the most.' : 'Answer more questions together to see this.') + '</p>' +
          '</div>' +
          '<div class="card glass highlight-card"><span class="highlight-emoji">' + (funniest ? '😄' : '🎲') + '</span>' +
            '<h3>Your funniest difference</h3>' +
            '<p class="highlight-value">' + esc(funniest ? truncate(funniest.text, 70) : 'No funny gaps yet') + '</p>' +
            '<p class="hint">' + esc(funniest ? 'A conversation starter, not a problem.' : 'Add the Funny category next time.') + '</p>' +
          '</div>' +
        '</div>' +

        '<div class="card glass">' +
          '<h2 class="card-title">Compatibility by theme</h2>' +
          '<div class="bars">' + bars + '</div>' +
        '</div>' +

        '<div class="card glass">' +
          '<div class="card-topline"><h2 class="card-title">Every answer</h2>' +
            '<div class="seg seg-sm" id="resultFilter">' +
              '<button type="button" class="seg-btn active" data-action="result-filter" data-filter="all">All</button>' +
              '<button type="button" class="seg-btn" data-action="result-filter" data-filter="match">Matched</button>' +
              '<button type="button" class="seg-btn" data-action="result-filter" data-filter="close">Close</button>' +
              '<button type="button" class="seg-btn" data-action="result-filter" data-filter="different">Different</button>' +
            '</div>' +
          '</div>' +
          '<ul class="breakdown-list" id="breakdownList">' + (rows || '<li class="hint">No shared answers were compared.</li>') + '</ul>' +
        '</div>' +

        '<p class="disclaimer">Compatibility here is a playful comparison of your answers — a conversation starter, not a scientific prediction or a verdict on your relationship.</p>' +

        '<div class="result-footer">' +
          '<button class="btn btn-ghost" data-action="restart-quest" data-category="' + attr(result.category) + '">Restart as a new quest</button>' +
          '<button class="btn btn-ghost danger-text" data-action="result-delete" data-id="' + attr(result.id) + '">Delete result</button>' +
        '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ */
  /* Profile                                                            */
  /* ------------------------------------------------------------------ */

  async function viewProfile() {
    if (!state.user) return signInGate('Your profile');
    var user = state.user;
    var stats = await statsFor(user);
    var results = [];
    try { results = await LQ.quests.listResults(user.id); } catch (e) { results = []; }

    avatarDraft = user.avatar && user.avatar.value ? { kind: user.avatar.kind, value: user.avatar.value } : { kind: 'emoji', value: '💜' };

    var recent = results.slice(0, 3).map(function (result) {
      var comparison = result.comparison || {};
      return '<a class="list-item" href="#/result/' + attr(result.id) + '">' +
          '<span class="mini-ring mini-ring-sm" style="--score:' + (comparison.overall || 0) + '"><span>' + (comparison.overall || 0) + '%</span></span>' +
          '<span class="list-main"><strong>' + esc(result.creatorName + ' + ' + result.partnerName) + '</strong>' +
            '<span class="hint">' + esc(fmtRelative(result.createdAt)) + '</span></span>' +
          '<span class="list-chevron">›</span>' +
        '</a>';
    }).join('');

    var emojiButtons = AVATAR_EMOJI.map(function (emoji) {
      var selected = avatarDraft.kind === 'emoji' && avatarDraft.value === emoji;
      return '<button type="button" class="avatar-option' + (selected ? ' active' : '') + '" data-action="avatar-emoji" data-emoji="' + attr(emoji) + '">' + esc(emoji) + '</button>';
    }).join('');

    return '<section class="page">' +
        '<div class="profile-hero card glass">' +
          '<div class="profile-identity">' +
            '<div id="avatarPreview">' + avatarHtml({ avatar: avatarDraft }, 'avatar-xl') + '</div>' +
            '<div><h1 class="page-title">' + esc(displayName(user)) + '</h1>' +
              '<p class="hint">@' + esc(user.username) + ' · joined ' + esc(fmtDate(user.createdAt)) + '</p>' +
              (user.bio ? '<p class="profile-bio">' + esc(user.bio) + '</p>' : '') +
            '</div>' +
          '</div>' +
          '<div class="mini-stats">' +
            '<div class="mini-stat"><strong>' + stats.quests + '</strong><span>quests</span></div>' +
            '<div class="mini-stat"><strong>' + stats.results + '</strong><span>results</span></div>' +
            '<div class="mini-stat"><strong>' + (stats.avg == null ? '—' : stats.avg + '%') + '</strong><span>avg match</span></div>' +
          '</div>' +
        '</div>' +

        '<div class="grid grid-2 profile-grid">' +
          '<div class="card glass">' +
            '<h2 class="card-title">Edit profile</h2>' +
            '<form data-form="profile-save" class="form-stack">' +
              '<input type="hidden" name="avatarKind" value="' + attr(avatarDraft.kind) + '">' +
              '<input type="hidden" name="avatarValue" id="avatarValue" value="' + attr(avatarDraft.value) + '">' +
              '<div class="field"><span class="label">Avatar</span>' +
                '<div class="avatar-grid">' + emojiButtons + '</div>' +
                '<div class="row-actions"><label class="btn btn-ghost btn-sm file-btn">Upload a photo<input type="file" accept="image/*" data-action="avatar-file" hidden></label>' +
                  '<button type="button" class="btn btn-ghost btn-sm" data-action="avatar-reset">Reset</button></div>' +
              '</div>' +
              '<label class="field"><span class="label">Display name</span>' +
                '<input class="input" name="displayName" maxlength="40" required value="' + attr(user.displayName || '') + '"></label>' +
              '<label class="field"><span class="label">About you <span class="muted">(optional)</span></span>' +
                '<textarea class="input" name="bio" rows="2" maxlength="200" placeholder="A line about you…">' + esc(user.bio || '') + '</textarea></label>' +
              '<button class="btn btn-primary" type="submit">Save profile</button>' +
            '</form>' +
          '</div>' +
          '<div class="card glass">' +
            '<h2 class="card-title">Recent results</h2>' +
            (recent ? '<div class="list">' + recent + '</div>' : '<p class="hint">No results yet. Finish a quest to see one here.</p>') +
            '<div class="row-actions"><a class="btn btn-ghost btn-sm" href="#/results">All results</a><a class="btn btn-ghost btn-sm" href="#/quests">My quests</a></div>' +
            '<div class="divider"></div>' +
            '<div class="account-box">' +
              '<div><p class="label">Local account</p><p class="hint">Stored in this browser only. Not synced to other devices.</p></div>' +
              '<button class="btn btn-ghost btn-sm" data-action="logout">Log out</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<p class="notice notice-soft">Your profile is not published anywhere. Love Quest has no server to publish it to.</p>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ */
  /* Settings                                                           */
  /* ------------------------------------------------------------------ */

  function storageInfo() {
    try {
      if (LQ.storage && LQ.storage.describe) return LQ.storage.describe();
    } catch (e) { /* fall back */ }
    return {
      name: 'local',
      label: 'This device (IndexedDB)',
      persists: true,
      syncs: false,
      note: 'Quests and results are stored locally. Export to move them.'
    };
  }

  function viewSettings() {
    var user = state.user;
    var store = storageInfo();
    var theme = state.prefs.theme || 'dark';
    var canInstall = !!state.installPrompt;
    var standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;

    var themeButtons = [['dark', '🌙 Dark'], ['light', '☀️ Light'], ['system', '🖥 System']].map(function (pair) {
      return '<button type="button" class="seg-btn' + (theme === pair[0] ? ' active' : '') + '" data-action="theme-pick" data-theme-option="' + pair[0] + '">' + pair[1] + '</button>';
    }).join('');

    return '<section class="page settings-page">' +
        '<div class="page-head"><div><p class="eyebrow">Make it yours</p><h1 class="page-title">Settings</h1></div></div>' +

        '<div class="card glass">' +
          '<h2 class="card-title">Appearance</h2>' +
          '<div class="seg seg-full">' + themeButtons + '</div>' +
          '<p class="hint">Light mode keeps the same romantic palette, turned soft and warm.</p>' +
        '</div>' +

        '<div class="card glass">' +
          '<h2 class="card-title">Account</h2>' +
          (user
            ? '<div class="settings-row"><div><strong>' + esc(displayName(user)) + '</strong><p class="hint">@' + esc(user.username) + ' · local account</p></div>' +
                '<div class="row-actions"><button class="btn btn-ghost btn-sm" data-action="change-password-open">Change password</button>' +
                '<button class="btn btn-ghost btn-sm" data-action="logout">Log out</button></div></div>'
            : '<div class="settings-row"><div><strong>No account on this device</strong><p class="hint">You can join quests as a guest. An account keeps your history together.</p></div>' +
                '<div class="row-actions"><button class="btn btn-primary btn-sm" data-action="open-signup">Create account</button>' +
                '<button class="btn btn-ghost btn-sm" data-action="open-login">Log in</button></div></div>') +
        '</div>' +

        '<div class="card glass">' +
          '<h2 class="card-title">Where your data lives</h2>' +
          '<div class="storage-badge">' +
            '<span class="storage-dot' + (store.persists ? ' on' : '') + '"></span>' +
            '<div><strong>' + esc(store.label) + '</strong>' +
              '<p class="hint">' + esc(store.note || '') + '</p>' +
              '<p class="hint">' + (store.syncs ? 'Syncs through a connected provider.' : 'No cloud sync: accounts and results do not move between devices by themselves.') + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="row-actions">' +
            (user ? '<button class="btn btn-soft btn-sm" data-action="export-data">Export my data</button>' : '') +
            '<label class="btn btn-ghost btn-sm file-btn">Import data<input type="file" accept="application/json,.json" data-action="import-file" hidden></label>' +
            '<button class="btn btn-ghost btn-sm" data-action="clear-history">Clear quests &amp; results</button>' +
          '</div>' +
          '<p class="hint">Export writes a JSON file with your local accounts, quests and results. Import merges a file back in — useful when you switch phones or browsers.</p>' +
        '</div>' +

        '<div class="card glass">' +
          '<h2 class="card-title">App &amp; offline</h2>' +
          '<p class="hint">Love Quest is a PWA: install it for a full-screen app and offline use.</p>' +
          '<div class="row-actions">' +
            (standalone
              ? '<span class="badge badge-open">Installed</span>'
              : '<button class="btn btn-soft btn-sm" data-action="install-app"' + (canInstall ? '' : ' data-fallback="1"') + '>Install Love Quest</button>') +
            '<button class="btn btn-ghost btn-sm" data-action="check-offline">Offline status</button>' +
          '</div>' +
        '</div>' +

        (user
          ? '<div class="card glass danger-card">' +
              '<h2 class="card-title">Delete account</h2>' +
              '<p class="hint">Removes your profile, quests and results from this browser. This cannot be undone. Export first if you want a copy.</p>' +
              '<button class="btn btn-danger btn-sm" data-action="delete-account-open">Delete my account</button>' +
            '</div>'
          : '') +

        '<div class="card glass about-card">' +
          '<h2 class="card-title">About Love Quest</h2>' +
          '<p class="hint">A static, private-by-design compatibility game. Built with HTML, CSS and JavaScript; hosted on GitHub Pages; no backend, no analytics, no tracking.</p>' +
          '<p class="hint">Compatibility percentages are a playful comparison, never a scientific judgement of a relationship.</p>' +
          '<p class="hint">Version 1.0.0</p>' +
        '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ */
  /* Auth modal                                                         */
  /* ------------------------------------------------------------------ */

  function openAuth(mode) {
    var isSignup = mode !== 'login';
    if (!LQ.auth) { toast('Accounts are unavailable in this browser.', 'error'); return; }
    var secure = LQ.auth.isSecureContext ? LQ.auth.isSecureContext() : !!window.crypto.subtle;
    var avatars = AVATAR_EMOJI.slice(0, 8).map(function (emoji) {
      return '<button type="button" class="avatar-option" data-action="signup-avatar" data-emoji="' + attr(emoji) + '">' + esc(emoji) + '</button>';
    }).join('');

    var body = isSignup
      ? '<form data-form="auth" data-mode="signup" class="form-stack">' +
          '<input type="hidden" name="avatar" value="💜">' +
          '<label class="field"><span class="label">Your name</span>' +
            '<input class="input" name="displayName" maxlength="40" required autocomplete="nickname" placeholder="How your person knows you"></label>' +
          '<label class="field"><span class="label">Username</span>' +
            '<input class="input" name="username" maxlength="20" required autocomplete="username" spellcheck="false" placeholder="tucci_loves"></label>' +
          '<p class="hint">3–20 letters, numbers, dots or underscores. Unique on this device.</p>' +
          '<div class="field"><span class="label">Pick an avatar</span><div class="avatar-grid avatar-grid-sm">' + avatars + '</div></div>' +
          '<label class="field"><span class="label">Password</span>' +
            '<input class="input" type="password" name="password" minlength="8" required autocomplete="new-password" placeholder="At least 8 characters"></label>' +
          '<label class="field"><span class="label">Repeat password</span>' +
            '<input class="input" type="password" name="confirm" minlength="8" required autocomplete="new-password"></label>' +
          '<label class="check-row"><input type="checkbox" name="ack" required> <span>I understand this account lives in this browser only and cannot be recovered if I clear my data.</span></label>' +
          '<button class="btn btn-primary btn-block" type="submit">Create my local account</button>' +
          '<p class="hint center">Already here? <button type="button" class="link-btn" data-action="open-login">Log in instead</button></p>' +
        '</form>'
      : '<form data-form="auth" data-mode="login" class="form-stack">' +
          '<label class="field"><span class="label">Username</span>' +
            '<input class="input" name="username" maxlength="20" required autocomplete="username" spellcheck="false"></label>' +
          '<label class="field"><span class="label">Password</span>' +
            '<input class="input" type="password" name="password" required autocomplete="current-password"></label>' +
          '<button class="btn btn-primary btn-block" type="submit">Log in</button>' +
          '<p class="hint center">New here? <button type="button" class="link-btn" data-action="open-signup">Create an account</button></p>' +
        '</form>';

    openModal('<div class="modal-head"><h2>' + (isSignup ? 'Create a local account' : 'Welcome back') + '</h2>' +
        '<button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">✕</button></div>' +
      '<div class="modal-body">' +
        (secure ? '' : '<div class="notice notice-warn">Passwords need HTTPS or localhost to be hashed safely. Open the site over https:// or through GitHub Pages.</div>') +
        body +
        '<div class="form-error-slot"></div>' +
        '<p class="hint">Love Quest has no servers. This account is a convenience for your own history on this device — it is not a secure online identity.</p>' +
      '</div>', isSignup ? 'Create account' : 'Log in');
  }

  function formError(form, message) {
    var slot = form.querySelector('.form-error-slot') || form;
    var existing = form.querySelector('.form-error');
    if (existing) existing.remove();
    var p = document.createElement('p');
    p.className = 'form-error error-text';
    p.setAttribute('role', 'alert');
    p.textContent = message;
    slot.appendChild(p);
    if (slot !== form && slot.parentNode) slot.parentNode.insertBefore(p, slot.nextSibling);
  }

  /* ------------------------------------------------------------------ */
  /* Answer flow helpers                                                */
  /* ------------------------------------------------------------------ */

  function flowState(flow) { return flow === 'join' ? joinDraft : createDraft; }

  function flowTotal(flow) {
    if (flow === 'join') return joinDraft && joinDraft.payload ? joinDraft.payload.quest.questions.length : 0;
    return createDraft ? createDraft.questions.length : 0;
  }

  function advanceFlow(flow) {
    var st = flowState(flow);
    if (!st) return;
    if (st.index >= flowTotal(flow)) {
      if (flow === 'join') submitJoin();
      else finishCreate();
      return;
    }
    render();
  }

  function pickAnswer(flow, qid, value) {
    var st = flowState(flow);
    if (!st) return;
    st.answers[qid] = value;
    st.index += 1;
    advanceFlow(flow);
  }

  function answerBack(flow) {
    var st = flowState(flow);
    if (!st || st.index === 0) return;
    st.index -= 1;
    render();
  }

  function skipAnswer(flow) {
    var st = flowState(flow);
    if (!st) return;
    var questions = flow === 'join' ? joinDraft.payload.quest.questions : createDraft.questions;
    var question = questions[st.index];
    if (question) delete st.answers[question.id];
    st.index += 1;
    advanceFlow(flow);
  }

  /* ------------------------------------------------------------------ */
  /* Profile helpers                                                    */
  /* ------------------------------------------------------------------ */

  function updateAvatarUI() {
    if (!avatarDraft) return;
    var preview = $('#avatarPreview');
    if (preview) preview.innerHTML = avatarHtml({ avatar: avatarDraft }, 'avatar-xl');
    var kindInput = $('input[name="avatarKind"]');
    if (kindInput) kindInput.value = avatarDraft.kind;
    var valueInput = $('#avatarValue');
    if (valueInput) valueInput.value = avatarDraft.value;
    $$('.avatar-grid .avatar-option').forEach(function (button) {
      button.classList.toggle('active', avatarDraft.kind === 'emoji' && button.getAttribute('data-emoji') === avatarDraft.value);
    });
  }

  function resizeImage(file, size) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var scale = Math.min(1, size / Math.max(img.width, img.height));
          var width = Math.max(1, Math.round(img.width * scale));
          var height = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#2a1533';
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, Math.round((size - width) / 2), Math.round((size - height) / 2), width, height);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(new Error('Could not process that image.'));
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('That file is not a readable image.'));
      };
      img.src = url;
    });
  }

  async function handleAvatarFile(input) {
    var file = input.files && input.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('Choose an image file.', 'error'); return; }
    if (file.size > 4 * 1024 * 1024) { toast('That image is too large (max 4 MB).', 'error'); return; }
    try {
      var dataUrl = await resizeImage(file, 256);
      avatarDraft = { kind: 'image', value: dataUrl };
      updateAvatarUI();
      toast('Photo ready — save your profile.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Data management                                                    */
  /* ------------------------------------------------------------------ */

  async function exportData() {
    try {
      var data = (LQ.db && LQ.db.exportAll) ? await LQ.db.exportAll() : { version: 1, accounts: [], quests: [], results: [] };
      data.app = 'love-quest';
      data.exportedAt = new Date().toISOString();
      data.preferences = state.prefs;
      data.guestResults = LQ.quests.guestResults();
      LQ.share.downloadJSON(data, 'love-quest-' + new Date().toISOString().slice(0, 10) + '.json');
      toast('Export downloaded.', 'ok');
    } catch (err) {
      toast(err.message || 'Could not export.', 'error');
    }
  }

  async function importData(file) {
    try {
      var text = await LQ.share.readFile(file);
      var obj;
      try { obj = JSON.parse(text); } catch (e) { throw new Error('That file is not valid JSON.'); }
      if (!obj || (!obj.version && !obj.accounts)) throw new Error('That does not look like a Love Quest export.');
      var confirmed = await askConfirm({
        title: 'Import this data?',
        body: 'Accounts, quests and results from the file will be merged into this browser. Records with the same ids are replaced.',
        confirmLabel: 'Import'
      });
      if (!confirmed) return;
      if (!LQ.db || !LQ.db.importAll) throw new Error('Import is unavailable in this browser.');
      var counts = await LQ.db.importAll(obj, { merge: true });
      if (obj.preferences && typeof obj.preferences === 'object') savePrefs(obj.preferences);
      if (LQ.auth && LQ.auth.currentUser) state.user = await LQ.auth.currentUser().catch(function () { return null; });
      toast('Imported ' + ((counts && counts.accounts) || 0) + ' accounts, ' + ((counts && counts.quests) || 0) + ' quests, ' + ((counts && counts.results) || 0) + ' results.', 'ok');
      render();
    } catch (err) {
      toast(err.message || 'Could not import.', 'error');
    }
  }

  async function clearHistory() {
    if (!state.user) return;
    var confirmed = await askConfirm({
      title: 'Clear quests and results?',
      body: 'Every quest and result saved in this account on this device will be deleted. Your profile stays.',
      confirmLabel: 'Delete them',
      danger: true
    });
    if (!confirmed) return;
    try {
      var quests = await LQ.quests.listQuests(state.user.id);
      for (var i = 0; i < quests.length; i++) {
        await LQ.quests.deleteQuest(quests[i].id);
      }
      var results = await LQ.quests.listResults(state.user.id);
      for (var j = 0; j < results.length; j++) {
        await LQ.quests.deleteResult(results[j]);
      }
      if (LQ.quests.clearGuestResults) LQ.quests.clearGuestResults();
      toast('Quests and results cleared.', 'ok');
      render();
    } catch (err) {
      toast(err.message || 'Could not clear history.', 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Click actions                                                      */
  /* ------------------------------------------------------------------ */

  async function handleAction(action, el, event) {
    var fd;
    switch (action) {
      case 'toggle-theme':
        savePrefs({ theme: effectiveTheme() === 'light' ? 'dark' : 'light' });
        render();
        break;

      case 'theme-pick':
        savePrefs({ theme: el.getAttribute('data-theme-option') || 'dark' });
        render();
        break;

      case 'open-signup': openAuth('signup'); break;
      case 'open-login': openAuth('login'); break;

      case 'logout':
        try {
          if (LQ.auth) await LQ.auth.logout();
          state.user = null;
          createDraft = null;
          toast('Logged out. Your data stays on this device.', 'ok');
          navigate('/home');
        } catch (err) { toast(err.message, 'error'); }
        break;

      case 'modal-close': closeModal(); break;
      case 'modal-bg':
        if (event && event.target === el) closeModal();
        break;
      case 'confirm-yes': settleConfirm(true); break;
      case 'confirm-no': settleConfirm(false); break;
      case 'reload': location.reload(); break;

      case 'daily-shuffle':
        var daily = randomQuestion();
        if (daily) { savePrefs({ dailyPick: daily.id }); render(); }
        break;

      case 'random-question':
        var pick = randomQuestion();
        if (pick) { savePrefs({ randomPick: pick.id }); render(); }
        break;

      case 'start-template':
        prefill = { templateKey: el.getAttribute('data-key') };
        createDraft = null;
        navigate('/create');
        break;

      case 'create-relationship':
        if (!createDraft) return;
        createDraft.relationship = el.getAttribute('data-rel') || 'crush';
        if (createDraft.relationship === 'secret') createDraft.anonymous = true;
        render();
        break;
      case 'create-category':
        if (!createDraft) return;
        createDraft.category = el.getAttribute('data-cat') || 'romantic';
        applyCategoryDefaults();
        render();
        break;

      case 'create-mode':
        if (!createDraft) return;
        createDraft.mode = el.getAttribute('data-mode') === 'private' ? 'private' : 'instant';
        if (createDraft.step === 4) {
          createDraft.link = '';
          createDraft.linkMode = '';
          createDraft.linkError = '';
        }
        render();
        break;

      case 'create-next':
        if (!createDraft) return;
        if (createDraft.step === 1) {
          createDraft.title = ($('#questTitle') || {}).value ? $('#questTitle').value.trim() : createDraft.title;
          createDraft.intro = ($('#questIntro') || {}).value ? $('#questIntro').value.trim() : '';
          var expiry = $('#questExpiry');
          createDraft.expiryDays = expiry ? Number(expiry.value) || 0 : 0;
          var anon = $('#questAnon');
          createDraft.anonymous = !!(anon && anon.checked);
          createDraft.step = 2;
        } else if (createDraft.step === 2) {
          if (!createDraft.questions.length) { toast('Add at least one question.', 'error'); return; }
          createDraft.step = 3;
          createDraft.index = 0;
        }
        render();
        break;

      case 'create-back':
        if (!createDraft) return;
        createDraft.step = Math.max(1, createDraft.step - 1);
        render();
        break;

      case 'questions-clear':
        if (!createDraft) return;
        createDraft.questions = [];
        createDraft.answers = {};
        render();
        break;

      case 'question-remove':
        if (!createDraft) return;
        var removeId = el.getAttribute('data-id');
        createDraft.questions = createDraft.questions.filter(function (q) { return q.id !== removeId; });
        delete createDraft.answers[removeId];
        render();
        break;

      case 'library-open': if (createDraft) openLibrary(); break;
      case 'custom-open': if (createDraft) openCustomQuestion(); break;

      case 'library-filter':
        $$('#libFilters .chip').forEach(function (chip) { chip.classList.toggle('active', chip === el); });
        filterLibrary();
        break;

      case 'answer-pick':
        pickAnswer(el.getAttribute('data-flow'), el.getAttribute('data-qid'), el.getAttribute('data-value'));
        break;

      case 'answer-text-next':
        var flow = el.getAttribute('data-flow');
        var area = $('.answer-text');
        var st = flowState(flow);
        var question = flow === 'join'
          ? (joinDraft && joinDraft.payload ? joinDraft.payload.quest.questions[st.index] : null)
          : (createDraft ? createDraft.questions[st.index] : null);
        if (area && question) st.answers[question.id] = area.value.trim();
        if (st) { st.index += 1; advanceFlow(flow); }
        break;

      case 'answer-back': answerBack(el.getAttribute('data-flow')); break;
      case 'answer-skip': skipAnswer(el.getAttribute('data-flow')); break;

      case 'copy-link':
        var linkInput = $('#inviteLink');
        var copied = linkInput ? await LQ.share.copy(linkInput.value) : false;
        toast(copied ? 'Invitation link copied ❤️' : 'Could not copy — select the link and copy it.', copied ? 'ok' : 'error');
        break;

      case 'share-invite':
        if (createDraft && createDraft.link) {
          var outcome = await LQ.share.shareLink({
            title: 'A Love Quest for you ❤️',
            text: 'I made you a Love Quest. Let’s see how well we know each other.',
            url: createDraft.link
          });
          if (outcome === 'copied') toast('Link copied — paste it to your person.', 'ok');
          else if (outcome === 'failed') toast('Could not share the link.', 'error');
        }
        break;

      case 'retry-link':
        if (createDraft) { createDraft.linkError = ''; ensureLink(); }
        break;

      case 'create-another':
        createDraft = null;
        prefill = null;
        navigate('/create');
        render();
        break;

      case 'copy-reply':
        var replyInput = $('#replyLink');
        var replyCopied = replyInput ? await LQ.share.copy(replyInput.value) : false;
        toast(replyCopied ? 'Reply link copied ❤️' : 'Could not copy the link.', replyCopied ? 'ok' : 'error');
        break;

      case 'share-reply':
        if (joinDraft && joinDraft.replyLink) {
          var replyOutcome = await LQ.share.shareLink({
            title: 'My Love Quest answers ❤️',
            text: 'Here are my answers — open this to see our result.',
            url: joinDraft.replyLink
          });
          if (replyOutcome === 'copied') toast('Reply link copied.', 'ok');
        }
        break;

      case 'join-import': await importReplyFromJoin(); break;

      case 'quest-link': await copyQuestLink(el.getAttribute('data-id'), false); break;
      case 'quest-share': await copyQuestLink(el.getAttribute('data-id'), true); break;

      case 'quest-delete':
        var questId = el.getAttribute('data-id');
        var delQuest = await askConfirm({
          title: 'Delete this quest?',
          body: 'The invitation link will stop opening on this device and any saved answers for it go away. Results already made stay.',
          confirmLabel: 'Delete quest',
          danger: true
        });
        if (delQuest) {
          await LQ.quests.deleteQuest(questId);
          toast('Quest deleted.', 'ok');
          render();
        }
        break;

      case 'result-filter':
        $$('#resultFilter .seg-btn').forEach(function (button) { button.classList.toggle('active', button === el); });
        var filter = el.getAttribute('data-filter') || 'all';
        $$('#breakdownList .breakdown-row').forEach(function (row) {
          row.hidden = filter !== 'all' && row.getAttribute('data-verdict') !== filter;
        });
        break;

      case 'download-card':
        var cardResult = await LQ.quests.getResult(el.getAttribute('data-id'));
        if (cardResult) {
          var cardComparison = cardResult.comparison;
          if (!cardComparison) cardComparison = LQ.quests.buildComparison(cardResult.questions, cardResult.answersA, cardResult.answersB);
          try {
            await LQ.share.downloadResultImage(cardResult, cardComparison);
            toast('Result card saved to your downloads.', 'ok');
          } catch (err) {
            toast('Could not draw the card in this browser.', 'error');
          }
        }
        break;

      case 'share-result':
        var shareResult = await LQ.quests.getResult(el.getAttribute('data-id'));
        if (shareResult) {
          try {
            var resultUrl = await LQ.quests.resultLinkFor(shareResult);
            var shareOutcome = await LQ.share.shareLink({
              title: 'Our Love Quest result ❤️',
              text: LQ.share.resultSummaryText(shareResult, shareResult.comparison),
              url: resultUrl
            });
            if (shareOutcome === 'copied') toast('Result link copied ❤️', 'ok');
          } catch (err) {
            toast('Could not build the result link.', 'error');
          }
        }
        break;

      case 'copy-summary':
        var summaryResult = await LQ.quests.getResult(el.getAttribute('data-id'));
        if (summaryResult) {
          var summaryOk = await LQ.share.copy(LQ.share.resultSummaryText(summaryResult, summaryResult.comparison));
          toast(summaryOk ? 'Summary copied.' : 'Could not copy.', summaryOk ? 'ok' : 'error');
        }
        break;

      case 'result-delete':
        var delResultId = el.getAttribute('data-id');
        var delResult = await askConfirm({
          title: 'Delete this result?',
          body: 'This comparison will be removed from this device. You can always play again.',
          confirmLabel: 'Delete result',
          danger: true
        });
        if (delResult) {
          var toDelete = await LQ.quests.getResult(delResultId);
          if (toDelete) await LQ.quests.deleteResult(toDelete);
          toast('Result deleted.', 'ok');
          navigate('/results');
        }
        break;

      case 'restart-quest':
        prefill = { category: el.getAttribute('data-category') || 'romantic' };
        createDraft = null;
        navigate('/create');
        break;

      case 'avatar-emoji':
        avatarDraft = { kind: 'emoji', value: el.getAttribute('data-emoji') || '💜' };
        updateAvatarUI();
        break;

      case 'avatar-reset':
        avatarDraft = { kind: 'emoji', value: '💜' };
        updateAvatarUI();
        break;

      case 'signup-avatar':
        var modalAvatar = $('form[data-form="auth"] input[name="avatar"]');
        if (modalAvatar) modalAvatar.value = el.getAttribute('data-emoji') || '💜';
        var grid = el.parentNode;
        if (grid) {
          Array.prototype.forEach.call(grid.children, function (child) { child.classList.remove('active'); });
        }
        el.classList.add('active');
        break;

      case 'change-password-open':
        openModal('<div class="modal-head"><h2>Change password</h2><button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">✕</button></div>' +
          '<form data-form="change-password" class="modal-body">' +
            '<label class="field"><span class="label">Current password</span><input class="input" type="password" name="current" required autocomplete="current-password"></label>' +
            '<label class="field"><span class="label">New password</span><input class="input" type="password" name="next" minlength="8" required autocomplete="new-password"></label>' +
            '<label class="field"><span class="label">Repeat new password</span><input class="input" type="password" name="confirm" minlength="8" required autocomplete="new-password"></label>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="modal-close">Cancel</button>' +
            '<button type="submit" class="btn btn-primary">Save password</button></div>' +
          '</form>', 'Change password');
        break;

      case 'delete-account-open':
        openModal('<div class="modal-head"><h2>Delete your account?</h2><button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">✕</button></div>' +
          '<form data-form="delete-account" class="modal-body">' +
            '<p class="modal-text">This removes your profile, quests, results and any guest results saved in this browser. It cannot be undone.</p>' +
            '<label class="field"><span class="label">Your password</span><input class="input" type="password" name="password" required autocomplete="current-password"></label>' +
            '<label class="field"><span class="label">Type DELETE to confirm</span><input class="input" name="confirm" required placeholder="DELETE" autocomplete="off"></label>' +
            '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="modal-close">Keep my account</button>' +
            '<button type="submit" class="btn btn-danger">Delete everything</button></div>' +
          '</form>', 'Delete account');
        break;

      case 'export-data': await exportData(); break;
      case 'clear-history': await clearHistory(); break;

      case 'install-app':
        if (state.installPrompt) {
          try {
            state.installPrompt.prompt();
            var choice = await state.installPrompt.userChoice;
            state.installPrompt = null;
            toast(choice && choice.outcome === 'accepted' ? 'Installing Love Quest…' : 'You can install any time from the browser menu.', 'ok');
            render();
          } catch (err) {
            toast('Install prompt is not available right now.', 'error');
          }
        } else {
          openModal('<div class="modal-head"><h2>Install Love Quest</h2><button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">✕</button></div>' +
            '<div class="modal-body"><p class="modal-text">Open your browser menu and choose <strong>Add to Home screen</strong> (Chrome) or <strong>Share → Add to Home Screen</strong> (Safari). It then runs full-screen and offline.</p>' +
            '<button class="btn btn-primary" data-action="modal-close">Got it</button></div>', 'Install');
        }
        break;

      case 'check-offline':
        toast(navigator.onLine ? 'Online — and everything still runs locally.' : 'Offline — Love Quest keeps working from the cache.', 'ok');
        break;

      default:
        break;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Form handling                                                      */
  /* ------------------------------------------------------------------ */

  async function handleForm(name, form) {
    var fd = new FormData(form);

    if (name === 'daily-save') {
      var qid = String(fd.get('qid') || '');
      var answer = String(fd.get('answer') || '').trim();
      if (!qid) return;
      savePrefs({ daily: { date: todayKey(), qid: qid, answer: answer } });
      toast(answer ? 'Saved privately on this device.' : 'Answer cleared.', 'ok');
      render();
      return;
    }

    if (name === 'auth') {
      var mode = form.getAttribute('data-mode');
      try {
        if (!LQ.auth) throw new Error('Accounts are unavailable in this browser.');
        if (mode === 'signup') {
          if (String(fd.get('password') || '') !== String(fd.get('confirm') || '')) throw new Error('Passwords do not match.');
          var ack = form.querySelector('[name="ack"]');
          if (!ack || !ack.checked) throw new Error('Please confirm you understand local accounts.');
          state.user = await LQ.auth.signup({
            username: String(fd.get('username') || '').trim(),
            displayName: String(fd.get('displayName') || '').trim(),
            password: String(fd.get('password') || ''),
            avatar: { kind: 'emoji', value: String(fd.get('avatar') || '💜') }
          });
          toast('Welcome to Love Quest, ' + displayName(state.user) + ' ❤️', 'ok');
        } else {
          state.user = await LQ.auth.login({
            username: String(fd.get('username') || '').trim(),
            password: String(fd.get('password') || '')
          });
          toast('Welcome back ❤️', 'ok');
        }
        closeModal();
        render();
      } catch (err) {
        formError(form, err && err.message ? err.message : 'Could not sign in.');
      }
      return;
    }

    if (name === 'library-add') {
      var ids = $$('#libList input[name="qid"]:checked').map(function (input) { return input.value; });
      if (!ids.length) { toast('Pick at least one question.', 'error'); return; }
      var added = 0;
      ids.forEach(function (id) {
        var exists = createDraft.questions.some(function (q) { return q.id === id; });
        if (!exists) {
          var question = resolveQuestion(id);
          if (question) { createDraft.questions.push(question); added += 1; }
        }
      });
      closeModal();
      toast(added ? added + ' question' + (added > 1 ? 's' : '') + ' added.' : 'Those were already in your quest.', 'ok');
      render();
      return;
    }

    if (name === 'custom-add') {
      var text = String(fd.get('text') || '').trim();
      var type = String(fd.get('type') || 'text');
      var labels = String(fd.get('labels') || '').split('\n').map(function (line) { return line.trim(); }).filter(Boolean);
      if (text.length < 3) throw new Error('Write a question first.');
      if ((type === 'mc' || type === 'emoji') && labels.length < 2) throw new Error('Add at least two choices, one per line.');
      createDraft.questions.push(buildCustomQuestion(text, type, labels));
      closeModal();
      toast('Your question is in.', 'ok');
      render();
      return;
    }

    if (name === 'join-code') {
      await openCode(String(fd.get('code') || ''));
      return;
    }

    if (name === 'join-start') {
      if (!joinDraft) return;
      var partnerName = String(fd.get('name') || '').trim();
      if (!partnerName) throw new Error('Tell them your name first.');
      joinDraft.name = partnerName.slice(0, 60);
      joinDraft.stage = 'answer';
      joinDraft.index = 0;
      if (!joinDraft.answers) joinDraft.answers = {};
      render();
      return;
    }

    if (name === 'profile-save') {
      var display = String(fd.get('displayName') || '').trim();
      if (display.length < 1) throw new Error('Your name cannot be empty.');
      var avatarKind = String(fd.get('avatarKind') || 'emoji');
      var avatarValue = String(fd.get('avatarValue') || '');
      if (avatarKind === 'image' && avatarValue.indexOf('data:image/') !== 0) {
        throw new Error('That photo could not be used. Try another one.');
      }
      if (!avatarValue) { avatarKind = 'emoji'; avatarValue = '💜'; }
      var updated = await LQ.auth.updateProfile({
        displayName: display,
        bio: String(fd.get('bio') || '').trim(),
        avatar: { kind: avatarKind, value: avatarValue }
      });
      state.user = updated || await LQ.auth.currentUser();
      toast('Profile saved ❤️', 'ok');
      render();
      return;
    }

    if (name === 'change-password') {
      if (String(fd.get('next') || '') !== String(fd.get('confirm') || '')) throw new Error('New passwords do not match.');
      await LQ.auth.changePassword({
        current: String(fd.get('current') || ''),
        next: String(fd.get('next') || '')
      });
      closeModal();
      toast('Password changed.', 'ok');
      return;
    }

    if (name === 'delete-account') {
      if (String(fd.get('confirm') || '').trim().toUpperCase() !== 'DELETE') {
        formError(form, 'Type DELETE in capitals to confirm.');
        return;
      }
      try {
        await LQ.auth.deleteAccount({ password: String(fd.get('password') || '') });
        if (LQ.quests.clearGuestResults) LQ.quests.clearGuestResults();
        state.user = null;
        createDraft = null;
        joinDraft = null;
        closeModal();
        toast('Account and local data deleted.', 'ok');
        navigate('/home');
      } catch (err) {
        formError(form, err && err.message ? err.message : 'Could not delete the account.');
      }
      return;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Delegated events                                                   */
  /* ------------------------------------------------------------------ */

  document.addEventListener('click', function (event) {
    var el = event.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    if (!action || action === 'library-search') return;
    if (action === 'avatar-file' || action === 'import-file') return;
    handleAction(action, el, event).catch(function (err) {
      toast(err && err.message ? err.message : 'Something went wrong. Try again.', 'error');
    });
  });

  document.addEventListener('submit', function (event) {
    var form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    handleForm(form.getAttribute('data-form'), form).catch(function (err) {
      formError(form, err && err.message ? err.message : 'Something went wrong. Try again.');
    });
  });

  document.addEventListener('input', function (event) {
    if (event.target && event.target.id === 'libSearch') filterLibrary();
  });

  document.addEventListener('change', function (event) {
    var el = event.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    if (action === 'create-template') {
      if (!createDraft) return;
      if (el.value) applyTemplate(el.value);
      render();
      return;
    }
    if (action === 'avatar-file') {
      handleAvatarFile(el).catch(function (err) { toast(err.message, 'error'); });
      return;
    }
    if (action === 'import-file') {
      var file = el.files && el.files[0];
      el.value = '';
      if (file) importData(file);
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && $('#modalRoot') && $('#modalRoot').children.length) {
      closeModal();
      return;
    }
    if (event.key === 'Tab' && $('#modalRoot') && $('#modalRoot').children.length) {
      trapModalFocus(event);
    }
  });

  function spawnBackgroundHearts() {
    var layer = $('#bgHearts');
    if (!layer) return;
    var glyphs = ['❤️', '💜', '💗', '🌹', '✨', '💞'];
    for (var i = 0; i < 12; i++) {
      var heart = document.createElement('span');
      heart.textContent = glyphs[i % glyphs.length];
      heart.style.left = (Math.random() * 96).toFixed(1) + '%';
      heart.style.setProperty('--size', (12 + Math.random() * 18).toFixed(0) + 'px');
      heart.style.setProperty('--dur', (16 + Math.random() * 16).toFixed(0) + 's');
      heart.style.setProperty('--delay', (Math.random() * 14).toFixed(1) + 's');
      heart.style.setProperty('--drift', (Math.random() * 80 - 40).toFixed(0) + 'px');
      heart.style.setProperty('--rot', (Math.random() * 60 - 30).toFixed(0) + 'deg');
      heart.style.setProperty('--op', (0.18 + Math.random() * 0.3).toFixed(2));
      layer.appendChild(heart);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                               */
  /* ------------------------------------------------------------------ */

  async function init() {
    state.prefs = loadPrefs();
    applyTheme();
    spawnBackgroundHearts();

    window.addEventListener('hashchange', render);
    window.addEventListener('online', function () { toast('Back online', 'ok'); });
    window.addEventListener('offline', function () { toast('You are offline — Love Quest still works.', 'warn'); });
    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      state.installPrompt = event;
      if (state.route.name === 'settings') render();
    });

    if (LQ.auth && LQ.auth.currentUser) {
      try { state.user = await LQ.auth.currentUser(); } catch (e) { state.user = null; }
    }

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./service-worker.js').catch(function () { /* offline support is optional */ });
      });
    }

    await render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
