export interface TypingInputCycle {
  readonly composing: boolean;
  readonly justCommitted: string | null;
}

type TypingInputEvent = { type: "composition-start" }
  | { type: "composition-end"; text: string }
  | { type: "input"; text: string; isComposing: boolean; inputType?: string };

interface TypingInputDecision {
  readonly cycle: TypingInputCycle;
  readonly action: "ignore" | "preview" | "commit" | "reject";
}

export const initialTypingInputCycle: TypingInputCycle = Object.freeze({ composing: false, justCommitted: null });

export function isCurrentTypingEditor(eventGeneration: number, currentGeneration: number, currentTarget: boolean) {
  return eventGeneration === currentGeneration && currentTarget;
}

/** The caller samples its monotonic clock before passing any event to this adapter. */
export function classifyTypingInput(cycle: TypingInputCycle, event: TypingInputEvent, blockAssistedInput: boolean): TypingInputDecision {
  if (event.type === "composition-start") return { cycle: { composing: true, justCommitted: null }, action: "ignore" };
  if (event.type === "composition-end") {
    if (!cycle.composing) return { cycle, action: "ignore" };
    return { cycle: { composing: false, justCommitted: event.text }, action: "commit" };
  }
  if (blockAssistedInput && /^(?:insertFromPaste|insertFromDrop|insertFromYank|insertReplacementText)/u.test(event.inputType ?? "")) {
    return { cycle, action: "reject" };
  }
  if (cycle.composing || event.isComposing) return { cycle, action: "preview" };
  return { cycle: initialTypingInputCycle, action: event.text === cycle.justCommitted ? "ignore" : "commit" };
}
