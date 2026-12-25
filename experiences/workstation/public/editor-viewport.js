// In an iframe the host controls viewport resizing. Keep a previously visible
// editor in view when a phone keyboard takes space, without changing selection.
const touchLayout = matchMedia("(pointer: coarse) and (max-width: 1100px)");
let previousHeight = window.innerHeight;

window.addEventListener("resize", () => {
  const oldHeight = previousHeight;
  previousHeight = window.innerHeight;
  if (previousHeight >= oldHeight || !touchLayout.matches) return;

  const editor = document.activeElement;
  if (!(editor instanceof HTMLTextAreaElement) || !editor.closest(".app-frame")) return;
  const box = editor.getBoundingClientRect();
  if (box.top >= oldHeight || box.bottom <= 0) return;
  if (box.top < 0 || box.bottom > previousHeight) {
    editor.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  }
});
