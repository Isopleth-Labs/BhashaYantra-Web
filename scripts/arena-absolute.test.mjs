import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeRaceClock } from '../app/play/race-clock.ts';
import { commitInput, createChallengeSession, metricsPolicy } from '../app/play/typing-engine.ts';
import { advanceRatingPeriod, glickoUpdate, probability, simulateRatings } from './arena-rating-study.mjs';

test('race display clock keeps the lowest-delay recent sample and refreshes stale estimates', () => {
  const first = observeRaceClock([], 1000, 1020, 1110);
  assert.equal(first.preferred.offset, 100);
  const jitter = observeRaceClock(first.samples, 1100, 1930, 1100);
  assert.equal(jitter.preferred.roundTrip, 20);
  assert.equal(jitter.preferred.offset, 100);
  const stale = observeRaceClock(jitter.samples, 17300, 17350, 17420);
  assert.equal(stale.samples.length, 1);
  assert.equal(stale.preferred.offset, 95);
  assert.equal(observeRaceClock(stale.samples, 2, 1, 3).preferred, undefined);
});

test('offline Glicko reproduces the published worked rating and deviation and Elo predicts a 10:1 odds span', () => {
  const after = glickoUpdate({ rating:1500, rd:200 }, [
    { opponent:{rating:1400,rd:30}, outcome:1 },
    { opponent:{rating:1550,rd:100}, outcome:0 },
    { opponent:{rating:1700,rd:300}, outcome:0 },
  ]);
  assert.ok(Math.abs(after.rating - 1464) < .2);
  assert.ok(Math.abs(after.rd - 151.4) < .1);
  assert.ok(Math.abs(probability(1900,1500) - 10 / 11) < 1e-9);
  assert.equal(advanceRatingPeriod({rating:1500,rd:350},100).rd,350);
  assert.ok(advanceRatingPeriod(after,8).rd > after.rd);
  const simulation = simulateRatings(701);
  assert.ok(simulation.count > 2000);
  assert.deepEqual(simulation,simulateRatings(701));
  assert.ok(Object.values(simulation.brier).every(value => value > 0 && value < 1));
});

const cases = [
  ['en-Latn','a\u0301','b'], ['hi-Deva','क्षि','क'], ['bn-Beng','ক্ষি','ক'],
  ['gu-Gujr','ક્ષિ','ક'], ['pa-Guru','ਕਿ','ਕ'], ['or-Orya','କ୍ଷି','କ'],
  ['ta-Taml','கி','க'], ['te-Telu','క్షి','క'], ['kn-Knda','ಕ್ಷಿ','ಕ',['ಕ್','ಷಿ']],
  ['ml-Mlym','ക്ഷി','ക'], ['sat-Olck','ᱚ','ᱛ'], ['ur-Arab','بِ','ث'],
];
for (const [pack, first, next, prefix] of cases) {
  test(pack + ' NFC grapheme scoring survives wrong input and replacement', () => {
    const spec = { pack, direction:pack==='ur-Arab'?'rtl':'ltr', kind:'transcription', title:'Fixture',
      corpus:'unicode-review', category:'fixture', contentVersion:'1', count:1, seed:0,
      scoring:metricsPolicy, competitive:false, layout:'system' };
    const ready = createChallengeSession(spec, first + next);
    const expected = first.normalize('NFC');
    const expectedGroups = [...(prefix ?? [expected]), next];
    assert.deepEqual(ready.promptGraphemes,expectedGroups);
    const wrong = commitInput(ready,'!',101);
    const corrected = commitInput(wrong,first.normalize('NFD'),126);
    const done = commitInput(corrected,first.normalize('NFD') + next,160);
    assert.equal(done.result?.characters.correct,expectedGroups.length);
    assert.equal(done.result?.characters.incorrect,0);
  });
}
