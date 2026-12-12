export type TypingFeedbackTone = "error" | "success" | "preview" | "key" | "backspace" | "tick" | "finish";

export interface TypingFeedbackOptions { readonly volume?: number }

let sharedContext: AudioContext | undefined;
let pendingResume: { readonly context: AudioContext; readonly promise: Promise<void> } | undefined;
let feedbackGeneration = 0;
const lastPlayedAt = new Map<TypingFeedbackTone, number>();
const MAX_ACTIVE_VOICES = 4;
const MIN_INTERVAL_MS: Record<TypingFeedbackTone, number> = { error: 95, success: 120, preview: 180, key: 24, backspace: 40, tick: 900, finish: 300 };

interface FeedbackVoice {
  readonly oscillator: OscillatorNode;
  readonly gain: GainNode;
  readonly filter: BiquadFilterNode;
  readonly cleanup: () => void;
}

const activeVoices = new Set<FeedbackVoice>();

const TONES: Record<TypingFeedbackTone, {
  readonly type: OscillatorType;
  readonly startFrequency: number;
  readonly endFrequency: number;
  readonly peakGain: number;
  readonly duration: number;
  readonly lowPass: number;
}> = {
  error: { type: "sine", startFrequency: 154, endFrequency: 132, peakGain: 0.009, duration: 0.115, lowPass: 540 },
  success: { type: "sine", startFrequency: 470, endFrequency: 515, peakGain: 0.009, duration: 0.105, lowPass: 1_050 },
  preview: { type: "sine", startFrequency: 330, endFrequency: 360, peakGain: 0.007, duration: 0.12, lowPass: 820 },
  key: { type: "triangle", startFrequency: 880, endFrequency: 430, peakGain: 0.014, duration: 0.038, lowPass: 2_200 },
  backspace: { type: "triangle", startFrequency: 360, endFrequency: 180, peakGain: 0.012, duration: 0.055, lowPass: 1_250 },
  tick: { type: "sine", startFrequency: 660, endFrequency: 640, peakGain: 0.012, duration: 0.08, lowPass: 1_500 },
  finish: { type: "sine", startFrequency: 523, endFrequency: 784, peakGain: 0.017, duration: 0.28, lowPass: 1_800 },
};

async function ensureRunningContext(generation: number): Promise<AudioContext | undefined> {
  try {
    if (typeof window === "undefined" || !window.AudioContext) return undefined;
    const AudioContextClass = window.AudioContext;
    if (sharedContext?.state === "closed") {
      // A browser/device may close a context; stale nodes must not leak into its replacement.
      for (const voice of [...activeVoices]) voice.cleanup();
      sharedContext = undefined;
      pendingResume = undefined;
    }
    sharedContext ??= new AudioContextClass();
    const context = sharedContext;
    if (context.state !== "running") {
      if (!pendingResume || pendingResume.context !== context) pendingResume = { context, promise: context.resume() };
      const resume = pendingResume;
      try { await resume.promise; }
      finally { if (pendingResume === resume) pendingResume = undefined; }
    }
    return generation === feedbackGeneration && context === sharedContext && context.state === "running" ? context : undefined;
  } catch {
    // Autoplay restrictions, unavailable devices and failed resume are optional feedback failures.
    return undefined;
  }
}

/** Call from a user gesture; the browser may still refuse to enable playback. */
export async function armTypingFeedback(): Promise<boolean> {
  return Boolean(await ensureRunningContext(feedbackGeneration));
}

/** No microphone, remote sample, provider request or persisted audio preference. */
export async function playTypingFeedback(tone: TypingFeedbackTone, options: TypingFeedbackOptions = {}): Promise<boolean> {
  const requestedVolume = options.volume ?? 1;
  const volume = Number.isFinite(requestedVolume) ? Math.max(0, Math.min(1, requestedVolume)) : 0;
  if (volume === 0 || !Object.hasOwn(TONES, tone)) return false;
  const generation = feedbackGeneration;
  const context = await ensureRunningContext(generation);
  if (!context || generation !== feedbackGeneration || activeVoices.size >= MAX_ACTIVE_VOICES) return false;
  let voice: FeedbackVoice | undefined;
  const createdNodes: AudioNode[] = [];
  try {
    const playedAt = performance.now();
    const previous = lastPlayedAt.get(tone);
    if (!Number.isFinite(playedAt) || (previous !== undefined && playedAt - previous < MIN_INTERVAL_MS[tone])) return false;
    const profile = TONES[tone];
    const oscillator = context.createOscillator();
    createdNodes.push(oscillator);
    const gain = context.createGain();
    createdNodes.push(gain);
    const filter = context.createBiquadFilter();
    createdNodes.push(filter);
    const now = context.currentTime;
    const peakGain = Math.max(0.000_001, profile.peakGain * volume);
    const floorGain = Math.min(0.000_1, peakGain / 10);
    oscillator.type = profile.type;
    oscillator.frequency.setValueAtTime(profile.startFrequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(profile.endFrequency, now + profile.duration);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(profile.lowPass, now);
    filter.Q.setValueAtTime(0.35, now);
    gain.gain.setValueAtTime(floorGain, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + Math.min(0.018, profile.duration / 3));
    gain.gain.exponentialRampToValueAtTime(floorGain, now + profile.duration);
    oscillator.connect(gain);
    gain.connect(filter);
    filter.connect(context.destination);
    let disconnected = false;
    const cleanup = () => {
      if (disconnected) return;
      disconnected = true;
      if (voice) activeVoices.delete(voice);
      for (const node of createdNodes) {
        try { node.disconnect(); } catch { /* A closed audio device needs no further cleanup. */ }
      }
    };
    voice = { oscillator, gain, filter, cleanup };
    activeVoices.add(voice);
    oscillator.addEventListener("ended", cleanup, { once: true });
    oscillator.start(now);
    oscillator.stop(now + profile.duration + 0.01);
    lastPlayedAt.set(tone, playedAt);
    return true;
  } catch {
    if (voice) {
      try { voice.oscillator.stop(); } catch { /* It may not have started. */ }
      voice.cleanup();
    } else {
      for (const node of createdNodes) {
        try { node.disconnect(); } catch { /* Best-effort cleanup of partially created voices. */ }
      }
    }
    return false;
  }
}

/** Reset/unmount/mute invalidates pending resume callbacks and stops active voices. */
export function cancelTypingFeedback(): void {
  feedbackGeneration += 1;
  lastPlayedAt.clear();
  for (const voice of [...activeVoices]) {
    try { voice.oscillator.stop(); } catch { /* A voice may already have ended. */ }
    voice.cleanup();
  }
}
