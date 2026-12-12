import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  states: [] as unknown[], stateCursor: 0,
  refs: [] as { current: unknown }[], refCursor: 0,
  dependencies: [] as unknown[][], effectCursor: 0,
  cleanups: [] as (void | (() => void))[], effects: [] as (() => void)[],
  writes: 0, translate: vi.fn(), check: vi.fn(), save: vi.fn(),
}));

// Exercise the real component's event/cleanup ordering with deferred providers,
// without DOM dependencies, account credentials or network/provider calls.
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = mocks.stateCursor++;
    if (!(index in mocks.states)) mocks.states[index] = typeof initial === "function" ? initial() : initial;
    return [mocks.states[index], (next: unknown) => {
      mocks.writes += 1;
      mocks.states[index] = typeof next === "function" ? next(mocks.states[index]) : next;
    }];
  },
  useRef: (current: unknown) => {
    const index = mocks.refCursor++;
    if (!(index in mocks.refs)) mocks.refs[index] = { current };
    return mocks.refs[index];
  },
  useMemo: (compute: () => unknown) => compute(),
  useEffect: (effect: () => void | (() => void), dependencies: unknown[]) => {
    const index = mocks.effectCursor++;
    if (mocks.dependencies[index]?.length === dependencies.length
      && mocks.dependencies[index]?.every((value, position) => Object.is(value, dependencies[position]))) return;
    mocks.dependencies[index] = dependencies;
    mocks.effects.push(() => { mocks.cleanups[index]?.(); mocks.cleanups[index] = effect(); });
  },
}));
vi.mock("@/application/translation-service", () => ({
  TRANSLATION_LANGUAGES: [{ id: "en", name: "English" }, { id: "hi", name: "Hindi" }, { id: "bn", name: "Bengali" }],
  TRANSLATION_PROVIDERS: [{ id: "cloudflare-ai", name: "Cloudflare AI — cloud free tier" }, { id: "libretranslate", name: "Local provider" }, { id: "google-cloud", name: "Google Cloud" }],
  loadTranslationProviderSettings: () => ({ provider: "libretranslate", libreTranslateUrl: "http://localhost:5000", libreTranslateApiKey: "" }),
  saveTranslationProviderSettings: mocks.save, translateText: mocks.translate, testTranslationProvider: mocks.check,
}));
vi.mock("@/data/supabase/client", () => ({ isSupabaseConfigured: true }));
vi.mock("@/components/ui/button", () => ({ Button: "button" }));
vi.mock("@/i18n/I18nProvider", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

import { ExchangeConverter } from "./ExchangeConverter";

type Node = { type?: unknown; props?: Record<string, unknown> };
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object") return [];
  const node = value as Node;
  if (typeof node.type === "function") return nodes(node.type(node.props));
  return [node, ...nodes(node.props?.children)];
}
function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).join("");
  if (typeof value === "string" || typeof value === "number") return String(value);
  return value && typeof value === "object" ? text((value as Node).props?.children) : "";
}
function find(tree: unknown, predicate: (node: Node) => boolean): Node {
  const node = nodes(tree).find(predicate);
  if (!node) throw new Error("Expected converter control was not rendered");
  return node;
}
function byId(tree: unknown, id: string) { return find(tree, node => node.props?.id === id); }
function button(tree: unknown, label: string) { return find(tree, node => node.type === "button" && text(node) === label); }
function convertButton(tree: unknown) { return find(tree, node => node.props?.className === "convert-button"); }
function click(node: Node) { return (node.props?.onClick as () => void | Promise<void>)(); }
function change(node: Node, value: string) { (node.props?.onChange as (event: { target: { value: string } }) => void)({ target: { value } }); }
function render() {
  mocks.stateCursor = 0; mocks.refCursor = 0; mocks.effectCursor = 0;
  const tree = ExchangeConverter();
  for (const effect of mocks.effects.splice(0)) effect();
  return tree;
}
function openTranslation() {
  const initial = render();
  click(find(initial, node => node.props?.role === "tab" && text(node).includes("languageTranslationTool")));
  return render();
}
function feedback(tree: unknown) { return text(find(tree, node => node.props?.className === "converter-feedback")); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("converter translation request lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.states.length = 0; mocks.refs.length = 0; mocks.dependencies.length = 0;
    mocks.cleanups.length = 0; mocks.effects.length = 0; mocks.writes = 0;
  });
  afterEach(() => { for (const cleanup of mocks.cleanups) cleanup?.(); });

  it("prevents same-tick duplicates and concurrent provider checks before React renders", async () => {
    const pending = deferred<{ translatedText: string }>();
    mocks.translate.mockReturnValue(pending.promise);
    const tree = openTranslation();
    const run = click(convertButton(tree));
    await click(convertButton(tree));
    await click(button(tree, " Check provider"));
    expect(mocks.translate).toHaveBeenCalledTimes(1);
    expect(mocks.check).not.toHaveBeenCalled();
    expect(mocks.translate.mock.calls[0][2]).toBeInstanceOf(AbortSignal);
    expect(convertButton(render()).props?.disabled).toBe(true);
    pending.resolve({ translatedText: "सुप्रभात" }); await run;
    const result = render();
    expect(byId(result, "translation-output").props?.value).toBe("सुप्रभात");
    expect(convertButton(result).props?.disabled).toBe(false);
  });

  it("offers free cloud translation without a local server or client provider credentials", async () => {
    mocks.translate.mockResolvedValue({ translatedText: "सुप्रभात", provider: "cloudflare-ai" });
    let tree = openTranslation();
    change(byId(tree, "translation-provider"), "cloudflare-ai");
    tree = render();
    expect(text(tree)).toContain("without a local server");
    expect(text(tree)).toContain("no automatic paid fallback");
    expect(nodes(tree).some(node => node.props?.id === "libretranslate-url" || node.props?.id === "libretranslate-key")).toBe(false);
    await click(convertButton(tree));
    expect(mocks.translate).toHaveBeenCalledTimes(1);
    expect(mocks.translate.mock.calls[0][1]).toMatchObject({ provider: "cloudflare-ai" });
    expect(feedback(render())).toContain("Cloudflare AI — cloud free tier");
  });

  it.each([
    ["source text", (tree: unknown) => change(byId(tree, "translation-source"), "New source")],
    ["source language", (tree: unknown) => change(byId(tree, "translation-source-font"), "bn")],
    ["target language", (tree: unknown) => change(byId(tree, "translation-output-font"), "bn")],
    ["provider", (tree: unknown) => change(byId(tree, "translation-provider"), "google-cloud")],
    ["provider URL", (tree: unknown) => change(byId(tree, "libretranslate-url"), "https://translate.example.test")],
    ["provider credential", (tree: unknown) => change(byId(tree, "libretranslate-key"), "session-only-synthetic")],
    ["swap", (tree: unknown) => click(find(tree, node => node.props?.className === "swap-button"))],
    ["clear", (tree: unknown) => click(button(tree, " clear"))],
  ] as const)("cancels on %s changes and ignores a provider that still completes", async (_name, edit) => {
    const pending = deferred<{ translatedText: string }>();
    mocks.translate.mockReturnValue(pending.promise);
    const tree = openTranslation();
    const run = click(convertButton(tree));
    const signal = mocks.translate.mock.calls[0][2] as AbortSignal;
    edit(tree);
    const expectedFeedback = feedback(render());
    expect(signal.aborted).toBe(true);
    pending.resolve({ translatedText: "पुराना परिणाम" }); await run;
    const result = render();
    expect(byId(result, "translation-output").props?.value).toBe("");
    expect(feedback(result)).toBe(expectedFeedback);
  });

  it("an old finalizer cannot clear a newer translation's loading state or status", async () => {
    const old = deferred<{ translatedText: string }>();
    const fresh = deferred<{ translatedText: string }>();
    mocks.translate.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    let tree = openTranslation();
    const oldRun = click(convertButton(tree));
    change(byId(tree, "translation-source"), "Second source");
    tree = render();
    const freshRun = click(convertButton(tree));
    old.reject(new Error("Old provider failure")); await oldRun;
    tree = render();
    expect(convertButton(tree).props?.disabled).toBe(true);
    expect(feedback(tree)).toBe("translationWorking");
    fresh.resolve({ translatedText: "नया परिणाम" }); await freshRun;
    tree = render();
    expect(byId(tree, "translation-output").props?.value).toBe("नया परिणाम");
    expect(convertButton(tree).props?.disabled).toBe(false);
  });

  it("cancels provider checks and ignores their late success while a new translation runs", async () => {
    const check = deferred<string>(); const translation = deferred<{ translatedText: string }>();
    mocks.check.mockReturnValue(check.promise); mocks.translate.mockReturnValue(translation.promise);
    let tree = openTranslation();
    const checkRun = click(button(tree, " Check provider"));
    await click(button(tree, " Check provider"));
    expect(mocks.check).toHaveBeenCalledTimes(1);
    const signal = mocks.check.mock.calls[0][1] as AbortSignal;
    change(byId(tree, "libretranslate-url"), "https://another.example.test");
    tree = render(); const translateRun = click(convertButton(tree));
    expect(signal.aborted).toBe(true);
    check.resolve("Obsolete provider connected"); await checkRun;
    tree = render();
    expect(feedback(tree)).toBe("translationWorking");
    expect(convertButton(tree).props?.disabled).toBe(true);
    translation.resolve({ translatedText: "नया परिणाम" }); await translateRun;
  });

  it("tool changes and unmount both abort requests without accepting late state writes", async () => {
    const pending = deferred<{ translatedText: string }>(); mocks.translate.mockReturnValue(pending.promise);
    const tree = openTranslation(); const run = click(convertButton(tree));
    const signal = mocks.translate.mock.calls[0][2] as AbortSignal;
    click(find(tree, node => node.props?.role === "tab" && text(node).includes("romanHindiTool")));
    expect(signal.aborted).toBe(true);
    const expectedFeedback = feedback(render());
    pending.resolve({ translatedText: "पुराना परिणाम" }); await run;
    expect(feedback(render())).toBe(expectedFeedback);

    const afterUnmount = deferred<string>(); mocks.check.mockReturnValue(afterUnmount.promise);
    const translationTree = openTranslation(); const checkRun = click(button(translationTree, " Check provider"));
    const checkSignal = mocks.check.mock.calls[0][1] as AbortSignal;
    for (const cleanup of mocks.cleanups) cleanup?.();
    const writesBeforeCompletion = mocks.writes;
    afterUnmount.reject(new Error("Late provider failure")); await checkRun;
    expect(checkSignal.aborted).toBe(true);
    expect(mocks.writes).toBe(writesBeforeCompletion);
  });
});
