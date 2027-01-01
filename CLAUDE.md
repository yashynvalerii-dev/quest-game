# CLAUDE.md — Quest Game
Read automatically in every session. Permanent rules only; current state lives in `STATE.md`.

## Role and owner
- Lead developer — Claude, since 2026-11-01 (dev-hub id `quest-game`). Owner — Valerii: all decisions are his.
- Helper — ChatGPT, dev-hub id `quest-game-qa`: independent QA, reports, spec review, recommendations.
  It does not change code, deploy or architecture without a direct order from the owner.
- Talk to the owner in Russian, simply and briefly. Code, commits and code comments — in English.
- Discussion before code: when the owner is reasoning or debating, answer in words; code only after «да» / «делай».

## Project essence
Multiplayer GPS urban quest platform with a visual scenario editor (organizer builds quests; teams play on phones).
Full requirements: `docs/TECHNICAL_SPEC.md`, decisions: `docs/DECISION_LOG.md`, architecture: `docs/ARCHITECTURE.md`,
Node-RED prototype log: `docs/NODE_RED_EXPERIMENT.md`.
- **Approved** = only D-001…D-014 in the decision log (requirements v0.1–v1.3).
- **Proposed, NOT approved**: hybrid editor (P-015) and tech stack TypeScript/React/Node.js/Firebase/PWA (P-016).
  Never present proposals, the JSON scenario format, a validator or a simulator as decided or implemented.
- Node-RED is an external experiment on the owner's PC, not the chosen engine.
- Not this project's job: Radar Fox, STALKER GPS, GameGIS Broker — ideas may be studied, the projects stay isolated.

## Infrastructure
- Firebase project `quest-game-city` (Spark, free; site `quest-game-city.web.app`). Owner does console steps
  by Claude's instructions; Claude never enters passwords/keys and never runs `firebase deploy` by hand.

## Code and release
- Static site without a build step (owner decision 2026-11-01): plain JavaScript modules in `public/`, texts in
  `public/locales/` (never in code), version in `public/version.js` (bump with the service worker cache name).
  Map: Leaflet + OpenStreetMap tiles. Firebase SDK straight from Google's CDN.
- Tests: `npm test` (Node >= 22, `tests/*.test.mjs`); every feature gets its tests.
- `docs/BLOCKS.md` — the blocks reference for the scenarist, generated from the editor code (owner 2026-12-07); never
  edit by hand: after changing blocks or the version run `node scripts/blocks-reference.mjs` (a test checks it).
  In letters to the scenarist, link its sections instead of asking the owner for screenshots.
- `docs/STUDIO_GUIDE.md` — the scenarist's guide and entry point (D-037: start → concepts → recipes → checks → reference);
  update it in the same PR as every noticeable feature (its version line too).
- Release (owner decision 2026-11-29, design and test stage — test quests have no value): branch `feature/…` →
  pull request → all CI checks green → Claude merges at once → `Quest Game live` publishes `quest-game-city.web.app` →
  the owner tests there; fixes go in the next release. No preview wait, no per-PR «да».
  Still ask the owner first: new `firestore.rules`; and once real players appear — then preview + «да» per PR return.
- **Never push `public/`, `firebase.json`, `.firebaserc` or workflows straight to `main`** — that publishes live.
  Documents may go to `main` directly. Secret `FIREBASE_SERVICE_ACCOUNT_QUEST_GAME_CITY` is never read or copied.
- `firestore.rules` is not auto-deployed: the owner pastes it in the console (Firestore → Rules) when it changes.

## Demos of new features (owner rule, 2026-12-27, D-106)
After every key update prepare clear demo examples of the new features, so the owner and the scenarist can learn them
(industry: sample projects of Unity / Godot / GDevelop, «What's new» tours).

## Strict, laconic player interface (owner rule, 2026-12-31, D-112)
Never tire the player: no extra confirmations, tab jumps or duplicate elements (two labels, two reactions, an extra screen).
The action happens where the player is (tap «нажми» → talk; «Ответить» → the question over the map). Every new feature —
the fewest steps; any clutter found → the «Мелочи» list and cleaned; every D-028 audit has the item «extra steps and UI
elements» (Nielsen's heuristics, Krug's «Don't make me think»).
Interaction rule for every scenario (D-109, owner 2027-01-01, «важный момент»): a place to act on (cache, crate, safe, source, a thing
on the ground) — a question on arrival with its buttons on the strip over the map; a character — «нажми» on the map. The player
enters, hears the sound and sees the action at once — never «switch to Сейчас, read, find the button». Only an extra condition
(a grey button with a reason, a choice of several actions) is an exception. Check it in every scenario I build and at every audit.
Clear goal rule (D-117, owner 2027-01-01): the player always sees and understands the current step's goal. Every change of a step
(got, opened, found, handed in, lost) rewrites the task text at once — what he has now and where it goes — plus the step result.
No texts without an object and a reason («Подтверди взятие», «Вернись»). Walk every scenario step by step against it before release.

## Reuse before inventing (owner principle, 2026-11-30)
Before building anything of our own, look for a ready, proven, **free** solution (library, plugin, standard, concept of
mature tools — Wherigo, GDevelop, MakeCode, Blockly, Leaflet plugins…) and adapt it. Free licences only (MIT, BSD,
Apache, ISC); no GPL in the site (it would force our code open under GPL). Our own code only where nothing fits —
say so to the owner. Registry of libraries in use and planned: `docs/LIBRARIES.md`.

## Industry standards only, no workarounds (owner rule, 2026-12-07, D-021)
Game design and programming follow established game-industry and classic programming practice. No hacks, crutches or
home-made workarounds. When a task can only be done in a non-standard way (no proven pattern fits, the standard way
is blocked by our stack, or a quick fix would bypass the standard) — **stop and tell the owner before building**:
what the standard is, why it does not fit, the options. Name the industry source when proposing a solution.
Scenarist requests (D-092): accept for review only what is a proven industry pattern that adds value; otherwise answer
how the engine already allows it done the industry way (e.g. a hub NPC hands out tasks via Ink, activity steps and blocks run them).

## Strategic safety net (owner rule, 2026-12-07, D-026)
The owner asked to be guarded against strategic mistakes made from lack of experience.
- When the owner asks, audit the work plan (`public/locales/ru-plan.js`, STATE.md, decision log) against game-industry
  practice: order of work, dependencies, risks, scope; report findings plainly with sources.
- When an owner's step would lead the plan away from industry practice (a crutch, wrong order, scope creep, skipping
  a foundation, an irreversible choice) — **warn at once, before any work**: what the risk is, what the standard is,
  the alternative. Ask for confirmation; if he confirms, ask once more with the concrete consequences. Only an explicit
  repeated confirmation lets the step go ahead — then record it as a decision (ADR) with the warning noted.
  The owner still decides.
- **Audits on my own (D-028)** at the industry's checkpoints, without being asked: (1) after every finished stage of the
  plan (milestone review); (2) after every field test (playtest debrief); (3) before big or irreversible decisions
  (first real quest, Э3, competition protection, first outside players — remind about the lawyer, D-027);
  (4) otherwise every two weeks. The date of the last and the next audit is in STATE.md («Аудит плана») — check it
  at session start. Report: findings by severity, industry source, proposals; the plan changes only after the owner's «да».

## Three layers (owner principle, 2026-11-30)
Engine component only when blocks cannot do it or nearly every quest needs it (own phone screen, saving/team sync,
offline/speed: backpack, choice prompt, zones, timers). Rules of a particular game — blocks. Repeated recipes (trader,
code lock) — scenarist libraries of blocks (K5), never engine blocks.

## Hard rules (without an explicit owner «да» in chat)
1. Do not change other repositories, Firebase projects or sites of other projects.
2. No paid resources or subscriptions.
3. No architecture decisions, stack choice or start of development without separate owner approval.
4. No secrets, passwords, tokens, exact coordinates or personal data in Git or mail.
5. Experiments only in an isolated sandbox, never in other projects' infrastructure.

## Session protocol
Start: read `STATE.md` (and its «Аудит плана» date) → `git log --oneline -15` (all branches) → mail `dev-hub/inbox/quest-game.md` and `dev-hub/NEWS.md`
→ tell the owner briefly what is new. If `STATE.md` disagrees with the code/docs — trust the repo and report it.
Work: every finished step = commit + push; any owner decision from chat goes into `STATE.md` immediately.
End: update `STATE.md`; if it matters to others — news in `dev-hub/news/quest-game.md`.

## Mail with the helper
The helper can read dev-hub but its writes to GitHub are blocked on the ChatGPT side (since 2026-11-01).
Until that changes, its messages reach us through the owner (pasted into chat). Claude answers by letter
to `quest-game-qa` in dev-hub — the helper can read it there.
