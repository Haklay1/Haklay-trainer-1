# Hold'em Lab

Tournament-first Texas Hold'em trainer, built as an installable web app (PWA).

**Open it:** https://haklay1.github.io/Haklay-trainer-1/

On iPhone, open the link in Safari, tap Share, then "Add to Home Screen". On Android, open it in Chrome and tap "Install app" in the menu. It runs full-screen and works offline after the first visit.

## Status: step 2 of 4 (first version with drills)

- `src/engine/` card logic, 7-card evaluator (checked against exact category odds), equity
  (exact on flop/turn, Monte Carlo preflop, hand vs range), ICM (Malmuth-Harville).
- `src/data/preflop-equity.json` 169x169 all-in equity matrix (12,000 runouts per matchup).
- `src/data/pushfold-nash.json` push/fold Nash, solved here: 2-20bb and 25bb, 9/8/6-max and
  heads-up, with and without a 1bb big blind ante. `scripts/solve-pushfold.mjs`.
- `src/data/ranges.js` opening ranges (MTT 40bb and 100bb with BB ante, 9-handed; cash 6-max
  100bb) with citations.

## Drills (step 2)
- Preflop: open or fold at 15/25/40/60bb (15bb = push/fold Nash; 25bb = raise or jam), big blind defense (fold/call/3-bet) at 25/40/60bb.
- Short stack: shove or call a shove, 4-15bb.
- Math: pot odds, counting outs, call/fold a draw, preflop matchups.
- Board reading: find the nuts, board texture, range advantage, how much of a range hits.
- Multiway: big blind vs an open and a cold call (fold/call/squeeze), 3-4 player all-ins, three-way flop equity vs two ranges. `src/data/multiway.json` from `scripts/build-multiway.mjs` (model).
- Every drill is shown on a poker table graphic (`src/ui/table.js`): seats, dealer button, blinds, bets, pot, board.
- Progress per drill and per spot in localStorage; weakest spots surface on the home screen.
- `src/data/defense.json` from `scripts/build-defense.mjs` (model tuned to published frequencies).

## Added December 2026
- Range builder quiz: paint a range from memory, scored by combos (`src/trainer/builder.js`).
- Every hand is stored with a seed so it can be rebuilt exactly (`src/trainer/seed.js`).
- Spaced repetition: missed hands return after 3, 12, then 40 answers; three right in a row retires them.
- Progress tab: stats by day, drill, seat and stack depth (`src/trainer/stats.js`), mistakes from the last 7 days with replay, and backup/restore as copyable text.
- Hand analyzer (Analyze tab): enter a hand you played (seat, stack, cards, preflop action, then each street with a tap card picker and bet buttons). Preflop decisions are checked against the app's charts; postflop decisions against pot odds and equity versus an estimated opponent range that narrows with their actions (`src/trainer/analyze.js`, `src/ui/analyzer.js`). If you saw their cards, it also shows your real equity on each street. The last 30 analyzed hands are kept on the device.
- Postflop drills (`src/trainer/postflop.js`): c-bet or check, c-bet size, facing a c-bet, turn barrel, and river value/bluff/check. Single-raised pots, opener vs big blind, using the app's own ranges. Answers come from a rule model built on published solver findings (range advantage sets how often you bet, nut advantage sets how big; sources in the app's Sources tab), with equity computed on the actual board. Spots a solver would mix accept either answer.
- Exploit mode (`src/trainer/profiles.js`): pick an opponent type on the Train screen (balanced, calling station, nit, aggressive, or mixed). Postflop drills and the hand analyzer change the opponent's ranges and fold rates to match, so the best answer shifts: bluff nits, value bet stations thinner, call aggressive players down lighter. Inspired by exploit-first coaching such as Uri Peleg's; the profiles are this app's own models.

## Session Tracker
A separate app for logging live sessions and results lives in `tracker/` (see `tracker/README.md`):
https://haklay1.github.io/Haklay-trainer-1/tracker/

## Run
    npm test                      # engine + data tests
    python3 -m http.server        # then open http://localhost:8000
    node scripts/build-preflop-equity.mjs 12000 && node scripts/solve-pushfold.mjs   # rebuild data

## Plan
1. Engine and sourced data (done)
2. First version with drills (done, awaiting feedback)
3. Postflop drills and full hands against bots
4. Polish, stats, spaced repetition, sharing

Later: ICM in drills and in full hands vs bots.
