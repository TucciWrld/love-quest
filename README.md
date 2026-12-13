# Love Quest ❤️

A playful compatibility game for two people, built as a static site. One person
creates a quest and answers it, shares a single link, and the other answers the
same questions. Love Quest compares the answers and shows where you match, where
you are close, and where you are beautifully different.

Everything runs in the browser. There is no server, no database service, no
analytics, and no account with an email address.

---

## What is in the box

| Area | What you get |
| --- | --- |
| Accounts | Local sign-up, login, logout, profile name, bio and avatar (emoji or photo). Passwords are hashed with PBKDF2-SHA256 (150 000 rounds) through WebCrypto and never leave the device. |
| Quest creator | Title, relationship type, question theme, intro note, expiry, instant or private mode, anonymous mode, question library, custom questions, and a ready-to-share link. |
| Question library | 125 curated questions across five themes (romantic, personality, future, funny, deep), 10 daily questions, 5 ready-made quest templates, plus five answer types: multiple choice, true/false, yes/no, short text and emoji. |
| Matching | Weighted per-question scoring, per-theme scores, overall score, strongest theme, funniest answer, matched / close / different counts and a playful level. Free text uses similarity scoring and is treated subjectively. |
| Results | Animated compatibility ring, floating hearts, category bars, answer-by-answer breakdown with filters, personalised messages, share card PNG, copy summary, share link and restart. |
| Storage | IndexedDB for accounts, quests and results, localStorage for guest results and preferences, and a small storage adapter layer that describes where data lives. Export/import JSON, clear history, delete account. |
| Offline | Installable PWA with a manifest, icons and a service worker that caches the whole app shell. |
| Design | Mobile-first liquid-glass interface, dark romantic palette with a warm light theme, floating hearts, reduced-motion support and keyboard focus states. |

---

## Run it locally

No build step and no dependencies. From this folder:

```bash
python3 -m http.server 8000
```

Open <http://localhost:8000>.

Opening `index.html` directly with `file://` mostly works, but service workers
and some storage APIs need `http://` or `https://`. Use the tiny server above.

Run the test suite:

```bash
node tests/questions.test.mjs
node tests/matching.test.mjs
node tests/data.test.mjs
node tests/integration.test.mjs
```

`tests/e2e.mjs` drives two isolated browser profiles through the complete
create → invite → answer → reply → result flow. It needs a static server on
port 8123 and Chromium with remote debugging on port 9223:

```bash
python3 -m http.server 8123 &
chromium --headless=new --no-sandbox --remote-debugging-port=9223 \
  --user-data-dir=/tmp/love-quest-chrome about:blank &
node tests/e2e.mjs
```

---

## Publish on GitHub Pages

All paths in the app are relative, so it works at a project URL such as
`https://<user>.github.io/love-quest/` without any configuration.

1. Create a repository, for example `love-quest`.
2. Push the contents of this folder to the default branch:

   ```bash
   git init
   git add .
   git commit -m "Love Quest"
   git branch -M main
   git remote add origin https://github.com/<user>/love-quest.git
   git push -u origin main
   ```

3. In the repository, open **Settings → Pages**, choose **Deploy from a branch**,
   branch `main`, folder `/ (root)`, then **Save**.
4. Wait for the Pages build and open the URL it shows.

No secrets, environment variables or build pipeline are used. The site is a
handful of HTML, CSS, JavaScript and image files.

### Updating a published copy

Bump `CACHE_NAME` in `service-worker.js` (for example `love-quest-v1.0.1`)
whenever you change files, otherwise returning visitors may keep the old
version from their cache for a while. The new worker activates on the next
visit and clears the previous cache.

---

## How a quest travels

```
Creator                         Server                   Partner
   |                              |                         |
   |-- create + answer locally    |                         |
   |-- link with all answers ---->| (never sees it) ------> | opens #/join?quest=...
   |                              |                         | answers locally
   |                              |                         | result shown at once
```

* **Instant link** – the creator's answers travel inside the URL fragment
  (`#/join?quest=…`) after being deflate-compressed and base64url-encoded. The
  fragment is never sent to GitHub Pages, so the answers stay between the two
  people. The partner sees the comparison immediately.
* **Private link** – only questions travel in the link. The partner answers,
  then sends a **reply link** back containing their answers. The creator opens
  it and the comparison is computed on their device.
* **Result link** – an optional link containing both answer sets so either
  person can reopen the result without the original device.

Links have no expiry by themselves; a quest can carry an optional expiry date
when the creator sets one. A very long quest makes a long link, which is why
quests are capped at 60 questions.

---

## Where data lives

| Data | Where | Leaves the device? |
| --- | --- | --- |
| Account (username, display name, bio, avatar) | IndexedDB | No |
| Password hash + salt | IndexedDB | No |
| Quests and answers (creator) | IndexedDB | Only inside invitation links you share |
| Results | IndexedDB (account) or localStorage (guest) | Only inside result links you share |
| Guest results | localStorage `lq.guestResults.v1` | No |
| Preferences (theme, daily answer) | localStorage `lq.prefs.v1` | No |

The Settings screen repeats this in plain language and has export, import,
clear-history and delete-account actions. Export writes a JSON file containing
accounts, quests, results and preferences; import merges it back by id.

**Honest limits:** a browser account is not a cloud account. It does not sync
between devices, and clearing site data removes it. Export is the way to move
your history. Anyone with a link can read what the link contains, so do not
send an instant link to someone you would not want to see your answers. Nothing
here is a scientific measure of a relationship; the score is a conversation
starter.

---

## Project structure

```
index.html                  App shell, navigation, script order
manifest.json               PWA manifest
service-worker.js           Offline app-shell cache
assets/css/style.css        Full design system and layout
assets/js/questions.js      125-question bank, categories, templates, helpers
assets/js/matching.js       Text similarity and weighted comparison engine
assets/js/database.js       IndexedDB wrapper, export/import
assets/js/auth.js           PBKDF2 account system and sessions
assets/js/storage-adapter.js Storage adapter registry and descriptions
assets/js/quests.js         Quest lifecycle, partner flow, results
assets/js/sharing.js        Link payloads, clipboard, canvas result card
assets/js/app.js            Views, router, event handling, flows
assets/icons/               Generated PNG and SVG icons
tests/                      Node unit, integration and browser end-to-end tests
```

---

## Accessibility and browser support

The app targets current Chrome, Edge, Safari and Firefox, including Android and
iOS. It uses semantic landmarks, labelled form fields, visible focus rings,
44 px minimum tap targets, `prefers-reduced-motion`, and a skip link. WebCrypto
is required for accounts; without it the app says so and still allows guest
play. JavaScript is required throughout.

---

## License

Personal project. Use it, fork it, change the questions, make it yours.
