/**
 * Love Quest — browser end-to-end test (lead-owned).
 * Requires a static server on :8123 and headless Chromium with CDP on :9223.
 * Run: node tests/e2e.mjs
 */
const BASE = 'http://127.0.0.1:8123/';
const CDP = 'http://127.0.0.1:9223';

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { pass++; }
  else { fail++; failures.push(name + (detail ? ' — ' + detail : '')); console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const client = { ws, seq: 0, pending: new Map(), listeners: new Map(), errors: [] };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && client.pending.has(msg.id)) {
      const { resolve, reject } = client.pending.get(msg.id);
      client.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
      return;
    }
    (client.listeners.get(msg.method) || []).forEach((fn) => fn(msg.params));
  });
  client.send = (method, params) => new Promise((resolve, reject) => {
    const id = ++client.seq;
    client.pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  client.on = (method, fn) => {
    if (!client.listeners.has(method)) client.listeners.set(method, []);
    client.listeners.get(method).push(fn);
  };
  return client;
}

async function newPage(browser, url, contextId) {
  const params = { url: 'about:blank' };
  if (contextId) params.browserContextId = contextId;
  const { targetId } = await browser.send('Target.createTarget', params);
  await new Promise((r) => setTimeout(r, 300));
  const list = await (await fetch(CDP + '/json/list')).json();
  const target = list.find((t) => t.id === targetId);
  const page = await connect(target.webSocketDebuggerUrl);
  page.targetId = targetId;
  page.errors = [];
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Network.enable');
  await page.send('Network.setBypassServiceWorker', { bypass: true }).catch(() => {});
  await page.send('Storage.clearDataForOrigin', {
    origin: 'http://127.0.0.1:8123',
    storageTypes: 'local_storage,indexeddb,service_workers,cache_storage'
  }).catch(() => {});
  await page.send('Page.navigate', { url: 'about:blank' });
  page.on('Runtime.exceptionThrown', (event) => {
    page.errors.push('exception: ' + (event.exceptionDetails.exception?.description || event.exceptionDetails.text));
  });
  page.on('Runtime.consoleAPICalled', (event) => {
    if (event.type === 'error') {
      page.errors.push('console.error: ' + event.args.map((a) => a.value || a.description || '').join(' '));
    }
  });
  await page.send('Page.navigate', { url });
  return page;
}

async function evaluate(page, expression) {
  const result = await page.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true
  });
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
    throw new Error('JS: ' + detail);
  }
  return result.result.value;
}

async function waitFor(page, expression, timeout, label) {
  const deadline = Date.now() + (timeout || 8000);
  while (Date.now() < deadline) {
    try {
      if (await evaluate(page, expression)) return true;
    } catch (e) { /* page navigating */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Timed out waiting for ' + (label || expression));
}

async function click(page, selector) {
  const ok = await evaluate(page, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
  if (!ok) throw new Error('Missing element: ' + selector);
  await new Promise((r) => setTimeout(r, 180));
}

async function fill(page, selector, value) {
  const ok = await evaluate(page, `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.focus();
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error('Missing field: ' + selector);
}

async function answerAll(page, stateSelector, expectedDoneSelector) {
  for (let i = 0; i < 80; i++) {
    if (await evaluate(page, `!!document.querySelector(${JSON.stringify(expectedDoneSelector)})`)) return;
    const stepped = await evaluate(page, `(() => {
      if (document.querySelector('.score-ring')) return 'result';
      const option = document.querySelector('.option');
      if (option) { option.click(); return 'option'; }
      const area = document.querySelector('.answer-text');
      if (area) {
        area.value = 'I feel exactly the same way about us';
        area.dispatchEvent(new Event('input', { bubbles: true }));
        const next = document.querySelector('[data-action="answer-text-next"]');
        if (next) { next.click(); return 'text'; }
      }
      const skip = document.querySelector('[data-action="answer-skip"]');
      if (skip) { skip.click(); return 'skip'; }
      return 'none';
    })()`);
    if (stepped === 'none') {
      await new Promise((r) => setTimeout(r, 250));
    } else {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error('Could not finish answering');
}

(async () => {
  const version = await (await fetch(CDP + '/json/version')).json();
  const browser = await connect(version.webSocketDebuggerUrl);

  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const creator = await newPage(browser, BASE, null);
  const partner = await newPage(browser, BASE, browserContextId);

  /* ---------------- creator signs up ---------------- */
  await waitFor(creator, "!!document.querySelector('.hero-title')", 10000, 'home hero');
  const modules = await evaluate(creator, "['QUESTION_BANK','matching','share','quests','auth','db','storage'].map(k => !!window.LQ[k])");
  check('all modules loaded', modules.every(Boolean), JSON.stringify(modules));
  check('question bank size', await evaluate(creator, 'LQ.QUESTION_BANK.length') >= 120);

  await evaluate(creator, "location.hash = '#/create'");
  await waitFor(creator, "!!document.querySelector('[data-action=\"open-signup\"]')", 6000, 'sign-in gate');
  await click(creator, '[data-action="open-signup"]');
  await waitFor(creator, "!!document.querySelector('form[data-form=\"auth\"]')", 5000, 'signup modal');
  await fill(creator, 'input[name="displayName"]', 'Tucci');
  await fill(creator, 'input[name="username"]', 'tucci_test');
  await fill(creator, 'input[name="password"]', 'lovequest123');
  await fill(creator, 'input[name="confirm"]', 'lovequest123');
  await click(creator, 'form[data-form="auth"] input[name="ack"]');
  await click(creator, 'form[data-form="auth"] button[type="submit"]');
  await waitFor(creator, "document.querySelector('#accountName') && /Tucci/.test(document.querySelector('#accountName').textContent)", 15000, 'signed in');
  check('account chip shows name', true);
  const account = await evaluate(creator, "(async () => { const u = await LQ.auth.currentUser(); return u && { name: u.displayName, username: u.username }; })()");
  check('account persisted', account && account.username === 'tucci_test', JSON.stringify(account));

  /* ---------------- create quest ---------------- */
  await evaluate(creator, "location.hash = '#/create'");
  await waitFor(creator, "!!document.querySelector('#questTitle')", 6000, 'create step 1');
  await fill(creator, '#questTitle', 'Tucci & Sam test quest');
  await click(creator, '[data-action="create-next"]');
  await waitFor(creator, "!!document.querySelector('.pick-list')", 6000, 'create step 2');
  const picked = await evaluate(creator, 'document.querySelectorAll(".pick-list .pick-row").length');
  check('template preloads 10+ questions', picked >= 10, 'got ' + picked);
  await click(creator, '[data-action="create-next"]');
  await waitFor(creator, "!!document.querySelector('.qcard')", 6000, 'create answering');
  await answerAll(creator, null, '#inviteLink');
  const instantLink = await evaluate(creator, 'document.querySelector("#inviteLink").value');
  check('invitation link built', /#\/join\?quest=p[12]\./.test(instantLink), instantLink.slice(0, 60));
  check('link carries answers', await evaluate(creator, `(async () => { const p = await LQ.share.decodePayload(${JSON.stringify(instantLink.split('quest=')[1])}); return !!p.quest.answers && Object.keys(p.quest.answers).length > 5; })()`));

  const questCount = await evaluate(creator, "(async () => (await LQ.quests.listQuests((await LQ.auth.currentUser()).id)).length)()");
  check('quest saved to IndexedDB', questCount === 1, 'got ' + questCount);

  /* switch to a private link for the cross-device test */
  await click(creator, '[data-action="create-mode"][data-mode="private"]');
  await waitFor(creator, `document.querySelector('#inviteLink') && document.querySelector('#inviteLink').value !== ${JSON.stringify(instantLink)}`, 8000, 'private link');
  const privateLink = await evaluate(creator, 'document.querySelector("#inviteLink").value');
  const privateAnswers = await evaluate(creator, `(async () => { const p = await LQ.share.decodePayload(${JSON.stringify(privateLink.split('quest=')[1])}); return p.quest.answers; })()`);
  check('private link hides creator answers', privateAnswers === null);

  /* ---------------- partner answers the private quest ---------------- */
  await partner.send('Page.navigate', { url: privateLink });
  await waitFor(partner, "!!document.querySelector('.invite-title')", 10000, 'invite card');
  const inviteTitle = await evaluate(partner, 'document.querySelector(".invite-title").textContent');
  check('invitation shows quest title', inviteTitle === 'Tucci & Sam test quest', inviteTitle);
  check('invitation shows creator name', /Tucci/.test(await evaluate(partner, 'document.body.textContent')));
  await fill(partner, 'input[name="name"]', 'Sam');
  await click(partner, 'form[data-form="join-start"] button[type="submit"]');
  await waitFor(partner, "!!document.querySelector('.qcard')", 6000, 'join answering');
  await answerAll(partner, null, '#replyLink');
  const replyLink = await evaluate(partner, 'document.querySelector("#replyLink").value');
  check('private reply link produced', /#\/join\?quest=p[12]\./.test(replyLink), replyLink.slice(0, 60));
  const replyPayload = await evaluate(partner, `(async () => { const p = await LQ.share.decodePayload(${JSON.stringify(replyLink.split('quest=')[1])}); return { name: p.partner.name, n: Object.keys(p.partner.answers).length, a: p.quest.answers }; })()`);
  check('reply carries partner name + answers', replyPayload.name === 'Sam' && replyPayload.n > 5, JSON.stringify(replyPayload));
  check('reply hides creator answers', replyPayload.a === null);

  /* ---------------- creator imports the reply ---------------- */
  await creator.send('Page.navigate', { url: replyLink });
  await waitFor(creator, "!!document.querySelector('[data-action=\"join-import\"]')", 10000, 'reply view');
  check('reply view names the partner', /Sam answered/.test(await evaluate(creator, 'document.body.textContent')));
  await click(creator, '[data-action="join-import"]');
  await waitFor(creator, "!!document.querySelector('.score-ring')", 10000, 'result page');
  const scoreText = await evaluate(creator, 'document.querySelector(".score-value").textContent');
  check('score animates to a percentage', /%$/.test(scoreText), scoreText);
  const overall = await evaluate(creator, 'Number(document.querySelector(".score-ring").getAttribute("data-score"))');
  check('overall score is 0-100', overall >= 0 && overall <= 100, String(overall));
  const rows = await evaluate(creator, 'document.querySelectorAll(".breakdown-row").length');
  check('breakdown lists every compared answer', rows > 5, 'got ' + rows);
  check('category bars render', await evaluate(creator, 'document.querySelectorAll(".bar-row").length') === 5);
  check('result names both people', /Tucci/.test(await evaluate(creator, 'document.querySelector(".result-names").textContent')));
  const savedResults = await evaluate(creator, "(async () => (await LQ.quests.listResults((await LQ.auth.currentUser()).id)).length)()");
  check('result saved to account', savedResults === 1, 'got ' + savedResults);

  /* share card renders */
  const cardLength = await evaluate(creator, `(async () => {
    const r = await LQ.quests.getResult('res_never') || null;
    return 0;
  })()`);
  const cardInfo = await evaluate(creator, `(async () => {
    const results = await LQ.quests.listResults((await LQ.auth.currentUser()).id);
    const r = results[0];
    const url = LQ.share.resultCard(r, r.comparison);
    return { len: url.length, ok: url.indexOf('data:image/png;base64,') === 0 };
  })()`);
  check('share card draws a PNG', cardInfo.ok && cardInfo.len > 40000, JSON.stringify(cardInfo));

  /* result link opened by a third person */
  const resultUrl = await evaluate(creator, `(async () => {
    const results = await LQ.quests.listResults((await LQ.auth.currentUser()).id);
    return LQ.quests.resultLinkFor(results[0]);
  })()`);
  check('result link is a hash route', /#\/join\?quest=p[12]\./.test(resultUrl));
  const viewerContext = await browser.send('Target.createBrowserContext');
  const viewer = await newPage(browser, resultUrl, viewerContext.browserContextId);
  await waitFor(viewer, "!!document.querySelector('.score-ring')", 15000, 'shared result');
  const viewerNames = await evaluate(viewer, 'document.querySelector(".result-names").textContent');
  check('shared result names both people', /Tucci/.test(viewerNames) && /Sam/.test(viewerNames), viewerNames);
  const viewerScore = await evaluate(viewer, 'document.querySelector(".score-ring").getAttribute("data-score")');
  check('shared result keeps the score', Math.abs(Number(viewerScore) - Number(overall)) <= 1, viewerScore + ' vs ' + overall);

  /* filters */
  await click(creator, '[data-action="result-filter"][data-filter="different"]');
  const hiddenAll = await evaluate(creator, "Array.from(document.querySelectorAll('.breakdown-row')).every(r => r.hidden || r.dataset.verdict === 'different')");
  check('result filter shows only chosen verdicts', hiddenAll);

  /* ---------------- creator opens the instant quest as partner would ---------------- */
  await partner.send('Page.navigate', { url: instantLink });
  await waitFor(partner, "!!document.querySelector('.invite-title')", 10000, 'instant invite');
  check('instant invite available', /Tucci/.test(await evaluate(partner, 'document.body.textContent')));
  await fill(partner, 'input[name="name"]', 'Sam Instant');
  await click(partner, 'form[data-form="join-start"] button[type="submit"]');
  await waitFor(partner, "!!document.querySelector('.qcard')", 6000, 'instant answering');
  await answerAll(partner, null, '.score-ring');
  await waitFor(partner, "!!document.querySelector('.score-ring')", 10000, 'instant result');
  const guestScore = await evaluate(partner, 'document.querySelector(".score-ring").getAttribute("data-score")');
  check('instant link yields an immediate result', Number(guestScore) >= 0, guestScore);
  check('guest result persisted in localStorage', (await evaluate(partner, 'LQ.quests.guestResults().length')) === 1);

  /* ---------------- reload persistence + pages ---------------- */
  await partner.send('Page.navigate', { url: BASE + '#/results' });
  await waitFor(partner, "document.querySelectorAll('.result-card').length > 0", 8000, 'guest results list');
  check('guest result survives reload', true);

  await creator.send('Page.navigate', { url: BASE + '#/quests' });
  await waitFor(creator, "document.querySelectorAll('.quest-card').length > 0", 8000, 'quests list');
  check('quests page lists the quest', /Tucci & Sam/.test(await evaluate(creator, 'document.body.textContent')));

  await creator.send('Page.navigate', { url: BASE + '#/profile' });
  await waitFor(creator, "!!document.querySelector('.profile-hero')", 6000, 'profile page');
  check('profile shows username', /@tucci_test/.test(await evaluate(creator, 'document.body.textContent')));

  await creator.send('Page.navigate', { url: BASE + '#/settings' });
  await waitFor(creator, "!!document.querySelector('[data-action=\"theme-pick\"]')", 6000, 'settings page');
  await click(creator, '[data-action="theme-pick"][data-theme-option="light"]');
  await waitFor(creator, "document.documentElement.getAttribute('data-theme') === 'light'", 5000, 'light theme');
  check('light theme switches and persists', (await evaluate(creator, "JSON.parse(localStorage.getItem('lq.prefs.v1')).theme")) === 'light');
  check('storage transparency visible', /This device/.test(await evaluate(creator, 'document.body.textContent')));

  /* ---------------- console errors ---------------- */
  const allErrors = [...creator.errors, ...partner.errors];
  check('no uncaught errors or console errors', allErrors.length === 0, allErrors.slice(0, 3).join(' | '));

  console.log((fail === 0 ? 'PASS ' : 'FAILED ') + pass + ' / ' + (pass + fail));
  if (fail) console.log(failures.join('\n'));
  process.exit(fail === 0 ? 0 : 1);
})().catch((err) => {
  console.log('E2E CRASH: ' + err.message);
  process.exit(1);
});
