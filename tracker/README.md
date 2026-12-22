# Session Tracker

A separate phone app for tracking live poker sessions: tournaments and cash games.
Served from this repository at https://haklay1.github.io/Haklay-trainer-1/tracker/ once merged to `main`.
Install it like the trainer: Safari > Share > Add to Home Screen, or Chrome > Install app.

## What it does (v0.1)
- **Live:** start a tournament or cash session, then log rebuys, add-ons, top-ups, bounties, expenses,
  stack updates (chips and big blind, shown in big blinds), hand notes and player notes. End it with the
  prize (finish place and field size) or the cash-out.
- **Sessions:** every session by month with its result; open one to see the stack chart and everything
  logged, and to edit or delete any entry. Sessions you already played can be added after the fact.
- **Stats:** net result, invested and returned, winning sessions, deepest drop, running result chart;
  tournaments (ROI, cashes, average cost, biggest cash, average finish); cash ($ and big blinds an hour);
  results by month, venue and buy-in or stakes. Filter by game type, period and venue.
- **Review:** flagged hands with a takeaway, the spots tagged most in the last 90 days, and player notes
  collected by name across sessions with search.
- **Export:** executive summary (a one-page HTML report that prints to PDF, or plain text to copy);
  raw data as two CSV files (one row per session; one row per entry or note); a JSON backup that can be
  restored on another phone.

Data stays in the browser's local storage on the phone (key `st-data-v1`).

## Code
- `src/model.js` data model and all the maths (pure, tested in `tests/tracker.test.js`).
- `src/export.js` CSV, JSON backup and executive summary builders.
- `src/app.js` the UI. `sw.js` offline cache (its own, separate from the trainer's).
