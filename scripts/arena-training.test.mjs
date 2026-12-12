import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

async function typescriptModule(name) {
  const file = new URL('../app/play/training/' + name + '.ts', import.meta.url);
  const source = await readFile(file, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
}
const [{ grammarItems, grammarVerdict, transferItems }, science, review, keyboard] = await Promise.all(
  ['grammar','science','review','keyboard-tasks'].map(typescriptModule));
const byId = new Map(grammarItems.map(item => [item.id, item]));

test('a closed item accepts contextual alternatives and rejects unrelated forms', () => {
  assert.equal(byId.size, grammarItems.length);
  const passive = byId.get('en-passive');
  for (const answer of [' THE PARCEL  WAS SEALED. ', 'The parcel was sealed by Mira'])
    assert.equal(grammarVerdict(passive, answer), 'correct');
  assert.equal(grammarVerdict(passive, 'Mira seals the parcel'), 'different');
  for (const answer of ['करें','कीजिए।']) assert.equal(grammarVerdict(byId.get('hi-polite'), answer),'correct');
  for (const item of grammarItems.filter(row => !row.selfReview)) {
    assert.ok(item.answers.length && item.explanation && item.passage);
    assert.equal(grammarVerdict(item, '   '), 'different');
    for (const variant of item.answers) assert.equal(grammarVerdict(item, variant.normalize('NFD')), 'correct');
    if (item.choices) assert.ok(item.choices.some(choice => item.answers.includes(choice)));
  }
});

test('open-ended sentence construction stays outside automatic pass/fail', () => {
  for (const item of grammarItems.filter(row => row.selfReview)) {
    assert.equal(grammarVerdict(item, 'an unanticipated construction'), 'self-review');
    assert.equal(grammarVerdict(item, item.answers[0]), 'self-review');
  }
});

test('punctuation exercises check the marks that are being taught', () => {
  assert.equal(grammarVerdict(byId.get('en-semicolon'), 'The pump stopped, the tank was empty.'), 'different');
  assert.equal(grammarVerdict(byId.get('en-semicolon'), 'The pump stopped; the tank was empty.'), 'correct');
  assert.equal(grammarVerdict(byId.get('hi-punctuation'), 'आप कब आए।'), 'different');
  assert.equal(grammarVerdict(byId.get('hi-punctuation'), 'आप कब आए?'), 'correct');
});

test('transfer questions have alternate passages and stay out of scheduled grammar review', () => {
  for (const language of ['english','hindi']) {
    const items = transferItems.filter(item => item.language === language);
    assert.equal(items.length,2);
    for (const item of items) {
      assert.equal(byId.has(item.id),false);
      assert.equal(grammarItems.some(entry => entry.passage === item.passage),false);
      assert.equal(grammarVerdict(item,item.answers[0]),'correct');
      assert.equal(grammarVerdict(item,'untested answer'),'different');
    }
  }
});

test('generated problems agree with independent integer fixtures in every family', () => {
  const expected = [
    ['Percentage',2,3,'records'], ['Arithmetic mean',2,3,'unitless'],
    ['Constant speed',2,3,'m/s'], ['Ohm’s law',4,9,'V'], ['Work',4,9,'J'],
    ['Wavelength',2,3,'m'], ['Solution concentration',2,3,'g/L'],
    ['Median',2,3,'unitless'], ['Pressure',2,3,'Pa'], ['Density',2,3,'kg/m³'],
    ['Probability',.25,.375,'probability from 0 to 1'], ['Sample variance',4,9,'unitless'],
    ['Molar concentration',.5,.75,'mol/L'], ['Binary search',2,3,'inspections'], ['Tabular storage',8,18,'B'],
    ['Parallel resistance',2,3,'Ω'], ['Conditional probability',.25,.375,'probability from 0 to 1'], ['Hexadecimal conversion',42,58,'decimal integer'],
  ];
  assert.equal(expected.length, science.problemTopics.length);
  for (const [topic, first, second, unit] of expected) {
    for (const [seed,answer] of [[0,first],[1,second]]) {
      const problem = science.makeProblem(topic, seed);
      assert.deepEqual(problem, science.makeProblem(topic, seed));
      assert.equal(problem.expected, answer);
      assert.equal(problem.unit, unit);
    }
  }
  for (const s of ['2', '+02.000', '2e0', '२.००']) assert.equal(science.parseNumericalAnswer(s),2);
  for (const s of ['','   ','Infinity','0x2','2+0','2 m/s','2e999']) assert.equal(science.parseNumericalAnswer(s),null);
});

test('every notation example has a keyboard-friendly ASCII form and preserves exact spacing', () => {
  const all = Object.values(science.notationSets).flat();
  for (const entry of all) {
    assert.match(entry.plain, /^[\x20-\x7E\n]+$/u);
    if (entry.unicode) assert.equal(entry.unicode.normalize('NFC'), entry.unicode);
  }
  assert.deepEqual(JSON.parse(all.find(item => item.title === 'JSON').plain), {unit:'s', values:[2,3,5]});
  assert.ok(all.find(item => item.title === 'Python').plain.includes('\n    print'));
  assert.equal(all.find(item => item.title === 'Derivative').latex, '\\frac{d}{dx}x^3 = 3x^2');
  const molecules = [2,2,1,2]; // H2 and O2 on the left, H2O on the right.
  assert.equal(molecules[0] * molecules[1], molecules[3] * 2);
  assert.equal(molecules[2] * 2, molecules[3]);
});

test('recall estimates track uncertainty, spacing and delayed outcomes for one item', () => {
  assert.equal(review.posterior(undefined).mean, .5);
  const initial = review.observeRecall('a', undefined, true, 0);
  assert.equal(review.posterior(initial).mean, 2/3);
  assert.ok(review.posterior(initial).sd < review.posterior(undefined).sd);
  const second = review.observeRecall('a', initial, false, review.day);
  assert.equal(second.delayedAttempts, 1);
  assert.equal(second.delayedCorrect, 0);
  assert.equal(second.dueAt, review.day + 600000);
  const third = review.observeRecall('a',second,true,3 * review.day);
  assert.equal(third.delayedCorrect,1);
  assert.equal(third.streak,1);
  assert.ok(review.validRecord(third));
  assert.equal(review.validRecord({...third,correct:third.attempts+1}),false);
  assert.equal(review.validRecord({...third,id:123}),false);
  assert.equal(review.validRecord({...third,lastAt:Infinity}),false);
  assert.equal(review.observeRecall('a',third,false,0).lastAt,third.lastAt);
});

test('recommendations rotate, introduce unseen items and revisit due items', () => {
  const record = review.observeRecall('en-a',undefined,false,0);
  const ids = ['en-a','en-b','en-c'];
  assert.equal(review.chooseReview(ids,[record],null,record.dueAt).id,'en-a');
  assert.equal(review.chooseReview(ids,[record],'en-a',record.dueAt).id,'en-b');
  const seen = review.observeRecall('en-a',review.observeRecall('en-a',record,false,10),false,20);
  assert.equal(review.chooseReview(ids,[seen],null,review.day).reason,'First exposure');
  assert.equal(review.chooseReview(ids,[review.observeRecall('hi-a',undefined,true,0)],null,0).id,'en-a');
  assert.equal(review.chooseReview(['en-a'],[record],'en-a',0).id,'en-a');
});

test('keyboard tasks check observed editing actions and final editor state together', () => {
  const tasks = new Map(keyboard.keyboardTasks.map(task=>[task.id,task]));
  const correct = tasks.get('correct');
  const completedText = {...keyboard.newEvidence('The door is open.')};
  assert.equal(keyboard.taskComplete(correct,completedText),false);
  assert.equal(keyboard.taskComplete(correct,{...completedText,corrected:true}),true);
  const select = tasks.get('select');
  const selected = {...keyboard.newEvidence(select.initial), start:9, end:14, shiftArrow:true};
  assert.equal(keyboard.taskComplete(select,selected),true);
  assert.equal(keyboard.taskComplete(select,{...selected,shiftArrow:false}),false);
  assert.equal(keyboard.taskComplete(tasks.get('numpad'), {...keyboard.newEvidence('2048'),padDigits:''}),false);
  assert.equal(keyboard.taskComplete(tasks.get('numpad'), {...keyboard.newEvidence('2048'),padDigits:'2048'}),true);
  assert.equal(keyboard.taskComplete(tasks.get('undo'), {...keyboard.newEvidence('Draft'),undo:true,edits:0}),false);
  assert.equal(keyboard.simulatedKeys.filter(key=>/^F\d+$/.test(key)).length,12);
});


test('transition drills cycle known sequences and allow correction before completion', () => {
  for (const kind of Object.keys(keyboard.transitionDrills)) {
    const first = keyboard.transitionSequence(kind,0);
    const count = keyboard.transitionDrills[kind].sequences.length;
    assert.equal(keyboard.transitionSequence(kind,count),first);
    assert.notEqual(keyboard.transitionSequence(kind,1),first);
  }
  assert.deepEqual(keyboard.transitionProgress('tha','the'),{correct:2,complete:false,mismatch:true});
  assert.deepEqual(keyboard.transitionProgress('th','the'),{correct:2,complete:false,mismatch:false});
  assert.deepEqual(keyboard.transitionProgress('the','the'),{correct:3,complete:true,mismatch:false});
  assert.deepEqual(keyboard.transitionProgress('thee','the'),{correct:3,complete:false,mismatch:true});
  assert.equal(keyboard.qwertyFinger('F'),'Left index finger');
  assert.equal(keyboard.qwertyFinger('j'),'Right index finger');
  assert.equal(keyboard.qwertyFinger('!'),undefined);
});


test('advanced grammar has explicit linguistic contrast and accepts open constructions as self-review', () => {
  const markedObject = byId.get('hi-with-marked-object');
  assert.equal(grammarVerdict(markedObject, 'पढ़ा'), 'correct');
  assert.equal(grammarVerdict(markedObject, 'पढ़ीं'), 'different');
  assert.equal(grammarVerdict(byId.get('hi-oblique-plural'), 'लड़कों'.normalize('NFD')), 'correct');
  assert.equal(grammarVerdict(byId.get('en-compound-plural'), 'editor-in-chiefs'), 'different');
  assert.equal(grammarVerdict(byId.get('en-compound-plural'), 'editors-in-chief'), 'correct');
  assert.equal(grammarVerdict(byId.get('en-ambiguous'), 'The researcher wore gloves while marking the graph.'), 'self-review');
});

test('number row and multi-step native editor evidence are checked in sequence', () => {
  const tasks = new Map(keyboard.keyboardTasks.map(task => [task.id, task]));
  assert.equal(keyboard.taskComplete(tasks.get('digit-row'), {...keyboard.newEvidence('2048'),padDigits:'2048'}), false);
  assert.equal(keyboard.taskComplete(tasks.get('digit-row'), {...keyboard.newEvidence('2048'),rowDigits:'2048'}), true);
  const task = tasks.get('edit-restore');
  const seen = {...keyboard.newEvidence(task.initial), shiftArrow:true, selectedPhrase:true};
  keyboard.observeEditorEdit(task, seen, 'historyRedo', 'Status: ready.');
  assert.equal(seen.restorePhase,0);
  keyboard.observeEditorEdit(task, seen, 'insertText', 'Status: ready.');
  assert.equal(seen.restorePhase,1);
  keyboard.observeEditorEdit(task, seen, 'historyUndo', task.initial);
  assert.equal(seen.restorePhase,2);
  keyboard.observeEditorEdit(task, seen, 'historyRedo', 'Status: ready.');
  assert.equal(keyboard.taskComplete(task, {...seen,text:'Status: ready.'}),true);
  assert.equal(keyboard.taskComplete(task, {...seen,text:task.initial}),false);
});

test('Hindi keyboard targets keep clusters intact and accept admissible partial graphemes', () => {
  assert.deepEqual(keyboard.transitionSymbols('प्रश्न'), ['प्र', 'श्न']);
  assert.deepEqual(keyboard.transitionProgress('क्','क्ष'), {correct:0,complete:false,mismatch:false});
  assert.deepEqual(keyboard.transitionProgress('क्ष','क्ष'), {correct:1,complete:true,mismatch:false});
  assert.deepEqual(keyboard.transitionProgress('त्र','क्ष'), {correct:0,complete:false,mismatch:true});
});

test('rolling estimates support legacy records and spread first exposures across topics', () => {
  const first = review.observeRecall('a',undefined,true,0);
  assert.equal(first.recentAccuracy,.625);
  const wrong = review.observeRecall('a',first,false,1);
  assert.equal(wrong.recentAccuracy,.46875);
  assert.equal(review.posterior(wrong).mean,.5);
  const legacy = {...first};
  delete legacy.recentAccuracy;
  assert.ok(review.validRecord(legacy));
  assert.equal(review.observeRecall('a',legacy,false,1).recentAccuracy,.75);
  assert.equal(review.validRecord({...first,recentAccuracy:1.5}),false);
  const topics = new Map([['a','Spelling'],['b','Spelling'],['c','Agreement']]);
  assert.equal(review.chooseReview(['a','b','c'],[first],'a',1,topics).id,'c');
  assert.equal(review.chooseReview(['a','b','c'],[first],'a',1).id,'b');
});


test('keyboard evidence keeps forward deletion and input scopes distinct', () => {
  const task = keyboard.keyboardTasks.find(item => item.id === 'delete-forward');
  const evidence = keyboard.newEvidence(task.initial);
  evidence.start = evidence.end = 8;
  keyboard.observeEditorEdit(task, evidence, 'deleteContentBackward', 'Meet at gate B.');
  evidence.text = 'Meet at gate B.';
  assert.equal(keyboard.taskComplete(task, evidence), false);
  evidence.text = task.initial;
  keyboard.observeEditorEdit(task, evidence, 'deleteContentForward', 'Meet at gate B.');
  evidence.text = 'Meet at gate B.';
  assert.equal(keyboard.taskComplete(task, evidence), true);
  const keys = keyboard.transitionReviewIds('hindi-transitions', 'inscript');
  assert.ok(keys.length > 0);
  assert.ok(keys.every(id => !keyboard.transitionReviewIds('hindi-transitions', 'phonetic').includes(id)));
});
