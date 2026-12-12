import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const runtimeSource = await readFile(new URL('../public/scrollcraft/scrollcraft.js', import.meta.url), 'utf8');
const componentSource = await readFile(new URL('../app/home/scrollcraft-runtime.tsx', import.meta.url), 'utf8');
const componentJs = ts.transpileModule(componentSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

class Events {
  listeners = new Map();
  addEventListener(type, handler, options) {
    const handlers = this.listeners.get(type) ?? [];
    if (!handlers.some(entry => entry.handler === handler)) handlers.push({ handler, options });
    this.listeners.set(type, handlers);
  }
  removeEventListener(type, handler) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter(entry => entry.handler !== handler));
  }
  dispatchEvent(event) {
    event.currentTarget = this;
    event.target ??= this;
    for (const entry of [...(this.listeners.get(event.type) ?? [])]) {
      if (entry.options?.once) this.removeEventListener(event.type, entry.handler);
      entry.handler(event);
    }
    return true;
  }
  listenerCount() { return [...this.listeners.values()].reduce((sum, entries) => sum + entries.length, 0); }
}

function styleDeclaration() {
  const properties = new Map();
  const toCss = key => key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
  return new Proxy({
    setProperty(name, value, priority = '') { properties.set(name, { value: String(value), priority }); },
    getPropertyValue(name) { return properties.get(name)?.value ?? ''; },
    getPropertyPriority(name) { return properties.get(name)?.priority ?? ''; },
    removeProperty(name) { const value = properties.get(name)?.value ?? ''; properties.delete(name); return value; },
  }, {
    get(target, key) { return key in target ? target[key] : target.getPropertyValue(toCss(key)); },
    set(target, key, value) { target.setProperty(toCss(key), value); return true; },
  });
}

class Element extends Events {
  nodeType = 1;
  attributes = new Map();
  dataset = {};
  childNodes = [];
  parentElement = null;
  style = styleDeclaration();
  geometry = { top: 0, left: 0, width: 1200, height: 800, bottom: 800 };
  rectReads = 0;
  scrollHeight = 6000;
  scrollWidth = 1200;
  preload = 'metadata';
  muted = false;
  playsInline = false;
  currentTime = 0;
  duration = 10;
  seeking = false;
  pauses = 0;
  loads = 0;
  plays = 0;
  playResult = undefined;
  constructor(tag = 'div', attrs = {}) {
    super();
    this.tagName = tag.toUpperCase();
    const classes = new Set();
    this.classList = { add: (...names) => names.forEach(name => classes.add(name)),
      remove: (...names) => names.forEach(name => classes.delete(name)), contains: name => classes.has(name) };
    for (const [name, value] of Object.entries(attrs)) this.setAttribute(name, value);
  }
  get children() { return this.childNodes.filter(node => node.nodeType === 1); }
  get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
  set textContent(value) { this.replaceChildren({ nodeType: 3, textContent: String(value), parentElement: null }); }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(value) { this.setAttribute('class', value); }
  get src() { return this.getAttribute('src') ?? ''; }
  set src(value) { this.setAttribute('src', value); }
  get currentSrc() { return this.src; }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === 'class') this.classList.add(...String(value).split(/\s+/).filter(Boolean));
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(node) {
    node.remove?.();
    node.parentElement = this;
    this.childNodes.push(node);
    return node;
  }
  replaceChildren(...nodes) {
    this.childNodes.forEach(node => { node.parentElement = null; });
    this.childNodes = [];
    nodes.forEach(node => this.appendChild(node));
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.childNodes = this.parentElement.childNodes.filter(node => node !== this);
    this.parentElement = null;
  }
  matches(selector) {
    const match = selector.match(/^(?<tag>[a-z]+)?(?:\[(?<attr>[^=\]]+)(?:="(?<value>[^"]*)")?\])?$/);
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (!match) throw new Error(`Unsupported fixture selector: ${selector}`);
    const { tag, attr, value } = match.groups;
    return (!tag || this.tagName === tag.toUpperCase()) && (!attr || this.hasAttribute(attr))
      && (value === undefined || this.getAttribute(attr) === value);
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
  contains(el) { return el === this || this.children.some(child => child.contains(el)); }
  getBoundingClientRect() { this.rectReads++; return this.geometry; }
  pause() { this.pauses++; }
  load() { this.loads++; }
  play() { this.plays++; return this.playResult; }
  scrollIntoView(options) { this.scrolledIntoView = options; }
}

function harness({ reduced = false, fine = true, observers = true } = {}) {
  const frames = new Map();
  const timers = new Map();
  const cancelledFrames = [];
  const observerRecords = [];
  const fetches = [];
  const objectUrls = [];
  const revoked = [];
  const images = [];
  const fonts = deferred();
  let nextId = 1;
  const win = new Events();
  const docEl = new Element('html');
  const head = new Element('head');
  const body = new Element('body');
  docEl.appendChild(head);
  docEl.appendChild(body);
  const document = {
    documentElement: docEl, body, head, fonts: { ready: fonts.promise },
    querySelector: selector => docEl.querySelector(selector),
    createElement: tag => new Element(tag), createTextNode: text => ({ nodeType: 3, textContent: text }),
  };
  Object.assign(win, {
    window: win, document, console, AbortController, Set, Map,
    innerWidth: 1200, innerHeight: 800, scrollY: 0, pageYOffset: 0, devicePixelRatio: 1,
    performance: { now: () => 1000 },
    matchMedia: query => ({ matches: query.includes('reduced-motion') ? reduced : query.includes('pointer: fine') ? fine : false }),
    getComputedStyle: el => ({ opacity: el.style.opacity || '1', position: el.classList.contains('sc-stage') ? 'sticky' : 'fixed' }),
    requestAnimationFrame: callback => { const id = nextId++; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => { if (frames.has(id)) cancelledFrames.push(frames.get(id)); frames.delete(id); },
    setTimeout: (callback, delay) => { const id = nextId++; timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: (url, options) => { const pending = deferred(); fetches.push({ url, options, ...pending }); return pending.promise; },
    URL: { createObjectURL: () => { const url = `blob:fixture-${objectUrls.length}`; objectUrls.push(url); return url; },
      revokeObjectURL: url => revoked.push(url) },
    Image: class extends Element { constructor() { super('img'); images.push(this); } },
    CustomEvent: class { constructor(type, options) { this.type = type; Object.assign(this, options); } },
  });
  win.addEventListener = win.addEventListener.bind(win);
  win.removeEventListener = win.removeEventListener.bind(win);
  if (observers) win.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; this.targets = new Set(); this.disconnected = false; observerRecords.push(this); }
    observe(el) { this.targets.add(el); }
    unobserve(el) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); this.disconnected = true; }
  };
  vm.createContext(win);
  vm.runInContext(runtimeSource, win, { filename: 'scrollcraft.js' });
  const root = new Element();
  body.appendChild(root);
  const step = (time = 16) => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach(callback => callback(time));
  };
  return { win, document, root, fonts, frames, timers, cancelledFrames, observerRecords,
    fetches, objectUrls, revoked, images, step, mount: el => win.ScrollCraft.mount(el ?? root) };
}

function scene(h, { video = false, kinetic = false, pointer = false } = {}) {
  const act = new Element('section', { 'data-sc-act': video ? 'scrub' : 'flow', 'data-sc-drift': '#060604' });
  const cue = new Element('h2', { 'data-sc-cue': '0' });
  cue.textContent = 'Original heading';
  if (kinetic) cue.setAttribute('data-sc-kinetic', 'words');
  act.appendChild(cue);
  let clip;
  if (video) {
    const stage = new Element('div', { 'data-sc-stage': '' });
    clip = new Element('video', { 'data-sc-scrub': '', 'data-sc-src': '/fixture.mp4' });
    stage.appendChild(clip);
    act.appendChild(stage);
  }
  if (pointer) cue.setAttribute('data-sc-tilt', '8');
  h.root.appendChild(act);
  return { act, cue, clip };
}

async function settle() { for (let i = 0; i < 12; i++) await Promise.resolve(); }

test('flow mount owns no endless RAF and destroy is idempotent', () => {
  const h = harness();
  scene(h);
  const api = h.mount();
  assert.equal(h.frames.size, 0);
  assert.equal(h.win.ScrollCraft.instances.length, 1);
  assert.equal(h.win.listenerCount(), 3);
  h.win.dispatchEvent({ type: 'scroll' });
  h.win.dispatchEvent({ type: 'scroll' });
  assert.equal(h.frames.size, 1, 'scroll events coalesce');
  api.destroy(); api.destroy();
  assert.equal(h.win.listenerCount(), 0);
  assert.equal(h.frames.size, 0);
  assert.equal(h.win.ScrollCraft.instances.length, 0);
  assert.ok(h.observerRecords.every(observer => observer.disconnected));
});

test('stale RAF, observer and font callbacks cannot paint after destroy', async () => {
  const h = harness();
  const { act, cue } = scene(h, { pointer: true });
  const reveal = new Element('div', { 'data-sc-in': '' });
  h.root.appendChild(reveal);
  const api = h.mount();
  h.win.dispatchEvent({ type: 'scroll' });
  const reads = act.rectReads;
  api.destroy();
  h.cancelledFrames.forEach(callback => callback(100));
  h.observerRecords.forEach(observer => observer.callback([{ target: reveal, isIntersecting: true }]));
  h.fonts.resolve(); await settle();
  api.layout(); api.read();
  assert.equal(act.rectReads, reads);
  assert.equal(cue.style.transform, '');
  assert.equal(reveal.classList.contains('sc-in'), false);
  assert.equal(h.frames.size, 0);
});

test('StrictMode-style remount restores owned styles, split nodes, and foreign scroll state', () => {
  const h = harness();
  const { act, cue } = scene(h, { kinetic: true });
  const originalNode = cue.childNodes[0];
  cue.style.setProperty('opacity', '0.8', 'important');
  h.document.documentElement.style.scrollBehavior = 'auto';
  h.document.documentElement.style.setProperty('--sc-canvas', '#101010', 'important');
  const first = h.mount();
  assert.equal(cue.classList.contains('sc-is-split'), true);
  cue.style.color = 'gold';
  h.win.scrollY = 350;
  first.destroy();
  assert.equal(cue.childNodes[0], originalNode);
  assert.equal(cue.textContent, 'Original heading');
  assert.equal(cue.style.opacity, '0.8');
  assert.equal(cue.style.getPropertyPriority('opacity'), 'important');
  assert.equal(cue.style.color, 'gold', 'independent property is not rolled back');
  assert.equal(act.style.getPropertyValue('--sc-p'), '');
  assert.equal(cue.__scSplit, undefined);
  assert.equal(h.document.documentElement.style.scrollBehavior, 'auto');
  assert.equal(h.win.scrollY, 350);
  assert.equal(h.document.documentElement.style.getPropertyValue('--sc-canvas'), '#101010');
  const second = h.mount();
  assert.equal(h.win.ScrollCraft.instances.length, 1);
  second.destroy();
  assert.equal(cue.childNodes[0], originalNode);
  assert.equal(h.win.listenerCount(), 0);
});

test('shared document baseline lasts until the last independent root is destroyed', () => {
  const h = harness();
  scene(h);
  const otherRoot = new Element();
  h.document.body.appendChild(otherRoot);
  h.document.documentElement.classList.add('sc-ready');
  h.document.documentElement.style.setProperty('--sc-seg', 'old');
  const first = h.mount();
  const second = h.mount(otherRoot);
  first.destroy();
  assert.equal(h.win.ScrollCraft.instances.length, 1);
  assert.equal(h.document.documentElement.classList.contains('sc-ready'), true);
  assert.equal(h.document.documentElement.style.getPropertyValue('--sc-canvas'), '');
  second.destroy();
  assert.equal(h.document.documentElement.classList.contains('sc-ready'), true, 'preexisting state retained');
  assert.equal(h.document.documentElement.style.getPropertyValue('--sc-seg'), 'old');
});

test('entry counter animation stops and original content returns on unmount', () => {
  const h = harness({ observers: false });
  const counter = new Element('span', { 'data-sc-count': '0 3,500' });
  counter.textContent = '3,500';
  h.root.appendChild(counter);
  const api = h.mount();
  h.step(0); h.step(700);
  assert.notEqual(counter.textContent, '3,500');
  api.destroy();
  h.cancelledFrames.forEach(callback => callback(1400));
  assert.equal(counter.textContent, '3,500');
  assert.equal(h.frames.size, 0);
});

test('pending fetch and pending body decode are cancelled without creating a blob after destroy', async () => {
  for (const bodyPending of [false, true]) {
    const h = harness();
    scene(h, { video: true });
    const api = h.mount();
    const body = deferred();
    if (bodyPending) { h.fetches[0].resolve({ ok: true, blob: () => body.promise }); await settle(); }
    api.destroy();
    assert.equal(h.fetches[0].options.signal.aborted, true);
    if (bodyPending) body.resolve({});
    else h.fetches[0].resolve({ ok: true, blob: async () => ({}) });
    await settle();
    assert.equal(h.objectUrls.length, 0);
    assert.equal(h.frames.size, 0);
    assert.equal(h.win.listenerCount(), 0);
  }
});

test('HTTP/body failures release loading state and allow a subsequent read to retry', async () => {
  for (const badBody of [false, true]) {
    const h = harness();
    scene(h, { video: true });
    const api = h.mount();
    h.fetches[0].resolve({ ok: !badBody ? false : true, status: 503,
      blob: async () => { throw new Error('fixture body failure'); } });
    await settle();
    assert.equal(api.clips[0].loading, false);
    assert.equal(h.objectUrls.length, 0);
    api.read();
    assert.equal(h.fetches.length, 2);
    api.destroy();
    h.fetches[1].reject(new Error('cancelled fixture')); await settle();
  }
});

test('loaded blob, media listeners and decoder state are released exactly once', async () => {
  const h = harness();
  const { clip, act } = scene(h, { video: true });
  clip.setAttribute('src', '/original.mp4');
  const api = h.mount();
  h.fetches[0].resolve({ ok: true, blob: async () => ({}) }); await settle();
  assert.equal(clip.src, 'blob:fixture-0');
  clip.dispatchEvent({ type: 'loadedmetadata' });
  clip.dispatchEvent({ type: 'seeked' });
  assert.equal(act.classList.contains('sc-has-clip'), true);
  api.destroy(); api.destroy(); await settle();
  assert.deepEqual(h.revoked, ['blob:fixture-0']);
  assert.equal(clip.src, '/original.mp4');
  assert.equal(clip.preload, 'metadata');
  assert.equal(clip.muted, false);
  assert.equal(clip.playsInline, false);
  assert.equal(clip.hasAttribute('preload'), false);
  assert.equal(clip.hasAttribute('muted'), false);
  assert.equal(clip.listenerCount(), 0);
  assert.equal(act.classList.contains('sc-has-clip'), false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.frames.size, 0);
});

test('media failure revokes its blob and cancels the poster reveal, allowing retry', async () => {
  const h = harness();
  const { clip, act } = scene(h, { video: true });
  const api = h.mount();
  h.fetches[0].resolve({ ok: true, blob: async () => ({}) }); await settle();
  clip.dispatchEvent({ type: 'error' });
  assert.deepEqual(h.revoked, ['blob:fixture-0']);
  assert.equal(clip.src, '');
  assert.equal(clip.listenerCount(), 0);
  assert.equal(h.timers.size, 0);
  assert.equal(act.classList.contains('sc-has-clip'), false);
  api.read();
  assert.equal(h.fetches.length, 2);
  api.destroy(); h.fetches[1].reject(new Error('cancelled fixture')); await settle();
});

test('late play fulfillment after unmount does not mutate the detached decoder', async () => {
  const h = harness();
  const { clip } = scene(h, { video: true });
  const play = deferred();
  clip.playResult = play.promise;
  const api = h.mount();
  h.fetches[0].resolve({ ok: true, blob: async () => ({}) }); await settle();
  clip.dispatchEvent({ type: 'loadedmetadata' });
  api.destroy();
  const pauses = clip.pauses;
  const time = clip.currentTime;
  play.resolve(); await settle();
  assert.equal(clip.pauses, pauses);
  assert.equal(clip.currentTime, time);
  assert.equal(h.timers.size, 0);
});

test('stale play promise from a failed clip cannot pause its replacement', async () => {
  const h = harness();
  const { clip } = scene(h, { video: true });
  const oldPlay = deferred();
  clip.playResult = oldPlay.promise;
  const api = h.mount();
  h.fetches[0].resolve({ ok: true, blob: async () => ({}) }); await settle();
  clip.dispatchEvent({ type: 'loadedmetadata' });
  clip.dispatchEvent({ type: 'error' });
  api.read();
  h.fetches[1].resolve({ ok: true, blob: async () => ({}) }); await settle();
  const pauses = clip.pauses;
  oldPlay.resolve(); await settle();
  assert.equal(clip.src, 'blob:fixture-1');
  assert.equal(clip.pauses, pauses);
  assert.equal(api.clips[0].primed, undefined);
  clip.playResult = undefined;
  clip.dispatchEvent({ type: 'loadedmetadata' });
  assert.equal(api.clips[0].primed, true, 'replacement still primes');
  api.destroy();
  assert.deepEqual(h.revoked, ['blob:fixture-0', 'blob:fixture-1']);
});

test('decoder failure re-arms gesture priming after the prior clip completed', async () => {
  const h = harness();
  const { clip } = scene(h, { video: true });
  const api = h.mount();
  h.fetches[0].resolve({ ok: true, blob: async () => ({}) }); await settle();
  clip.dispatchEvent({ type: 'loadedmetadata' });
  h.win.dispatchEvent({ type: 'click' });
  assert.equal((h.win.listeners.get('click') ?? []).length, 0);
  clip.dispatchEvent({ type: 'error' });
  assert.equal((h.win.listeners.get('click') ?? []).length, 1);
  api.destroy();
  assert.equal(h.win.listenerCount(), 0);
});

test('image sequence callbacks and dimensions are restored on destroy', () => {
  const h = harness();
  const { act } = scene(h);
  const canvas = new Element('canvas', { 'data-sc-sequence': '/frames/{ii}.webp:3:1', width: '90', height: '60' });
  canvas.getContext = () => ({ drawImage() {} });
  act.appendChild(canvas);
  const api = h.mount();
  assert.equal(h.images.length, 3);
  const onload = h.images[0].onload;
  onload();
  assert.equal(api.acts[0].seq.loaded, 1);
  api.destroy();
  onload();
  assert.equal(api.acts[0].seq.loaded, 1);
  assert.ok(h.images.every(image => image.onload === null && image.src === ''));
  assert.equal(canvas.getAttribute('width'), '90');
  assert.equal(canvas.getAttribute('height'), '60');
});

test('reduced motion never fetches clips or animates pointer and entry counters', () => {
  const h = harness({ reduced: true, observers: false });
  scene(h, { video: true, pointer: true });
  const counter = new Element('span', { 'data-sc-count': '0 3500' });
  counter.textContent = 'original';
  h.root.appendChild(counter);
  const api = h.mount();
  assert.equal(h.fetches.length, 0);
  assert.equal(counter.textContent, '3500');
  assert.equal(h.frames.size, 0, 'reduced motion has no idle seek loop');
  assert.equal((h.win.listeners.get('pointermove') ?? []).length, 0);
  api.destroy();
  assert.equal(counter.textContent, 'original');
  assert.equal(h.frames.size, 0);
});

function componentHarness({ withApi = false } = {}) {
  const h = harness();
  let effect;
  const mounts = [];
  if (withApi) h.win.ScrollCraft = { instances: [], mount() {
    const api = { layouts: 0, destroys: 0, layout() { this.layouts++; }, destroy() { this.destroys++; } };
    mounts.push(api); return api;
  } };
  else delete h.win.ScrollCraft;
  const exports = {};
  const context = { ...h.win, window: h.win, exports, require: name => {
    if (name === 'react') return { useRef: () => ({ current: h.root }), useEffect: callback => { effect = callback; } };
    if (name === 'react/jsx-runtime') return { jsx: () => ({}) };
    throw new Error(`Unexpected component import: ${name}`);
  } };
  vm.runInNewContext(componentJs, context, { filename: 'scrollcraft-runtime.js' });
  exports.ScrollCraftRuntime({ children: null });
  return { ...h, mounts, runEffect: () => effect() };
}

test('React adapter cancels layout and supports effect-cleanup-effect replay', () => {
  const h = componentHarness({ withApi: true });
  const cleanup = h.runEffect();
  assert.equal(h.mounts.length, 1);
  cleanup();
  assert.equal(h.frames.size, 0);
  assert.equal(h.mounts[0].destroys, 1);
  h.cancelledFrames.forEach(callback => callback(16));
  assert.equal(h.mounts[0].layouts, 0);
  const cleanupAgain = h.runEffect();
  h.step();
  assert.equal(h.mounts.length, 2);
  assert.equal(h.mounts[1].layouts, 1);
  cleanupAgain();
  assert.equal(h.root.dataset.scrollcraftMounted, undefined);
});

test('unmounted pending loader detaches its root and a later effect reuses one script', () => {
  const h = componentHarness();
  const cleanup = h.runEffect();
  const script = h.document.head.children[0];
  cleanup();
  assert.equal((script.listeners.get('load') ?? []).length, 1, 'only root-free status listener remains');
  const cleanupAgain = h.runEffect();
  assert.equal(h.document.head.children.length, 1);
  let mounts = 0;
  h.win.ScrollCraft = { mount: () => { mounts++; return { layout() {}, destroy() {} }; } };
  script.dispatchEvent({ type: 'load' });
  assert.equal(mounts, 1);
  cleanupAgain();
});

test('failed or loaded-without-API script is replaced on a subsequent effect', () => {
  for (const result of ['error', 'load']) {
    const h = componentHarness();
    const cleanup = h.runEffect();
    const original = h.document.head.children[0];
    original.dispatchEvent({ type: result });
    cleanup();
    const cleanupAgain = h.runEffect();
    assert.equal(h.document.head.children.length, 1);
    assert.notEqual(h.document.head.children[0], original);
    assert.equal(h.document.head.children[0].dataset.scrollcraftStatus, 'loading');
    cleanupAgain();
  }
});
