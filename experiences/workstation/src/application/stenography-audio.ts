import type { TypingLanguageCode } from "@/domain/typing/typing-profiles";

export type NarrationEngine = "native" | "browser" | "unavailable";

export interface NarrationStatus {
  readonly engine: NarrationEngine;
  readonly label: string;
}

let browserGeneration = 0;

export function splitNarrationText(text: string, maximumCharacters = 190) {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  words.forEach((word) => {
    const candidate = current ? `${current} ${word}` : word;
    if (current && candidate.length > maximumCharacters) {
      chunks.push(current);
      current = word;
    } else {
      current = candidate;
    }
  });
  if (current) chunks.push(current);
  return chunks;
}

export function narrationRate(wordsPerMinute: number) {
  const speed = Number.isFinite(wordsPerMinute) ? wordsPerMinute : 100;
  return Math.min(1.65, Math.max(0.65, speed / 100));
}

async function startBrowserNarration(text: string, language: TypingLanguageCode, wordsPerMinute: number): Promise<NarrationStatus> {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    return { engine: "unavailable", label: "No speech engine is available" };
  }
  const generation = ++browserGeneration;
  window.speechSynthesis.cancel();
  const chunks = splitNarrationText(text);
  if (!chunks.length) return { engine: "unavailable", label: "Enter a narration passage first" };
  const locale = language === "hi" ? "hi-IN" : "en-IN";
  const voices = window.speechSynthesis.getVoices();
  // Do not silently send narration to a remote speech provider through a
  // browser voice advertised as local/offline.
  const matchingVoice = voices.find((voice) => voice.localService === true && voice.lang.toLocaleLowerCase().startsWith(language));
  if (!matchingVoice) {
    return { engine: "unavailable", label: `A local ${language === "hi" ? "Hindi" : "English"} browser narration voice is not installed. Import licensed audio instead.` };
  }

  const speakChunk = (index: number) => {
    if (generation !== browserGeneration || index >= chunks.length) return;
    const utterance = new window.SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = locale;
    utterance.rate = narrationRate(wordsPerMinute);
    utterance.volume = 1;
    if (matchingVoice) utterance.voice = matchingVoice;
    utterance.onend = () => speakChunk(index + 1);
    utterance.onerror = () => speakChunk(index + 1);
    window.speechSynthesis.speak(utterance);
  };
  speakChunk(0);
  return { engine: "browser", label: `${matchingVoice.name} · approximate narration pace` };
}

export async function startStenographyNarration(text: string, language: TypingLanguageCode, wordsPerMinute: number): Promise<NarrationStatus> {
  return startBrowserNarration(text, language, wordsPerMinute);
}

export async function stopStenographyNarration() {
  browserGeneration += 1;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

export async function testStenographyNarration(language: TypingLanguageCode) {
  const text = language === "hi"
    ? "भाषायंत्र की आवाज़ जाँच सफल है। अब आप श्रुतलेख शुरू कर सकते हैं।"
    : "BhashaYantra voice check is working. You can now start the dictation.";
  return startStenographyNarration(text, language, 80);
}

export async function openWindowsSpeechSettings() {
  // A web page cannot launch the Windows settings application.
  return false;
}
