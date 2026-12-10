// Independent Chip Model (Malmuth-Harville): converts stacks to prize equity.
// stacks: number[]; payouts: number[] (1st, 2nd, ...). Returns $EV per player.
export function icm(stacks, payouts) {
  const n = stacks.length;
  const places = Math.min(payouts.length, n);
  const ev = new Array(n).fill(0);

  // Probability-weighted recursion over who finishes in each place.
  function recurse(remainingMask, place, prob) {
    if (place >= places || prob === 0) return;
    let total = 0;
    for (let i = 0; i < n; i++) if (remainingMask & (1 << i)) total += stacks[i];
    if (total <= 0) return;
    for (let i = 0; i < n; i++) {
      if (!(remainingMask & (1 << i)) || stacks[i] <= 0) continue;
      const p = prob * (stacks[i] / total);
      ev[i] += p * payouts[place];
      recurse(remainingMask & ~(1 << i), place + 1, p);
    }
  }
  recurse((1 << n) - 1, 0, 1);
  return ev;
}
