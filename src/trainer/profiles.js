// Opponent types for Exploit mode.
// Inspired by exploit-first coaches such as Uri Peleg: lock in how an opponent
// actually plays, then find the best response. These profiles are this app's own
// models of common player types, not anyone's published numbers.
export const PROFILES = {
  balanced: {
    label: 'Balanced', short: 'a balanced player',
    bet: null, call: null, // use the default narrowing
    foldTo: { air: 1, weak: 0.85, draw: 0.2, medium: 0.35, strong: 0, nutted: 0 },
  },
  station: {
    label: 'Calling station', short: 'a calling station',
    note: 'Calls too much and rarely bluffs. Bet your good hands bigger and thinner, and stop bluffing.',
    bet: { strong: 1, medium: 0.45, draw: 0.3, weak: 0.04 },
    call: { strong: 0.9, medium: 1, draw: 1, weak: 0.55 },
    foldTo: { air: 0.6, weak: 0.25, draw: 0, medium: 0, strong: 0, nutted: 0 },
  },
  nit: {
    label: 'Nit (over-folder)', short: 'a nit',
    note: 'Folds too much and bets only strong hands. Bluff more, and give their bets lots of credit.',
    bet: { strong: 1, medium: 0.2, draw: 0.25, weak: 0.02 },
    call: { strong: 1, medium: 0.6, draw: 0.5, weak: 0.03 },
    foldTo: { air: 1, weak: 1, draw: 0.7, medium: 0.8, strong: 0.15, nutted: 0 },
  },
  aggro: {
    label: 'Aggressive', short: 'an aggressive player',
    note: 'Bets and bluffs a lot. Call them down lighter, check strong hands to let them bluff, and bluff less.',
    bet: { strong: 1, medium: 0.9, draw: 0.95, weak: 0.75 },
    call: { strong: 0.8, medium: 1, draw: 0.95, weak: 0.35 },
    foldTo: { air: 0.85, weak: 0.55, draw: 0.1, medium: 0.15, strong: 0, nutted: 0 },
  },
};
export const PROFILE_IDS = Object.keys(PROFILES);
