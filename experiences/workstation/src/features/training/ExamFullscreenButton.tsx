import { useSyncExternalStore } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";

function subscribe(listener: () => void) {
  document.addEventListener("fullscreenchange", listener);
  return () => document.removeEventListener("fullscreenchange", listener);
}
const readFullscreen = () => typeof document !== "undefined" && Boolean(document.fullscreenElement);
const readServerFullscreen = () => false;

export function ExamFullscreenButton({ onStatus }: { readonly onStatus: (message: string) => void }) {
  const active = useSyncExternalStore(subscribe, readFullscreen, readServerFullscreen);
  const available = typeof document !== "undefined" && Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen);
  async function toggle() {
    const wasActive = Boolean(document.fullscreenElement);
    try {
      if (wasActive) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      if (!wasActive && !document.fullscreenElement) onStatus("This embedded browser did not activate fullscreen. Use the standalone page or your browser's fullscreen control; the timer continues.");
    } catch {
      onStatus("Fullscreen is unavailable or was declined. The timer continues normally.");
    }
  }
  return <Button size="sm" variant="outline" disabled={!available} aria-pressed={active}
    title={available ? "Optional view mode; it does not pause time or provide exam-centre lockdown." : "Fullscreen is unavailable in this browser; open the standalone page."}
    onClick={() => { void toggle(); }}>{active ? <Minimize2 /> : <Maximize2 />}{active ? "Exit fullscreen" : "Fullscreen"}</Button>;
}
