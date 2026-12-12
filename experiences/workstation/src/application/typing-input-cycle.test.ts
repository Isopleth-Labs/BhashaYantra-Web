import { expect, it } from "vitest";
import { classifyTypingInput, initialTypingInputCycle, isCurrentTypingEditor } from "./typing-input-cycle";

it("previews Devanagari composition, commits once and accepts the next native edit", () => {
  const { cycle } = classifyTypingInput(initialTypingInputCycle, { type: "composition-start" }, true);
  expect(classifyTypingInput(cycle, { type: "input", text: "क्", isComposing: true }, true).action).toBe("preview");
  const committed = classifyTypingInput(cycle, { type: "composition-end", text: "क्षि" }, true);
  expect(committed.action).toBe("commit");
  const duplicate = classifyTypingInput(committed.cycle, { type: "input", text: "क्षि", isComposing: false }, true);
  expect(duplicate.action).toBe("ignore");
  expect(classifyTypingInput(duplicate.cycle, { type: "input", text: "क्षि ", isComposing: false }, true).action).toBe("commit");
  expect(classifyTypingInput(initialTypingInputCycle, { type: "composition-end", text: "stale" }, true).action).toBe("ignore");
});

it("enforces ownership and classifies assisted input before composition drafts", () => {
  expect(isCurrentTypingEditor(1, 2, true)).toBe(false);
  expect(isCurrentTypingEditor(2, 2, false)).toBe(false);
  expect(isCurrentTypingEditor(2, 2, true)).toBe(true);
  const draft = classifyTypingInput(initialTypingInputCycle, { type: "composition-start" }, true).cycle;
  for (const inputType of ["insertFromPasteAsQuotation", "insertFromDrop", "insertFromYank", "insertReplacementText"]) {
    expect(classifyTypingInput(draft, { type: "input", text: "paste", isComposing: true, inputType }, true).action).toBe("reject");
    expect(classifyTypingInput(initialTypingInputCycle, { type: "input", text: "paste", isComposing: false, inputType }, false).action).toBe("commit");
  }
});
