// Raise-first-in (RFI) opening ranges.
//
// HOW THESE WERE BUILT: the published solver charts from the sources below are
// images behind paywalls, so they are not copied here. Instead each range was
// written by hand to (a) hit the open-raise frequency the sources publish for
// that position and stack depth and (b) respect the boundary hands they state in
// text (e.g. "UTG opens pairs down to 55, suited down to T9s/J9s/Q9s, offsuit
// down to KJo/QJo" at 40bb). They are simplified to pure (always/never) actions.
// Treat them as solver-consistent benchmarks, not exact solver output.
// `benchmarkPct` is the published figure; the app computes the actual % live.

export const SOURCES = {
  thinkgto: {
    title: 'GTO Preflop Charts: MTT and Live Opening Ranges',
    publisher: 'ThinkGTO',
    url: 'https://thinkgto.com/charts',
    date: '2026-07-29',
    notes: 'RFI %: MTT 40bb 8-max chip EV UTG 17.3, LJ 23.6, HJ 28.5, CO 36.9, BTN 52. Live 200bb 9-max UTG 11.3 ... BTN 42.8.',
  },
  bbz40: {
    title: 'Preflop Ranges for Tournament Poker by Position (40bb)',
    publisher: 'BBZ Poker (Jordan Drummond)',
    url: 'https://bbzpoker.com/preflop-strategy-tournament-poker/',
    date: '2026-11-19',
    notes: 'Boundary hands by position at 40bb; RFI % UTG ~17, UTG+1 ~19.4, LJ ~23, HJ ~28, CO ~36, BTN ~51.',
  },
  pwMtt: {
    title: 'MTT Preflop Strategy: GTO Charts & Ranges by Position & Stack Depth',
    publisher: 'Preflop Wizard (Heater LLC)',
    url: 'https://www.preflopwizard.app/blog/mtt-preflop-strategy',
    date: '2026-09',
    notes: 'Text ranges at 100bb with antes, 20/25/15bb shove ranges, RFI % at 30/40/50/100bb.',
  },
  pw6max: {
    title: '6-Max Preflop Charts: GTO Opening Ranges for Cash Games',
    publisher: 'Preflop Wizard (Heater LLC)',
    url: 'https://www.preflopwizard.app/blog/6-max-preflop-charts',
    date: '2026-08',
    notes: '100bb 6-max cash UTG core range in text; RFI % UTG 15-17, HJ 19-22, CO 25-28, BTN 40-45, SB 39-47; 2.5bb opens, SB 3bb.',
  },
  pokerAcademy: {
    title: 'Poker ranges and RFI: how to open from every position',
    publisher: 'Poker Academy (Jan Przysucha)',
    url: 'https://poker.academy/blog/post/poker-ranges-and-rfi',
    date: '2026-09-17',
    notes: 'Solver RFI: 9-max 40bb 1bb ante EP 15.5%, BTN 50.6% (2.3bb). 20bb with vs without ante EP 15.6/13.2, CO 31.2/26.1, BTN 41.5/33.1, SB 84.6/67.7. 6-max 100bb cash BTN 46%.',
  },
  gtoGecko: {
    title: 'GTO Preflop Strategy: Ranges, Sizes, and the Rules That Matter',
    publisher: 'GTO Gecko',
    url: 'https://gtogecko.com/blog/gto-preflop-strategy',
    date: '2026-08-03',
    notes: '100bb 6-max RFI UTG ~18, HJ ~22, CO ~28, BTN ~43, SB ~40-48.',
  },
  gtoWizardLive3x: {
    title: 'How to Adjust Against 3x Opens in Live Poker Tournaments',
    publisher: 'GTO Wizard via PokerNews',
    url: 'https://www.pokernews.com/strategy/how-to-adjust-against-3x-opens-in-live-poker-tournaments-51314.htm',
    date: '2026-05-24',
    notes: 'Live fields open 3x, online 2-2.5x. BB folds 72.6% vs UTG 3x (100bb) vs 37.3% vs 2.1x.',
  },
  gtoWizardShove: {
    title: 'GTO Wizard: When to Open Shove vs. Different Player Profiles',
    publisher: 'GTO Wizard via PokerNews (Barry Carter)',
    url: 'https://www.pokernews.com/strategy/gto-wizard-when-to-open-shove-51945.htm',
    date: '2026-07-20',
    notes: 'BTN 20bb with BB ante opens 42.5%, about a quarter as jams.',
  },
  vipCbet: {
    title: 'Continuation Betting: When to C-Bet, When to Check',
    publisher: 'VIP Grinders (Telma Casaca)',
    url: 'https://www.vip-grinders.com/poker-strategy/continuation-betting/',
    date: '2026-05-28',
    notes: 'Postflop drills. Dry static flops: bet 25-33% pot at high frequency. Wet connected flops: check more, bet 75-100%+ when betting. Out of position, c-bet about half as often as in position.',
  },
  vipRangeAdv: {
    title: 'Range Advantage and Nut Advantage in Poker',
    publisher: 'VIP Grinders (Telma Casaca)',
    url: 'https://www.vip-grinders.com/poker-strategy/range-advantage/',
    date: '2026-05-22',
    notes: 'Postflop drills. Range advantage sets how often you bet; nut advantage sets how big. Dry K-high: c-bet about 76-91% at 33% pot. Monotone: about 30%, small. Paired low boards: often, very small.',
  },
  acevedoMPT: {
    title: 'Modern Poker Theory',
    publisher: 'Michael Acevedo (D&B Poker)',
    url: null,
    date: '2019',
    notes: 'Postflop drills: minimum defense frequency, polarized betting, and bluffing with hands that have no showdown value.',
  },
  peleg: {
    title: 'Uri Peleg on exploitative play (interviews and articles)',
    publisher: 'PokerListings (Oct 2026); Net News Ledger (May 2022); The Poker Zoo podcast ep. 61',
    url: 'https://www.pokerlistings.com/poker-strategies/pro-tips/you-need-to-give-opponents-enough-credit-advice-from-uri-peleg',
    date: '2026-10-09',
    notes: 'Inspiration for Exploit mode: build play around how opponents actually play, node-lock their tendencies to find the best response, soft vs hard exploits, and do not credit opponents with plays you have not seen. His charts and courses are paid and are not used; the opponent types are this app’s own models.',
  },
  selfNash: {
    title: 'Push/fold Nash equilibrium (computed in this app)',
    publisher: 'Holdem Trainer',
    url: null,
    date: null,
    notes: 'Chip-EV Nash, equal stacks, single-caller model, fictitious play. Heads-up 10bb result (SB push 58.4%, BB call 37.3%) matches published HU Nash charts.',
  },
};

const R = (position, range, benchmarkPct, extra = {}) => ({ position, range, benchmarkPct, ...extra });

export const RFI_SPOTS = [
  {
    id: 'mtt-9max-40bb-bbante',
    format: 'MTT', label: 'Tournament · 9-handed · 40bb · BB ante',
    table: 9, depth: 40, ante: 'bb', openSize: '2.3bb (live: 2.5bb)',
    sources: ['bbz40', 'pwMtt', 'thinkgto', 'pokerAcademy'],
    ranges: [
      R('UTG', '55+, A2s+, K9s+, Q9s+, J9s+, T9s, ATo+, KJo+, QJo', 16),
      R('UTG+1', '44+, A2s+, K8s+, Q9s+, J9s+, T9s, 98s, A9o+, KJo+, QJo', 18),
      R('UTG+2', '33+, A2s+, K8s+, Q9s+, J9s+, T9s, 98s, 87s, A9o+, KTo+, QJo', 20),
      R('LJ', '22+, A2s+, K7s+, Q8s+, J8s+, T8s+, 98s, 87s, 76s, A8o+, KTo+, QJo', 23),
      R('HJ', '22+, A2s+, K5s+, Q7s+, J7s+, T7s+, 97s+, 86s+, 76s, 65s, A7o+, KTo+, QTo+, JTo', 28),
      R('CO', '22+, A2s+, K2s+, Q6s+, J6s+, T6s+, 96s+, 86s+, 75s+, 65s, 54s, A5o+, K9o+, Q9o+, J9o+, T9o', 36),
      R('BTN', '22+, A2s+, K2s+, Q2s+, J4s+, T5s+, 95s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o+, K5o+, Q8o+, J8o+, T8o+, 98o', 51),
      R('SB', '22+, A2s+, K2s+, Q6s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A4o+, K9o+, QTo+, JTo', 35,
        { note: 'Solvers mix limps and raises from the SB with a BB ante; this is the raise-or-play range simplified.' }),
    ],
  },
  {
    id: 'mtt-9max-60bb-bbante',
    format: 'MTT', label: 'Tournament · 9-handed · 60bb · BB ante',
    table: 9, depth: 60, ante: 'bb', openSize: '2.2bb (live: 2.5bb)',
    sources: ['pwMtt', 'pokerAcademy', 'thinkgto'],
    benchmarkNote: 'Benchmarks interpolated between published 50bb (Preflop Wizard) and 70bb (Poker Academy) figures.',
    ranges: [
      R('UTG', '66+, A3s+, K9s+, Q9s+, J9s+, T9s, ATo+, KJo+', 15),
      R('UTG+1', '44+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, ATo+, KJo+', 16.5),
      R('UTG+2', '33+, A2s+, K8s+, Q9s+, J9s+, T9s, 98s, 87s, ATo+, KJo+, QJo', 18),
      R('LJ', '22+, A2s+, K7s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, ATo+, KTo+, QJo', 20),
      R('HJ', '22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 97s+, 87s, 76s, 65s, A8o+, KTo+, QTo+, JTo', 25),
      R('CO', '22+, A2s+, K2s+, Q6s+, J7s+, T7s+, 96s+, 86s+, 75s+, 65s, 54s, A7o+, A5o, K9o+, QTo+, JTo', 33),
      R('BTN', '22+, A2s+, K2s+, Q3s+, J5s+, T6s+, 95s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o+, K7o+, Q9o+, J9o+, T8o+, 98o', 48),
      R('SB', '22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A4o+, K9o+, QTo+, JTo', 35,
        { note: 'Simplified; solvers use a large limping range from the SB.' }),
    ],
  },
  {
    id: 'mtt-9max-25bb-bbante',
    format: 'MTT', label: 'Tournament · 9-handed · 25bb · BB ante',
    table: 9, depth: 25, ante: 'bb', openSize: '2bb raise, or all-in',
    sources: ['pwMtt', 'pokerAcademy', 'gtoWizardShove'],
    benchmarkNote: 'Totals match published 20-30bb open frequencies. The raise/jam split is simplified: small pairs and weaker aces jam, strong and playable hands raise.',
    ranges: [
      R('UTG', 'TT+, AQs+, AKo, KTs+, QTs+, JTs, T9s, 99-88, AJs-ATs, AQo-AJo, KQo', 15, { jam: '77-55, A9s-A8s, A5s-A4s' }),
      R('UTG+1', 'TT+, AQs+, AKo, K9s+, Q9s+, J9s+, T9s, 98s, 99-88, AJs-ATs, AQo-AJo, KQo', 16, { jam: '77-44, A9s-A8s, A5s-A2s, ATo' }),
      R('UTG+2', 'TT+, AQs+, AKo, K9s+, Q9s+, J9s+, T9s, 98s, 87s, 99-77, AJs-ATs, AQo-AJo, KQo', 17, { jam: '66-33, A9s-A8s, A5s-A2s, ATo, KJo' }),
      R('LJ', 'TT+, AQs+, AKo, K8s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, 99-77, AJs-ATs, AQo-AJo, KQo', 19, { jam: '66-22, A9s-A7s, A5s-A2s, ATo-A9o, KJo, QJo' }),
      R('HJ', 'TT+, AQs+, AKo, K6s+, Q8s+, J8s+, T8s+, 97s+, 87s, 76s, 65s, 99-77, AJs-ATs, AQo-AJo, KQo, KJo', 23, { jam: '66-22, A9s-A6s, A5s-A2s, ATo-A8o, KTo, QJo' }),
      R('CO', 'TT+, AQs+, AKo, K5s+, Q7s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, 99-77, AJs-ATs, AQo-ATo, KQo, KJo, QJo, JTo', 30, { jam: '66-22, A9s-A2s, A9o-A5o, KTo, QTo' }),
      R('BTN', 'TT+, AQs+, AKo, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, 99-77, AJs-ATs, AQo-ATo, K8o+, Q9o+, J9o+, T9o', 44, { jam: '66-22, A9s-A2s, A9o-A2o' }),
      R('SB', 'TT+, AQs+, AKo, K2s+, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, 99-77, AJs-ATs, AQo-ATo, K9o+, QTo+, JTo', 40, { jam: '66-22, A9s-A2s, A9o-A2o' }),
    ],
  },
  {
    id: 'mtt-9max-100bb-bbante',
    format: 'MTT', label: 'Tournament · 9-handed · 100bb · BB ante (deep / early levels)',
    table: 9, depth: 100, ante: 'bb', openSize: '2.5bb (live: 2.5–3bb)',
    sources: ['pwMtt', 'thinkgto', 'gtoWizardLive3x'],
    ranges: [
      R('UTG', '66+, A3s+, K9s+, QTs+, JTs, T9s, AJo+, KQo', 13),
      R('UTG+1', '55+, A2s+, K9s+, QTs+, JTs, T9s, AJo+, KQo', 14),
      R('UTG+2', '55+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, ATo+, KQo', 16),
      R('LJ', '44+, A2s+, K8s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, ATo+, KJo+', 18),
      R('HJ', '33+, A2s+, K7s+, Q8s+, J8s+, T8s+, 97s+, 87s, 76s, 65s, ATo+, KTo+, QJo', 21),
      R('CO', '22+, A2s+, K4s+, Q6s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A8o+, KTo+, QTo+, JTo', 28),
      R('BTN', '22+, A2s+, K2s+, Q3s+, J5s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, 43s, A2o+, K8o+, Q9o+, J9o+, T9o', 43),
      R('SB', '22+, A2s+, K2s+, Q4s+, J6s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A4o+, K9o+, QTo+, JTo', 35,
        { note: 'Simplified; solvers use a large limping range from the SB.' }),
    ],
  },
  {
    id: 'cash-6max-100bb',
    format: 'Cash', label: 'Cash · 6-max · 100bb · no ante',
    table: 6, depth: 100, ante: 'none', openSize: '2.5bb (SB 3bb)',
    sources: ['pw6max', 'gtoGecko', 'pokerAcademy'],
    ranges: [
      R('UTG', '22+, A2s+, K9s+, QTs+, JTs, T9s, AJo+, KQo', 16),
      R('HJ', '22+, A2s+, K8s+, Q9s+, J9s+, T9s, 98s, 87s, 76s, ATo+, KJo+, QJo', 21),
      R('CO', '22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 75s+, 65s, 54s, A8o+, KTo+, QTo+, JTo', 27),
      R('BTN', '22+, A2s+, K2s+, Q4s+, J7s+, T7s+, 96s+, 85s+, 74s+, 64s+, 53s+, A2o+, K9o+, Q9o+, J9o+, T9o', 43),
      R('SB', '22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 96s+, 86s+, 75s+, 65s, 54s, A4o+, K9o+, Q9o+, J9o+, T9o', 40),
    ],
  },
];
