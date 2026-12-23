# Session Tracker

A separate phone app for tracking live poker sessions: tournaments and cash games.
Served from this repository at https://haklay1.github.io/Haklay-trainer-1/tracker/ once merged to `main`.
Install it like the trainer: Safari > Share > Add to Home Screen, or Chrome > Install app.

## What it does (v0.3)
- **Live:** start a tournament or cash game (cash starts at 1/3, 8-handed). Three panes while you play:
  - *Session:* re-entries, add-ons, top-ups, bounties, expenses, stack in big blinds, hand and player notes.
  - *Hands (optional):* tap your cards on the 13x13 grid, then your preflop action. The position moves on by itself.
  - *Table:* a seat map with player types (Maniac, LAG, TAG, Nit, Fish). Known names fill in their type and earlier notes.
  - Also: break timer and reminder, stop-loss and stop-win warnings, and Undo after each entry.
- **Multi-day tournaments:** each flight or day is its own session, joined as one event. End a day as busted, bagged or
  in the money; then start the next day from the bag or play another flight. An event counts once in the results, after it ends.
- **Sessions:** every session by month; open one to edit anything. Past sessions can be added and joined to an event.
- **Hand summary** (live, for each session, for a whole tournament and in Stats): played, folded, won and lost; VPIP, PFR and
  3-bet; a table by position; a heat chart by played or folded, won or lost, money or times dealt, where a tap lists the hands;
  and showdowns.
- **Stats:** result, ROI, cashes, cash win rate, streak, best and worst; by month, mood, how it went, tournament type,
  venue and stakes.
- **Bankroll:** balance, deposits and withdrawals, a goal, and how many buy-ins you have at each level you play.
- **Review:** flagged hands with a takeaway, the spots tagged most, and player notes by name.
- **Export:** executive summary (HTML report or text), two CSV files, a JSON backup with restore, and import of a
  PocketTrack "Export Data" file.

Data stays in the browser's local storage on the phone (key `st-data-v1`).

## Code
- `src/model.js` data model and all the maths (pure, tested in `tests/tracker.test.js`).
- `src/export.js` CSV, JSON backup and executive summary builders.
- `src/hands.js` the hand summary.
- `src/import.js` reads PocketTrack exports.
- `src/state.js` saved data, helpers and undo; `src/sheets.js` the forms; `src/charts.js` the charts; `src/app.js` the screens.
- `sw.js` offline cache (its own, separate from the trainer's).
