# O4 One-Click Mini-Games — first version

*[中文版 / Chinese version](README.md)*

Promo mini-games × AI configuration from one sentence. An operator describes a campaign in plain
language, the system produces a runnable campaign config, and the project ships both the consumer
mini-game and a single prize-award service behind it.

- **Player side `/play`** — a Black-Friday shopping-persona quiz. 6 scenario questions → a persona
  card (a compliment plus a bit of self-mockery) → open a mystery box → poster / share (sharing
  earns no extra chances). English and Chinese, with the not-started, ended, sold-out, offline and
  retry states all handled.
- **Operator console `/console`** — one sentence → a config → three gameplay directions (A/B/C) →
  phone preview → every auto-filled field flagged in yellow → validation / cost estimate → a second
  confirmation → a simulated internal-IM approval → publish. Also one-sentence edits (with a diff),
  reuse across storefronts, version rollback and a dashboard. **The console UI is in Chinese only.**
- **Prize service** — `POST /api/draw`, `GET /api/stats`, `POST /api/reset`, implemented to the
  official protocol and verified with the official `checker.py`.
- **Static demo build** — `docs/` is the same set of pages as a pure front end. No backend to start,
  click and play, deployable to GitHub Pages. See [Static demo build](#static-demo-build) below.

Python standard library only. Nothing to install.

## Quick start

Needs Python 3.9 or newer.

```bash
python run.py
```

Then open:

- Player side: http://127.0.0.1:8000/play — add `?demo=1` for the demo panel (switch to a new user,
  simulate one dropped connection, and so on)
- Operator console: http://127.0.0.1:8000/console

Common flags: `python run.py --port 8000 --data data`. Runtime data (draw records, drafts, versions)
is kept in `data/`; delete that folder to start from scratch.

## AI configuration (optional)

The console **works without an AI key**. With no key, the sentence is parsed by built-in rules and
copy comes from templates, and the second line under the subtitle on the new-campaign page reads
「规则解析模式（无需 AI）」 — *rules-parsing mode (no AI needed)*. When a usable key is present it
switches to AI automatically, and falls back to rules mode whenever a call fails.

Copy `.env.example` to `.env.local` and fill it in:

```
OPENAI_API_KEY=your key
OPENAI_MODEL=gpt-5.4-mini
O4_RESET_TOKEN=          # optional: when set, /api/reset requires an X-Reset-Token header
O4_AI_MODE=auto          # set to rules to force rules mode
```

`.env.local` is already in `.gitignore`. Do not commit it.

## Static demo build

`docs/` is a pure front-end build generated from this repo by `tools/build_static.py`: no backend,
no database, drop the folder on any static host and it plays. It is for people who just want to see
what the thing does.

- Live: https://juwansa1.github.io/sheinai-o4-game-generation/
- Locally:

```bash
python3 tools/build_static.py
python3 -m http.server 8787 --directory docs
# open http://127.0.0.1:8787/ — or just double-click docs/index.html and run it over file://
```

### What works in the static build

- **Player side `play.html`** — the sample campaign (US storefront, Black-Friday shopping-persona
  quiz) plays start to finish: 6 questions → persona card → mystery box → poster / share, with the
  English/Chinese switch and the not-started / ended / sold-out / offline-retry states all present.
  `?state=not_started|ended|sold_out` jumps straight to one of those states, and `?demo=1` opens the
  demo panel (switch to a new user, simulate one dropped connection).
- **Operator console `console.html`** — the main line is complete: one sentence → A/B/C directions →
  draft → phone preview → auto-filled fields flagged → validation / cost estimate → second
  confirmation → approval → publish, plus one-sentence edits (with a diff), reuse across storefronts,
  version rollback, the campaign list and the dashboard. **Its UI is in Chinese only** — the landing
  page and this README are the English entry points.
- **No key needed** — rules-parsing mode is the default (the subtitle says 「规则解析模式（无需 AI）」),
  and it is the same rule set `python run.py` uses when no key is configured.

### Bringing your own key

There is a key bar at the top of the console. The parameters are the same as drill-buddy's `CONFIG`:

```js
const CONFIG = {
  API_BASE: "https://api.openai.com/v1",
  API_KEY: "",            // your own key — kept in page memory only
  MODEL: "gpt-5.4-mini",
};
```

Fill it in, press 启用 (*enable*), and the page switches to AI for extracting the slots, picking the
gameplay directions, and writing the quiz bank and the copy. When an AI call does not go through it
falls back to rules mode and says plainly, in the draft, which steps used templates.

- The key lives **in this tab's memory only**: it is not written to localStorage, not committed, and
  never appears in a URL. Reload and it is gone. The only request that carries it is the one going to
  the `API_BASE` you typed in yourself.
- However: **a front-end direct call exposes the key inside the browser.** Anyone who opens DevTools
  can read the string they pasted, and the page's requests carry it. This suits a local or personal
  demo only — **do not publicly deploy a build with a key in it.** For real prize-awarding or team
  use, run `python run.py` and keep the key server-side in `.env.local`.

### How the static build really differs from the service

These are genuine differences, not cosmetic ones.

| | `python run.py` | `docs/` static build |
| --- | --- | --- |
| Prize engine | `app/core/engine.py`: locking, a SQLite log, recovery on restart, one shared stock for everyone | the same rules running **in your browser**, counters in `localStorage`, **belonging to that browser only** — another browser or a private window is a brand-new stock |
| Dashboard | real participation data | only your own clicks in this browser |
| Approval | a simulated internal-IM approval (a demo in the first place) | simulated too, and you are the only one clicking |
| AI calls | server-side, with the key from `.env.local` | the browser calls the endpoint you typed, with nothing in between |
| Official `checker.py` | passes, `--audit` included | **cannot run** — it needs a real HTTP service |
| Persistence | the `data/` directory | `localStorage`; there is a 「清空本地数据」 (*clear local data*) control at the bottom left |

Also: the sample campaign's time window is recomputed for the current day each time it is opened, so
the demo does not expire. The line "decided by our server" on the box-result page is the campaign's
own wording — in the static build what actually decides the result is the engine in your browser, and
the badge at the bottom left of the page says so at all times. Every brand, product and prize remains
fictional.

### Keeping the two versions in step

The static build is not the backend logic copied out by hand:

- **The data is not copied.** The storefront table, currencies, locales, gameplay vocabulary, copy
  templates, AI system prompts, sample campaign and quiz banks are dumped out of `app/` at build time
  by `tools/build_static.py` and written into `docs/data.js`.
- **The pages are not copied.** `play.js` / `console.js` / CSS / HTML are taken straight from
  `app/web/`, with only absolute URLs rewritten (`/play` → `play.html` and the like). Every rewrite
  rule is checked for a match, and the build fails if one does not hit.
- **Only the algorithms are hand-written JavaScript** (`static/o4/`: the prize engine, config
  validation, rules parsing, the pipeline, quiz-bank generation). Python does not run in a browser, so
  there is no way around that — which is why there is a parity test:

```bash
python3 tools/build_static.py
python3 tools/test_static_parity.py   # needs node; the only test that does
```

It runs the same inputs through both sides (8 one-sentence slot extractions, 8 generations, 6
one-sentence edits, 2 cross-storefront reuses, plus 9 prize-engine scenarios: stock sold out, the
per-user win cap, chances used up, an idempotent replay, the daily reset in the campaign's own
timezone, campaign not started / ended, and bonus chances) and compares them field by field — 33
cases, all matching. The one allowed difference is the hash of the quiz-bank id (Python uses sha1, the
browser FNV-1a); the contents are still compared field by field. Run it after changing either side and
you will know whether they have drifted apart.

### Deploying

Point GitHub Pages at the `docs/` directory (Settings → Pages → Build and deployment → Deploy from a
branch → `/docs`). The output is only HTML/CSS/JS plus the quiz banks' thumbnails, about 2.4 MB, with
no build step and no Node needed.

## Layout

```
app/
  server.py        the HTTP service: prize API, player API, console API, static pages
  core/engine.py   prize engine: thread-safe chance/stock deduction, idempotent request_id, SQLite log and restart recovery
  core/configkit.py config validation, rules summary, cost estimate, diff, change list
  core/sites.py    the storefront table (currency, timezone, locales) and time helpers
  ai/pipeline.py   the one-sentence flow: extract slots → block / ask back → fill defaults in code (recorded in assumptions) → copy → validate
  ai/offline.py    rules parsing and copy templates for when there is no AI
  ai/llm.py        the OpenAI client (standard library only)
  store.py         drafts, approvals, version storage
  seed.py          the sample campaign created on first start (US Black-Friday persona quiz)
  content/         persona-quiz banks
  web/             play.* player side, console.* operator console
static/           the static build's own parts: the landing page and the algorithms ported to the browser (o4/*.js)
docs/             the static output generated by tools/build_static.py (GitHub Pages publishes from here)
tools/
  test_pipeline_offline.py  flow test with no AI calls (includes the rules-mode check over the official requirement set)
  run_eval.py               runs the 14 official evaluation requirements and writes to submission/ (needs a usable AI key)
  build_static.py           generates docs/ from app/: copies the pages, dumps the data tables and prompts, embeds the sample campaign and quiz banks
  test_static_parity.py     the Python-versus-browser parity test (needs node)
  parity_runner.mjs         used by the parity test: loads docs/o4/*.js inside node
run.py
```

## Tests and evaluation

The official materials package is not in the repo. Put it in the project root as
`./O4_一键小游戏_资料包/` (already in `.gitignore`).

```bash
# flow test (no AI calls)
python tools/test_pipeline_offline.py

# the official checker: start the service first, then run this in another terminal
python run.py --port 8000
python O4_一键小游戏_资料包/04_本地工具/checker.py --base-url http://127.0.0.1:8000 --config <campaign-config.json>
#   --audit / --strict can be added; add --reset-token when O4_RESET_TOKEN is set

# the official evaluation requirement set (needs a usable AI key)
python tools/run_eval.py

# static parity: the same inputs through both sides, compared field by field (needs node)
python3 tools/build_static.py
python3 tools/test_static_parity.py
```

## Status and to-do

- [x] prize service passes the official checker (`--audit` included)
- [x] the player-side persona quiz and mystery box, end to end
- [x] the full operator-console flow (usable without an AI key)
- [x] the static demo build (pure front end, bring your own key, deployable to GitHub Pages) plus the
      parity test against Python
- [ ] run the 14 evaluation requirements against a real AI and check the output
- [ ] `--strict` probability checking
- [ ] submission materials: the gameplay design card, demo video, screenshots and evidence, AI
      collaboration log
- [ ] copy in locales other than Chinese and English currently uses the English template; it needs AI
      or a native-speaking colleague before going live
- [ ] the operator console's UI is Chinese only; the landing page and this README are the English
      entry points

## Design principles

- AI only extracts what the requirement actually says, proposes gameplay directions, and writes copy.
  Defaults, validation and merging edits are all done in code, and every auto-filled value is recorded
  in `assumptions` for the operator to check.
- Only the backend decides a prize outcome. Copy never promises a prize, and amounts must match the
  config.
- Sharing is not tied to any reward. The north-star metric is the share rate on the result page.
- Every platform, storefront, prize and product is fictional.
