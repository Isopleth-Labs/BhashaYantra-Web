export type RaceClockSample = Readonly<{ received: number; roundTrip: number; offset: number }>;

const sampleLifeMs = 15_000;
const sampleLimit = 8;
const maxRoundTripMs = 3000;

export function readRaceClock() {
  return performance.timeOrigin + performance.now();
}

export function observeRaceClock(
  samples: readonly RaceClockSample[],
  started: number,
  received: number,
  serverNow: number,
): { samples: readonly RaceClockSample[]; preferred: RaceClockSample | undefined } {
  const roundTrip = received - started;
  if (![started, received, serverNow, roundTrip].every(Number.isFinite) || roundTrip < 0) {
    return { samples, preferred: undefined };
  }

  const current = samples.filter(sample => sample.received <= received && received - sample.received <= sampleLifeMs);
  if (roundTrip <= maxRoundTripMs || !current.length) {
    current.push({ received, roundTrip, offset: serverNow - (started + roundTrip / 2) });
  }
  const recent = current.slice(-sampleLimit);
  const preferred = recent.reduce<RaceClockSample | undefined>((best, sample) =>
    !best || sample.roundTrip <= best.roundTrip ? sample : best, undefined);
  return { samples: recent, preferred };
}
