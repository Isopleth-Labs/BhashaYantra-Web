import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import * as wordEditing from '../app/play/word-editing.ts';

const [componentSource, modelSource] = await Promise.all([
  readFile(new URL('../app/play/focus-workspace.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../app/play/preview-model.ts', import.meta.url), 'utf8'),
]);
const compile = source => ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;
const componentJs = compile(componentSource);
const model = {};
vm.runInNewContext(compile(modelSource), { exports: model, Intl }, { timeout: 1000 });
const playModules = new Map([['./preview-model', model], ['./word-editing.ts', wordEditing]]);
for (const name of ['typing-engine', 'practice-score', 'practice-passages']) {
  const exports = {};
  const source = await readFile(new URL('../app/play/' + name + '.ts', import.meta.url), 'utf8');
  vm.runInNewContext(compile(source), {
    exports, Intl,
    require(moduleName) {
      assert.ok(playModules.has(moduleName), 'Missing test module ' + moduleName);
      return playModules.get(moduleName);
    },
  }, { timeout: 1000 });
  playModules.set('./' + name, exports);
}

function nodes(root) {
  if (!root || typeof root !== 'object') return [];
  if (Array.isArray(root)) return root.flatMap(nodes);
  if (typeof root.type === 'function') return nodes(root.type(root.props));
  return [root, ...[root.props?.children].flat(Infinity).flatMap(nodes)];
}

// This exercises actual component handlers across batched renders and keyed DOM
// replacement. Geometry is synthetic; native IME ordering, CSS layout and device
// behavior remain browser QA responsibilities.
function harness({ finePointer = true } = {}) {
  const slots = [];
  let cursor = 0;
  let dirty = true;
  let tree;
  let input;
  let inputKey;
  let layoutEffects = [];
  let effects = [];
  let now = 0;
  let intervalId = 0;
  const intervals = new Map();
  let frameId = 0;
  const frames = new Map();
  const viewport = {
    scrollTop: 0,
    clientHeight: 120,
    querySelector() {
      const index = characters().findIndex(node => node.props['data-caret'] === true);
      if (index < 0) return null;
      return { offsetTop: 7 + Math.floor(Math.max(0, index) / 24) * 40, offsetHeight: 30 };
    },
  };
  const changed = (previous, next) => !previous || previous.length !== next.length
    || previous.some((value, index) => !Object.is(value, next[index]));
  function slot(kind, initialize) {
    const index = cursor++;
    if (!slots[index]) slots[index] = { kind, ...initialize(index) };
    assert.equal(slots[index].kind, kind, 'hook order must remain stable');
    return slots[index];
  }
  function effect(callback, dependencies, queue, kind) {
    const record = slot(kind, () => ({}));
    if (changed(record.dependencies, dependencies)) {
      record.dependencies = [...dependencies];
      queue.push(() => {
        record.cleanup?.();
        record.cleanup = callback();
      });
    }
  }
  const react = {
    memo(render) { return render; },
    useState(initial) {
      const record = slot('state', () => ({ value: initial }));
      record.set ??= next => {
        const value = typeof next === 'function' ? next(record.value) : next;
        if (!Object.is(record.value, value)) { record.value = value; dirty = true; }
      };
      return [record.value, record.set];
    },
    useRef(initial) { return slot('ref', () => ({ ref: { current: initial } })).ref; },
    useId() { return slot('id', index => ({ value: `fixture-${index}` })).value; },
    useMemo(callback, dependencies) {
      const record = slot('memo', () => ({}));
      if (changed(record.dependencies, dependencies)) {
        record.dependencies = [...dependencies];
        record.value = callback();
      }
      return record.value;
    },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    useLayoutEffect(callback, dependencies) { effect(callback, dependencies, layoutEffects, 'layout'); },
    useEffect(callback, dependencies) { effect(callback, dependencies, effects, 'effect'); },
  };
  const jsx = (type, props, key) => ({ type, props, key });
  const styles = new Proxy({}, { get: (_, name) => String(name) });
  const exports = {};
  vm.runInNewContext(componentJs, {
    exports, Intl,
    window: {
      matchMedia: () => ({ matches: finePointer }),
      setInterval(callback) {
        intervals.set(++intervalId, callback);
        return intervalId;
      },
      clearInterval(id) { intervals.delete(id); },
      requestAnimationFrame(callback) {
        frames.set(++frameId, callback);
        return frameId;
      },
      cancelAnimationFrame(id) { frames.delete(id); },
    },
    document: { addEventListener() {}, removeEventListener() {} },
    performance: { now: () => now },
    require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (playModules.has(name)) return playModules.get(name);
      if (name === './focus-workspace.module.css') return { __esModule: true, default: styles };
      if (name === '@phosphor-icons/react') return {
        ArrowCounterClockwise: 'restart-icon', ArrowLeft: 'back-icon', Keyboard: 'keyboard-icon',
      };
      if (name === 'next/link') return { __esModule: true, default: 'link' };
      if (name === '../home/brand') return { Brand: 'brand' };
      throw new Error(`Unexpected component import: ${name}`);
    },
  }, { timeout: 1000 });

  function createInput(props) {
    return {
      props,
      value: '', selectionStart: 0, selectionEnd: 0, selectionDirection: 'none', focusCalls: 0,
      focus() { this.focusCalls++; this.props.onFocus({ currentTarget: this }); },
      setSelectionRange(start, end, direction = 'none') {
        this.selectionStart = start;
        this.selectionEnd = end;
        this.selectionDirection = direction;
      },
    };
  }
  function flush() {
    for (let pass = 0; dirty && pass < 20; pass++) {
      dirty = false;
      cursor = 0;
      layoutEffects = [];
      effects = [];
      tree = exports.FocusWorkspace();
      const textarea = nodes(tree).find(node => node.type === 'textarea');
      if (!input || textarea.key !== inputKey) {
        if (input) input.props.ref.current = null;
        input = createInput(textarea.props);
        inputKey = textarea.key;
      } else input.props = textarea.props;
      textarea.props.ref.current = input;
      nodes(tree).find(node => node.props?.className === 'wordViewport').props.ref.current = viewport;
      layoutEffects.forEach(callback => callback());
      effects.forEach(callback => callback());
    }
    for (const [id, callback] of frames) {
      frames.delete(id);
      callback(now);
    }
    assert.equal(dirty, false, 'component must settle within bounded render passes');
  }
  function characters() { return nodes(tree).filter(node => node.props?.className === 'character'); }
  function button(label) {
    return nodes(tree).find(node => node.type === 'button'
      && (node.props['aria-label'] === label || node.props.children === label));
  }
  function dispatch(handler, target = input, event = {}) {
    target.props[handler]({ ...event, currentTarget: target });
    flush();
  }
  function change(text, start = text.length, end = start, direction = 'none', event = {}) {
    input.value = text;
    input.setSelectionRange(start, end, direction);
    dispatch('onChange', input, event);
  }
  function select(start, end = start, direction = 'none') {
    input.setSelectionRange(start, end, direction);
    dispatch('onSelect');
  }
  function click(label) { button(label).props.onClick(); flush(); }
  function pointer(buttonNumber = 0) {
    let prevented = false;
    input.props.onPointerDown({
      currentTarget: input, button: buttonNumber, preventDefault() { prevented = true; },
    });
    flush();
    return prevented;
  }
  flush();
  return {
    flush, characters, button, dispatch, change, select, click, pointer, viewport,
    choosePassage(id) {
      nodes(tree).find(node => node.type === 'select').props.onChange({ currentTarget: { value: id } });
      flush();
    },
    text: () => nodes(tree).flatMap(node => [node.props?.children].flat(Infinity))
      .filter(value => typeof value === 'string' || typeof value === 'number').join(' ').replace(/\s+/g, ' '),
    setTime(value) { now = value; },
    tick() { for (const callback of [...intervals.values()]) callback(); flush(); },
    callback() { return [...intervals.values()][0]; },
    get input() { return input; },
    get key() { return inputKey; },
    get prompt() { return characters().map(node => node.props.children).join(''); },
    get caret() { return characters().findIndex(node => node.props['data-caret'] === true); },
    get selected() {
      return characters().flatMap((node, index) => node.props['data-selected'] ? [index] : []);
    },
    get status() { return nodes(tree).find(node => node.props?.role === 'status').props.children; },
  };
}

test('intermediate composition changes and selections stay uncommitted until composition end', () => {
  const h = harness();
  h.dispatch('onCompositionStart');
  h.change('क');
  h.select(0, 1, 'forward');
  assert.ok(h.characters().every(node => node.props['data-state'] === 'pending'));
  assert.equal(h.caret, 0);
  assert.deepEqual(h.selected, []);
  h.change('कि');
  h.dispatch('onCompositionEnd');
  assert.equal(h.characters()[0].props['data-state'], 'incorrect');
  assert.equal(h.characters()[1].props['data-state'], 'pending');
  assert.equal(h.caret, 1, 'one committed grapheme, not two UTF-16 units');
  h.dispatch('onChange');
  assert.equal(h.caret, 1, 'the final input event does not duplicate the committed buffer');
});

test('restart rejects late old composition events before and after keyed input replacement', () => {
  const h = harness();
  const oldInput = h.input;
  const oldKey = h.key;
  h.dispatch('onCompositionStart');
  h.change('क');
  h.button('Restart practice').props.onClick();
  oldInput.value = 'क्ष';
  oldInput.setSelectionRange(3, 3);
  oldInput.props.onCompositionEnd({ currentTarget: oldInput });
  oldInput.props.onChange({ currentTarget: oldInput });
  oldInput.props.onSelect({ currentTarget: oldInput });
  h.flush();
  assert.notEqual(h.key, oldKey);
  assert.notEqual(h.input, oldInput);
  assert.equal(h.input.value, '');
  assert.equal(h.caret, 0);
  assert.ok(h.characters().every(node => node.props['data-state'] === 'pending'));
  h.dispatch('onCompositionEnd', oldInput);
  h.dispatch('onChange', oldInput);
  h.dispatch('onSelect', oldInput);
  assert.equal(h.input.value, '');
  assert.equal(h.caret, 0);
  assert.ok(h.characters().every(node => node.props['data-state'] === 'pending'));
});

test('stale composition end cannot unlock a composition in the new input', () => {
  const h = harness();
  const oldInput = h.input;
  h.click('Restart practice');
  h.dispatch('onCompositionStart');
  h.change('क');
  h.dispatch('onCompositionEnd', oldInput);
  h.change('कि');
  assert.ok(h.characters().every(node => node.props['data-state'] === 'pending'));
  h.dispatch('onCompositionEnd');
  assert.equal(h.caret, 1);
  assert.equal(h.characters()[0].props['data-state'], 'incorrect');
});

test('forward and backward selections paint the same range and their active caret endpoint', () => {
  const h = harness();
  h.change(h.prompt.slice(0, 8), 2, 5, 'forward');
  assert.deepEqual(h.selected, [2, 3, 4]);
  assert.equal(h.caret, 5);
  h.select(2, 5, 'backward');
  assert.deepEqual(h.selected, [2, 3, 4]);
  assert.equal(h.caret, 2);
  h.select(4);
  assert.deepEqual(h.selected, []);
  assert.equal(h.caret, 4);
});

test('selection feedback maps committed Unicode offsets to visual graphemes', () => {
  const h = harness();
  h.change('किa', 0, 2, 'forward');
  assert.deepEqual(h.selected, [0]);
  assert.equal(h.caret, 1);
  h.select(0, 2, 'backward');
  assert.equal(h.caret, 0);
});

test('returning the caret to the first grapheme scrolls to the top including line inset', () => {
  const h = harness();
  h.click(100);
  h.change(h.prompt.slice(0, 156));
  assert.ok(h.viewport.scrollTop > 0);
  h.select(0);
  assert.equal(h.caret, 0);
  assert.equal(h.viewport.scrollTop, 0);
});

test('restart and count changes remount an empty input, clear selection and reset prompt scroll', () => {
  const h = harness();
  const firstPrompt = h.prompt;
  const firstKey = h.key;
  h.change(firstPrompt.slice(0, 12), 2, 5, 'forward');
  h.viewport.scrollTop = 200;
  h.click('Restart practice');
  assert.notEqual(h.key, firstKey);
  assert.notEqual(h.prompt, firstPrompt);
  assert.equal(h.input.value, '');
  assert.deepEqual(h.selected, []);
  assert.equal(h.caret, 0);
  assert.equal(h.viewport.scrollTop, 0);
  assert.ok(h.input.focusCalls > 0);
  const restartKey = h.key;
  h.change('old buffer');
  h.click(100);
  assert.notEqual(h.key, restartKey);
  assert.equal(h.prompt.split(' ').length, 100);
  assert.equal(h.input.value, '');
  assert.equal(h.button(100).props['aria-pressed'], true);
  assert.equal(h.button(25).props['aria-pressed'], false);
  assert.ok(h.characters().every(node => node.props['data-state'] === 'pending'));
});

test('default prompt pointer entry resumes at the end rather than mapping visual line coordinates', () => {
  const h = harness();
  h.change('the way', 1);
  assert.equal(h.pointer(), true);
  assert.equal(h.input.selectionStart, 7);
  assert.equal(h.input.selectionEnd, 7);
  assert.equal(h.caret, 7);
  h.select(2);
  assert.equal(h.pointer(2), false, 'secondary clicks keep their native behavior');
  assert.equal(h.input.selectionStart, 2);
});

test('visible native editor preserves input identity, text and mouse selection behavior', () => {
  const h = harness();
  h.change('the way', 2, 5, 'forward');
  const input = h.input;
  const key = h.key;
  h.click('Show input');
  assert.equal(h.input, input);
  assert.equal(h.key, key);
  assert.equal(h.input.value, 'the way');
  assert.equal(h.button('Hide input').props['aria-pressed'], true);
  assert.equal(h.pointer(), false, 'native editor pointer behavior is not prevented');
  assert.equal(h.input.selectionStart, 2);
  assert.equal(h.input.selectionEnd, 5);
  assert.deepEqual(h.selected, [2, 3, 4]);
  h.change('the day', 4);
  h.click('Hide input');
  assert.equal(h.input, input);
  assert.equal(h.input.value, 'the day');
  assert.equal(h.pointer(), true);
  assert.equal(h.input.selectionStart, 7);
});

test('coarse-pointer entry leaves the keyboard closed until intentional focus or restart', () => {
  const h = harness({ finePointer: false });
  assert.equal(h.input.focusCalls, 0);
  assert.equal(h.caret, -1);
  h.pointer();
  assert.equal(h.input.focusCalls, 1);
  assert.equal(h.caret, 0);
  h.click('Restart practice');
  assert.equal(h.input.focusCalls, 1);
  assert.equal(h.caret, 0);
});

test('completion and overflow messages reflect committed text without a timed result', () => {
  const h = harness();
  assert.match(h.status, /No timed score is recorded/);
  const prompt = h.prompt;
  h.change(prompt);
  assert.match(h.status, /^Prompt complete/);
  h.change(`${prompt}x`);
  assert.match(h.status, /^Extra text entered/);
  h.click('Restart practice');
  assert.match(h.status, /No timed score is recorded/);
});

test('timed practice starts on a committed key and a late event cannot reach the result', () => {
  const h = harness();
  h.click('Timed');
  assert.equal(h.button('Finish test').props.disabled, true);
  h.setTime(10000);
  h.dispatch('onFocus');
  h.dispatch('onCompositionStart');
  h.change('n');
  assert.equal(h.status, 'The timer starts when you type.');
  h.change('न');
  h.dispatch('onCompositionEnd');
  h.dispatch('onChange');
  assert.equal(h.status, 'Timer running.');
  h.setTime(39999);
  h.change('नx');
  h.setTime(40000);
  h.change('नxy');
  assert.equal(h.input.value, 'नx');
  assert.equal(h.input.props.readOnly, true);
  assert.match(h.text(), /Time expired/);
  assert.match(h.text(), /30 s/);
  assert.match(h.text(), /2 typed/);
  assert.match(h.text(), /2 inserted during the run/);
  const published = h.text();
  h.setTime(48000);
  h.tick();
  assert.equal(h.text(), published);
});

test('timed retry clears an active run and refuses its stale timer and native events', () => {
  const h = harness();
  h.click('Timed');
  const prompt = h.prompt;
  h.change('x');
  const callback = h.callback();
  const oldInput = h.input;
  h.click('Restart practice');
  assert.equal(h.prompt, prompt);
  assert.equal(h.input.value, '');
  h.setTime(99000);
  callback();
  h.dispatch('onChange', oldInput);
  assert.equal(h.status, 'The timer starts when you type.');
  h.change(h.prompt.slice(0, 3));
  h.setTime(100000);
  h.click('Finish test');
  assert.match(h.text(), /Finished early/);
  assert.match(h.text(), /3 typed/);
  h.click('Retry passage');
  assert.equal(h.prompt, prompt);
  assert.equal(h.input.value, '');
  assert.equal(h.input.props.readOnly, false);
});

test('timed paste and drop are blocked before starting or changing a run', () => {
  const h = harness();
  h.click('Timed');
  let prevention = 0;
  const preventDefault = () => { prevention++; };
  h.dispatch('onPaste', h.input, { preventDefault });
  h.dispatch('onDrop', h.input, { preventDefault });
  assert.equal(prevention, 2);
  h.change('pasted', 6, 6, 'none', { nativeEvent: { inputType: 'insertFromPaste' } });
  assert.equal(h.input.value, '');
  assert.equal(h.button('Finish test').props.disabled, true);
  assert.match(h.status, /disabled during timed practice/);
  h.change('A');
  assert.equal(h.input.value, 'A');
  assert.equal(h.button('Finish test').props.disabled, false);
});

test('blocked drag, paste and fallback input expire at equality with polling withheld', () => {
  const deliver = [
    h => h.dispatch('onPaste', h.input, { preventDefault() {} }),
    h => h.dispatch('onDrop', h.input, { preventDefault() {} }),
    h => h.change('ABC', 3, 3, 'none', { nativeEvent: { inputType: 'insertFromPaste' } }),
  ];
  for (const act of deliver) {
    const h = harness();
    h.click('Timed');
    h.setTime(1000);
    h.change('A');
    h.setTime(31000);
    act(h);
    assert.match(h.text(), /Time expired · 30 s/);
    assert.equal(h.input.value, 'A');
    assert.equal(h.input.props.readOnly, true);
  }
});

test('a finish callback from a superseded input cannot finish the next run', () => {
  const h = harness();
  h.click('Timed');
  h.change('A');
  const finishOld = h.button('Finish test').props.onClick;
  h.click('Restart practice');
  h.setTime(1000);
  h.change('A');
  h.setTime(1200);
  finishOld();
  h.flush();
  assert.equal(h.input.props.readOnly, false);
  assert.equal(h.status, 'Timer running.');
  h.click('Finish test');
  assert.match(h.text(), /Finished early/);
});

test('selection and feedback cross memoized prompt sections in both directions', () => {
  const h = harness();
  h.click(100);
  const expected = h.prompt;
  h.change(expected.slice(0, 37) + '~' + expected.slice(38, 74), 30, 67, 'backward');
  assert.equal(h.caret, 30);
  assert.deepEqual(h.selected, Array.from({ length: 37 }, (_, index) => 30 + index));
  assert.equal(h.characters()[37].props['data-state'], 'incorrect');
  assert.equal(h.characters()[66].props['data-state'], 'correct');
  assert.equal(h.characters()[90].props['data-state'], 'pending');
  h.select(30, 67, 'forward');
  assert.equal(h.caret, 67);
});

test('timed feedback agrees with the NFC result while preserving the native text', () => {
  const h = harness();
  h.click('Timed');
  h.choosePassage('en-library');
  const separator = h.prompt.indexOf(';');
  assert.ok(separator > 0);
  const input = h.prompt.slice(0, separator) + '\u037e';
  h.change(input);
  assert.equal(h.characters()[separator].props['data-state'], 'correct');
  assert.equal(h.input.value, input);
  assert.equal(h.caret, input.length);
  h.setTime(4000);
  h.click('Finish test');
  assert.match(h.text(), /Transcript accuracy 100%/);
});

test('paste fallback during a composition never becomes the committed final snapshot', () => {
  const h = harness();
  h.click('Timed');
  h.change('A');
  h.dispatch('onCompositionStart');
  h.change('Aन');
  h.change('Apasted', 7, 7, 'none', { nativeEvent: { inputType: 'insertFromPaste', isComposing: true } });
  assert.equal(h.input.value, 'A');
  h.dispatch('onCompositionEnd');
  h.setTime(3000);
  h.click('Finish test');
  assert.match(h.text(), /1 inserted during the run/);
  assert.equal(h.input.value, 'A');
});
