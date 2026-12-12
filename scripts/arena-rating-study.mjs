import { pathToFileURL } from 'node:url';

const q = Math.log(10) / 400;
const varianceAllowance = 25;
const initial = Object.freeze({ rating: 1500, rd: 350 });
const weight = rd => 1 / Math.sqrt(1 + 3 * (q * rd / Math.PI) ** 2);
export const probability = (a, b, opponentWeight = 1) => 1 / (1 + 10 ** ((b - a) * opponentWeight / 400));

export function glickoUpdate(player, matches) {
  if (!matches.length) return player;
  let precision = 1 / player.rd ** 2;
  let difference = 0;
  for (const { opponent, outcome } of matches) {
    const g = weight(opponent.rd);
    const expected = probability(player.rating, opponent.rating, g);
    precision += (q * g) ** 2 * expected * (1 - expected);
    difference += g * (outcome - expected);
  }
  return { rating: player.rating + q * difference / precision, rd: Math.sqrt(1 / precision) };
}

export function advanceRatingPeriod(player, periods = 1) {
  return { rating: player.rating, rd: Math.min(350, Math.hypot(player.rd, varianceAllowance * Math.sqrt(periods))) };
}

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function simulateRatings(seed) {
  const draw = rng(seed);
  const size = 32;
  const skill = Array.from({ length: size }, () => 1200 + 600 * draw());
  const glicko = Array.from({ length: size }, () => initial);
  const elo = Array(size).fill(1500);
  let count = 0;
  const errors = { elo: 0, glicko: 0 };
  const logLoss = { elo: 0, glicko: 0 };
  for (let period = 0; period < 48; period++) {
    const participants = Array.from({ length: period < 12 ? size - 8 : size }, (_, i) => i)
      .filter(i => !(period >= 24 && period < 32 && i < 8));
    if (period === 24) for (const id of [12, 15, 19]) skill[id] += 150;
    const prior = glicko.map(player => advanceRatingPeriod(player));
    const matches = Array.from({ length: size }, () => []);
    for (let run = 0; run < 4; run++) {
      const order = [...participants];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(draw() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      for (let i = 1; i < order.length; i += 2) {
        const a = order[i - 1], b = order[i];
        const outcome = Number(draw() < probability(skill[a], skill[b]));
        const ep = probability(elo[a], elo[b]);
        const gp = probability(prior[a].rating, prior[b].rating, weight(Math.hypot(prior[a].rd, prior[b].rd)));
        errors.elo += (outcome - ep) ** 2;
        errors.glicko += (outcome - gp) ** 2;
        logLoss.elo -= Math.log(outcome === 1 ? ep : 1 - ep);
        logLoss.glicko -= Math.log(outcome === 1 ? gp : 1 - gp);
        ++count;
        elo[a] += 24 * (outcome - ep);
        elo[b] -= 24 * (outcome - ep);
        matches[a].push({ opponent: prior[b], outcome });
        matches[b].push({ opponent: prior[a], outcome: 1 - outcome });
      }
    }
    for (let i = 0; i < size; i++) glicko[i] = glickoUpdate(prior[i], matches[i]);
  }
  return { seed, count, brier: { elo: errors.elo / count, glicko: errors.glicko / count },
    meanLogLoss: { elo: logLoss.elo / count, glicko: logLoss.glicko / count } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify([31, 701, 5107, 8593].map(simulateRatings), null, 2));
}
