import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChangeEvent } from "react";

const mocks = vi.hoisted(() => ({
  scope: "account-a",
  restore: vi.fn(() => 4),
  confirm: vi.fn(() => true),
  alert: vi.fn(),
  scheduleReload: vi.fn(),
}));

// Exercise the real restore handler with synthetic React elements; no DOM,
// account service, browser storage or backup writes are involved.
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => [
    initial === "account" ? "privacy" : typeof initial === "function" ? initial() : initial,
    vi.fn(),
  ],
}));
vi.mock("@/components/ui/button", () => ({ Button: "button" }));
vi.mock("@/data/browser-storage", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/data/browser-storage")>(),
  getAccountStorageScope: () => mocks.scope,
}));
vi.mock("@/application/beta-data-lifecycle", () => ({
  APP_VERSION: "evaluation",
  USER_DATA_SCHEMA_VERSION: 1,
  createUserDataBackup: vi.fn(),
  restoreUserDataBackup: mocks.restore,
}));
vi.mock("@/features/settings/WorkspaceLoginPanel", () => ({ WorkspaceLoginPanel: "login-panel" }));
vi.mock("@/features/settings/useWorkspaceAuth", () => ({
  useWorkspaceAuth: () => ({ identity: null, configured: true }),
}));
vi.mock("@/i18n/I18nProvider", () => ({ useI18n: () => ({ language: "en", setLanguage: vi.fn() }) }));

function nodes(value: unknown): { type?: unknown; props?: Record<string, unknown> }[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object") return [];
  const element = value as { type?: unknown; props?: Record<string, unknown> };
  return [element, ...nodes(element.props?.children)];
}

async function restoreHandler() {
  const { SettingsWorkspace } = await import("./SettingsWorkspace");
  const noop = () => undefined;
  const tree = SettingsWorkspace({
    theme: "dark", onThemeChange: noop,
    typingLanguage: "en", onTypingLanguageChange: noop,
    typingLayout: "english-qwerty", onTypingLayoutChange: noop,
    displayFont: "noto-devanagari", onDisplayFontChange: noop,
    outputMode: "unicode", onOutputModeChange: noop,
    onOpenPricing: noop, onResetPreferences: noop,
  });
  const input = nodes(tree).find(node => node.type === "input" && node.props?.type === "file");
  if (!input) throw new Error("Backup file input is missing.");
  return input.props?.onChange as (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
}

function fileEvent(size: number, text: () => Promise<string>) {
  return { target: { files: [{ size, text }], value: "backup.json" } } as unknown as ChangeEvent<HTMLInputElement>;
}

describe("account-scoped backup restore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.scope = "account-a";
    mocks.confirm.mockReturnValue(true);
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("window", {
      confirm: mocks.confirm, alert: mocks.alert,
      setTimeout: mocks.scheduleReload, location: { reload: vi.fn() },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("does not restore into an account selected while the file read is pending", async () => {
    let complete!: (value: string) => void;
    const pendingText = new Promise<string>(resolve => { complete = resolve; });
    const handler = await restoreHandler();
    const pending = handler(fileEvent(24, () => pendingText));
    mocks.scope = "account-b";
    complete('{"entries":[]}');
    await pending;
    expect(mocks.restore).not.toHaveBeenCalled();
    expect(mocks.scheduleReload).not.toHaveBeenCalled();
    expect(mocks.alert).toHaveBeenCalledWith(expect.stringContaining("account changed"));
  });

  it.each([18_000_001, Number.POSITIVE_INFINITY, -1])("rejects invalid file size %s before reading", async size => {
    const text = vi.fn(async () => '{"entries":[]}');
    await (await restoreHandler())(fileEvent(size, text));
    expect(text).not.toHaveBeenCalled();
    expect(mocks.restore).not.toHaveBeenCalled();
  });

  it("restores the unchanged account and schedules its reload", async () => {
    const serialized = '{"entries":[]}';
    await (await restoreHandler())(fileEvent(serialized.length, async () => serialized));
    expect(mocks.restore).toHaveBeenCalledExactlyOnceWith(serialized);
    expect(mocks.scheduleReload).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 250);
  });
});
