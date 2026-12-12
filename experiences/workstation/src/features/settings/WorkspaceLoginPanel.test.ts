import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceAuthController } from "./useWorkspaceAuth";

const mocks = vi.hoisted(() => ({
  states: [] as unknown[],
  pending: false,
  clearVerification: vi.fn(),
  clearFeedback: vi.fn(),
  changeRole: vi.fn(),
}));

// Exercise the real form's navigation handlers without cloud/auth requests.
vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useEffect: () => undefined,
  useRef: () => ({ current: null }),
  useState: (initial: unknown) => {
    const index = mocks.states.length;
    const value = typeof initial === "function" ? initial() : initial;
    mocks.states.push(value);
    return [value, (next: unknown) => { mocks.states[index] = next; }];
  },
}));
vi.mock("@/components/ui/button", () => ({ Button: "button" }));
vi.mock("@/components/animate-ui/primitives/buttons/ripple", () => ({ RippleButton: "button", RippleButtonRipples: "ripples" }));
vi.mock("@/components/animate-ui/primitives/effects/effect", () => ({ Effect: "effect" }));
vi.mock("@/data/supabase/auth-session-storage", () => ({ shouldRememberSession: () => false, setRememberSessionPreference: vi.fn() }));

type Node = { type?: unknown; props?: Record<string, unknown> };
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object") return [];
  const node = value as Node;
  return [node, ...nodes(node.props?.children)];
}
function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(text).join("");
  if (value && typeof value === "object") return text((value as Node).props?.children);
  return "";
}
async function form(presentation: "entry" | "default") {
  const { WorkspaceLoginPanel } = await import("./WorkspaceLoginPanel");
  const auth = {
    loading: mocks.pending, configured: true, identity: null, pendingEmailVerification: null,
    message: "Synthetic auth state", messageTone: "info",
    clearEmailVerification: mocks.clearVerification, clearFeedback: mocks.clearFeedback,
  } as unknown as WorkspaceAuthController;
  return nodes(WorkspaceLoginPanel({ auth, selectedRole: "student", onSelectedRoleChange: mocks.changeRole, presentation }));
}
function click(node: Node | undefined) {
  expect(node).toBeDefined();
  (node?.props?.onClick as () => void)();
}

describe("authentication form navigation cancellation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.states.length = 0;
    mocks.pending = true;
  });

  it.each(["entry", "default"] as const)("cancels a pending code request when switching %s form mode", async presentation => {
    const tree = await form(presentation);
    click(tree.find(node => node.type === "button" && /Create (?:an )?account/i.test(text(node))));
    expect(mocks.clearVerification).toHaveBeenCalledTimes(1);
    expect(mocks.clearFeedback).not.toHaveBeenCalled();
  });

  it.each(["entry", "default"] as const)("cancels a pending code request when switching %s sign-in method", async presentation => {
    const tree = await form(presentation);
    click(tree.find(node => node.type === "button" && /(?:continue with email OTP|^Email OTP$)/i.test(text(node).trim())));
    expect(mocks.clearVerification).toHaveBeenCalledTimes(1);
  });

  it("cancels pending auth before changing the entry form role", async () => {
    const tree = await form("entry");
    const select = tree.find(node => node.type === "select");
    (select?.props?.onChange as (event: { target: { value: string } }) => void)({ target: { value: "institute" } });
    expect(mocks.clearVerification).toHaveBeenCalledTimes(1);
    expect(mocks.changeRole).toHaveBeenCalledWith("institute");
    expect(mocks.clearVerification.mock.invocationCallOrder[0]).toBeLessThan(mocks.changeRole.mock.invocationCallOrder[0]);
  });

  it("cancels pending auth before changing the standard form role", async () => {
    const tree = await form("default");
    click(tree.find(node => node.type === "button" && node.props?.role === "radio" && text(node).startsWith("Institute")));
    expect(mocks.clearVerification).toHaveBeenCalledTimes(1);
    expect(mocks.changeRole).toHaveBeenCalledWith("institute");
  });
});
