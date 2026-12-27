import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  AudioLines,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileAudio,
  Gavel,
  Headphones,
  LockKeyhole,
  Mic2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Square,
  Target,
  Volume2,
  VolumeX,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { SelectionGroup, SelectionSurface } from "@/components/ui/selection-surface";
import { pauseSessionClock, readSessionClock, resumeSessionClock, sessionDeadlineMs, startSessionClock, type SessionClock } from "@/application/session-clock";
import { AUDIO_FILE_LIMIT, audioFileError, audioMediaType, boundWorkspaceText, localAudioUrl, RECORDING_DURATION_LIMIT_MS, WORKSPACE_TEXT_LIMIT } from "@/application/workspace-input";
import {
  openWindowsSpeechSettings,
  startStenographyNarration,
  stopStenographyNarration,
  testStenographyNarration,
  type NarrationStatus,
} from "@/application/stenography-audio";
import {
  buildOriginalStenographyScript,
  STENOGRAPHY_PROFILES,
  type StenographyEnvironment,
  type StenographyProfile,
} from "@/domain/stenography/stenography-profiles";
import {
  calculateTranscriptWpm,
  scoreTranscript,
  tokenizeStenographyText,
  type TranscriptScore,
} from "@/domain/stenography/stenography-engine";
import type { TypingLanguageCode } from "@/domain/typing/typing-profiles";
import "./stenography-workspace.css";

type SessionPhase = "setup" | "countdown" | "dictation" | "paused" | "transcription" | "result";
type SessionMode = "exam-simulation" | "listen-type";

function canEditTranscript(phase: SessionPhase, mode: SessionMode) {
  return phase === "transcription" || (mode === "listen-type" && phase === "dictation");
}

interface StenographyAttempt {
  readonly id: number;
  readonly profileId: string;
  readonly title: string;
  readonly environment: StenographyEnvironment;
  readonly speed: number;
  readonly accuracy: number;
  readonly transcriptWpm: number;
  readonly createdAt: string;
}

const ATTEMPT_KEY = "bhashayantra:stenography-attempts-v2";

function loadAttempts(): readonly StenographyAttempt[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(ATTEMPT_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is StenographyAttempt => Boolean(item && typeof item === "object" && "profileId" in item)) : [];
  } catch {
    return [];
  }
}

function loadBoolean(key: string, fallback: boolean) {
  const value = localStorage.getItem(key);
  return value === null ? fallback : value === "true";
}

function formatTime(totalSeconds: number) {
  const minutes = Math.floor(Math.max(0, totalSeconds) / 60).toString().padStart(2, "0");
  const seconds = (Math.max(0, totalSeconds) % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function phaseLabel(phase: SessionPhase) {
  if (phase === "countdown") return "Preparing";
  if (phase === "dictation") return "Dictation live";
  if (phase === "paused") return "Practice paused";
  if (phase === "transcription") return "Transcription live";
  if (phase === "result") return "Session scored";
  return "Ready to begin";
}

export function StenographyWorkspace({ defaultLanguage }: { readonly defaultLanguage: TypingLanguageCode }) {
  const defaultProfile = STENOGRAPHY_PROFILES.find((item) => item.language === defaultLanguage && item.verification === "practice") ?? STENOGRAPHY_PROFILES[0];
  const [profileId, setProfileId] = useState(defaultProfile.id);
  const profile: StenographyProfile = STENOGRAPHY_PROFILES.find((item) => item.id === profileId) ?? defaultProfile;
  const script = useMemo(() => buildOriginalStenographyScript(profile), [profile]);
  const [phase, setPhase] = useState<SessionPhase>("setup");
  const [countdown, setCountdown] = useState(3);
  const [dictationRemaining, setDictationRemaining] = useState(profile.dictationSeconds);
  const [transcriptionRemaining, setTranscriptionRemaining] = useState(profile.transcriptionSeconds);
  const [transcript, setTranscript] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(() => loadBoolean("bhashayantra:steno:voice-v1", true));
  const [sessionMode, setSessionMode] = useState<SessionMode>(() => localStorage.getItem("bhashayantra:steno:mode-v1") === "listen-type" ? "listen-type" : "exam-simulation");
  const [narrationStatus, setNarrationStatus] = useState<NarrationStatus>({ engine: "unavailable", label: "Run voice test before the session" });
  const [audioMessage, setAudioMessage] = useState("Run Voice test or import a human recording before starting");
  const [score, setScore] = useState<TranscriptScore | null>(null);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<readonly StenographyAttempt[]>(loadAttempts);
  const attemptsRef = useRef(attempts);
  attemptsRef.current = attempts;
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioName, setAudioName] = useState("");
  const [audioDuration, setAudioDuration] = useState<number>();
  const [isRecording, setIsRecording] = useState(false);
  const [sessionRevision, setSessionRevision] = useState(0);
  const [transcriptionElapsed, setTranscriptionElapsed] = useState(1);
  const mountedRef = useRef(true);
  const phaseRef = useRef<SessionPhase>("setup");
  const sessionEpochRef = useRef(0);
  const playbackEpochRef = useRef(0);
  const countdownClockRef = useRef<SessionClock | null>(null);
  const dictationClockRef = useRef<SessionClock | null>(null);
  const transcriptionClockRef = useRef<SessionClock | null>(null);
  const transcriptValueRef = useRef("");
  const audioInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const transcriptRef = useRef<HTMLTextAreaElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingBytesRef = useRef(0);
  const recordingEpochRef = useRef(0);
  const recordingActiveRef = useRef(false);
  const recordingClockRef = useRef<SessionClock | null>(null);
  const recordingTimerRef = useRef<number | undefined>(undefined);
  const recordingStopMessageRef = useRef<string | null>(null);

  const strictExamMode = sessionMode === "exam-simulation";
  const officialProfile = profile.verification === "official-reference";
  const officialMode = officialProfile && strictExamMode;
  const transcriptEnabled = canEditTranscript(phase, sessionMode);
  const pausedDraft = sessionMode === "listen-type" && phase === "paused";
  const audioReady = Boolean(audioUrl) || (voiceEnabled && narrationStatus.engine !== "unavailable");
  const audioSourceStatus = audioUrl ? "native" : narrationStatus.engine;
  const dictationProgress = Math.round((1 - dictationRemaining / profile.dictationSeconds) * 100);
  const refreshActiveClock = useEffectEvent(refreshSessionClock);
  const checkRecordingDeadline = useEffectEvent(enforceRecordingDeadline);
  const releaseSessionResources = useEffectEvent(() => {
    stopPlayback();
    cancelHumanRecording();
  });

  useEffect(() => {
    if (phase !== "countdown" && phase !== "dictation" && phase !== "transcription") return;
    const epoch = sessionEpochRef.current;
    const refresh = () => {
      if (mountedRef.current && epoch === sessionEpochRef.current) refreshActiveClock();
    };
    const timer = window.setInterval(refresh, 250);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [phase, sessionRevision]);

  useEffect(() => {
    if (sessionMode === "listen-type" && phase === "dictation") {
      const epoch = sessionEpochRef.current;
      const frame = window.requestAnimationFrame(() => {
        if (mountedRef.current && epoch === sessionEpochRef.current && phaseRef.current === "dictation") transcriptRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [phase, sessionMode]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionEpochRef.current += 1;
      releaseSessionResources();
      countdownClockRef.current = null;
      dictationClockRef.current = null;
      transcriptionClockRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isRecording) return;
    const checkLimit = () => checkRecordingDeadline();
    window.addEventListener("focus", checkLimit);
    document.addEventListener("visibilitychange", checkLimit);
    return () => {
      window.removeEventListener("focus", checkLimit);
      document.removeEventListener("visibilitychange", checkLimit);
    };
  }, [isRecording]);

  function setSessionPhase(nextPhase: SessionPhase) {
    phaseRef.current = nextPhase;
    setPhase(nextPhase);
  }

  function stopPlayback(resetPosition = false) {
    playbackEpochRef.current += 1;
    void stopStenographyNarration();
    audioRef.current?.pause();
    if (resetPosition && audioRef.current) audioRef.current.currentTime = 0;
  }

  async function startPlayback(epoch: number) {
    const playbackEpoch = ++playbackEpochRef.current;
    const current = () => mountedRef.current && epoch === sessionEpochRef.current && playbackEpoch === playbackEpochRef.current && phaseRef.current === "dictation";
    if (audioUrl) {
      const audio = audioRef.current;
      try {
        if (!audio) throw new Error("Audio player is not ready");
        await audio.play();
        if (!current()) {
          if (!mountedRef.current || phaseRef.current !== "dictation" || audio !== audioRef.current) audio.pause();
          return false;
        }
        setAudioMessage(`Playing imported audio: ${audioName}`);
        return true;
      } catch {
        if (current()) setAudioMessage("Imported audio could not start. Use the player controls and try again.");
        return false;
      }
    }
    if (!voiceEnabled) {
      setAudioMessage("Narration is off. Turn on Local voice or import an audio file.");
      return false;
    }
    setAudioMessage("Starting narration…");
    try {
      const status = await startStenographyNarration(script, profile.language, profile.dictationWpm);
      if (!current()) return false;
      setNarrationStatus(status);
      setAudioMessage(status.engine === "unavailable" ? status.label : `Playing through ${status.label}`);
      return status.engine !== "unavailable";
    } catch {
      if (current()) setAudioMessage("Narration could not start. Run Voice test or import a human recording.");
      return false;
    }
  }

  function resetSession(nextProfile = profile, preserveAudioMessage = false) {
    sessionEpochRef.current += 1;
    setSessionRevision(sessionEpochRef.current);
    countdownClockRef.current = null;
    dictationClockRef.current = null;
    transcriptionClockRef.current = null;
    transcriptValueRef.current = "";
    setSessionPhase("setup");
    setCountdown(3);
    setDictationRemaining(nextProfile.dictationSeconds);
    setTranscriptionRemaining(nextProfile.transcriptionSeconds);
    setTranscript("");
    setTranscriptionElapsed(1);
    setScore(null);
    setScoreError(null);
    stopPlayback(true);
    cancelHumanRecording();
    if (!preserveAudioMessage) {
      setAudioMessage(audioUrl ? `Human recording ready: ${audioName}` : narrationStatus.engine === "unavailable" ? "Run Voice test or import a human recording before starting" : `Audio ready through ${narrationStatus.label}`);
    }
  }

  function chooseProfile(nextId: string) {
    const nextProfile = STENOGRAPHY_PROFILES.find((item) => item.id === nextId) ?? profile;
    const languageChanged = nextProfile.language !== profile.language && !audioUrl;
    if (nextProfile.language !== profile.language && !audioUrl) {
      setNarrationStatus({ engine: "unavailable", label: "Run voice test before the session" });
    }
    setProfileId(nextProfile.id);
    resetSession(nextProfile);
    if (languageChanged) {
      setAudioMessage(`Test an installed ${nextProfile.language === "hi" ? "Hindi" : "English"} voice or import a human recording before starting`);
    }
  }

  function chooseEnvironment(environment: StenographyEnvironment) {
    const nextProfile = STENOGRAPHY_PROFILES.find((item) => item.environment === environment && item.language === profile.language)
      ?? STENOGRAPHY_PROFILES.find((item) => item.environment === environment)
      ?? profile;
    chooseProfile(nextProfile.id);
  }

  function startSession() {
    if (isRecording) return;
    if (!audioReady) {
      setAudioMessage("Audio is not ready. Run Voice test successfully or import a human recording first.");
      return;
    }
    resetSession(profile);
    const now = performance.now();
    const useCountdown = loadBoolean("bhashayantra:steno:countdown-v1", true);
    if (useCountdown) {
      countdownClockRef.current = startSessionClock(3, now);
      setSessionPhase("countdown");
    } else {
      startDictation(now, now);
    }
  }

  function playCurrentDictation() {
    const epoch = sessionEpochRef.current;
    const playback = startPlayback(epoch);
    const playbackEpoch = playbackEpochRef.current;
    void playback.then((started) => {
      if (!started && mountedRef.current && epoch === sessionEpochRef.current && playbackEpoch === playbackEpochRef.current && phaseRef.current === "dictation") resetSession(profile, true);
    });
  }

  function startDictation(startedAtMs: number, nowMs: number) {
    countdownClockRef.current = null;
    dictationClockRef.current = startSessionClock(profile.dictationSeconds, startedAtMs);
    setCountdown(0);
    setSessionPhase("dictation");
    refreshSessionClock(nowMs);
    if ((phaseRef.current as SessionPhase) === "dictation") playCurrentDictation();
  }

  function measuredTypingSeconds(nowMs: number) {
    const dictationMs = sessionMode === "listen-type" && dictationClockRef.current
      ? readSessionClock(dictationClockRef.current, nowMs).elapsedMs : 0;
    const transcriptionMs = transcriptionClockRef.current
      ? readSessionClock(transcriptionClockRef.current, nowMs).elapsedMs : 0;
    return Math.max(1, (dictationMs + transcriptionMs) / 1000);
  }

  function refreshSessionClock(nowMs = performance.now()) {
    if (phaseRef.current === "countdown" && countdownClockRef.current) {
      const sample = readSessionClock(countdownClockRef.current, nowMs);
      countdownClockRef.current = sample.clock;
      setCountdown(sample.remainingSeconds ?? 0);
      if (sample.expired) startDictation(sessionDeadlineMs(sample.clock) ?? nowMs, nowMs);
      return;
    }
    if (phaseRef.current === "dictation" && dictationClockRef.current) {
      const sample = readSessionClock(dictationClockRef.current, nowMs);
      dictationClockRef.current = sample.clock;
      setDictationRemaining(sample.remainingSeconds ?? 0);
      setTranscriptionElapsed(measuredTypingSeconds(nowMs));
      if (sample.expired) beginTranscriptionAt(sessionDeadlineMs(sample.clock) ?? nowMs, nowMs);
      return;
    }
    if (phaseRef.current === "transcription" && transcriptionClockRef.current) {
      const sample = readSessionClock(transcriptionClockRef.current, nowMs);
      transcriptionClockRef.current = sample.clock;
      setTranscriptionRemaining(sample.remainingSeconds ?? 0);
      setTranscriptionElapsed(measuredTypingSeconds(nowMs));
      if (sample.expired) finishTranscript(nowMs, false);
    }
  }

  function pauseSession() {
    if (officialMode || phaseRef.current !== "dictation") return;
    const now = performance.now();
    refreshSessionClock(now);
    if (phaseRef.current !== "dictation" || !dictationClockRef.current) return;
    dictationClockRef.current = pauseSessionClock(dictationClockRef.current, now);
    setTranscriptionElapsed(measuredTypingSeconds(now));
    setSessionPhase("paused");
    stopPlayback();
    setAudioMessage("Audio paused. Resume restarts local narration from the beginning.");
  }

  function resumeSession() {
    if (phaseRef.current !== "paused" || !dictationClockRef.current) return;
    const now = performance.now();
    dictationClockRef.current = resumeSessionClock(dictationClockRef.current, now);
    setSessionPhase("dictation");
    refreshSessionClock(now);
    if ((phaseRef.current as SessionPhase) === "dictation") playCurrentDictation();
  }

  function beginTranscription() {
    if (phaseRef.current !== "dictation") return;
    const now = performance.now();
    refreshSessionClock(now);
    if (phaseRef.current === "dictation") beginTranscriptionAt(now, now);
  }

  function beginTranscriptionAt(startedAtMs: number, nowMs: number) {
    if (dictationClockRef.current) dictationClockRef.current = pauseSessionClock(dictationClockRef.current, startedAtMs);
    transcriptionClockRef.current = startSessionClock(profile.transcriptionSeconds, startedAtMs);
    stopPlayback();
    setSessionPhase("transcription");
    refreshSessionClock(nowMs);
    const epoch = sessionEpochRef.current;
    window.requestAnimationFrame(() => {
      if (mountedRef.current && epoch === sessionEpochRef.current && phaseRef.current === "transcription") transcriptRef.current?.focus();
    });
  }

  function finishTranscript(nowMs = performance.now(), reconcileDeadline = true) {
    if (reconcileDeadline) refreshSessionClock(nowMs);
    const currentPhase = phaseRef.current;
    if (currentPhase !== "transcription" && !(sessionMode === "listen-type" && (currentPhase === "dictation" || currentPhase === "paused"))) return;
    const measuredSeconds = measuredTypingSeconds(nowMs);
    if (dictationClockRef.current) dictationClockRef.current = pauseSessionClock(dictationClockRef.current, nowMs);
    if (transcriptionClockRef.current) transcriptionClockRef.current = pauseSessionClock(transcriptionClockRef.current, nowMs);
    setTranscriptionElapsed(measuredSeconds);
    setSessionPhase("result");
    stopPlayback();
    let nextScore: TranscriptScore;
    try {
      nextScore = scoreTranscript(script, transcriptValueRef.current);
    } catch (error) {
      setScore(null);
      setScoreError(error instanceof RangeError ? error.message : "The transcript could not be scored. Your transcript remains visible; no score was saved.");
      return;
    }
    setScoreError(null);
    const attempt: StenographyAttempt = {
      id: Date.now(), profileId: profile.id, title: profile.name, environment: profile.environment,
      speed: profile.dictationWpm, accuracy: nextScore.accuracy,
      transcriptWpm: calculateTranscriptWpm(nextScore.typedWords, measuredSeconds), createdAt: new Date().toISOString(),
    };
    const nextAttempts = [attempt, ...attemptsRef.current].slice(0, 12);
    attemptsRef.current = nextAttempts;
    setScore(nextScore);
    setAttempts(nextAttempts);
    localStorage.setItem(ATTEMPT_KEY, JSON.stringify(nextAttempts));
  }

  function changeTranscript(value: string, epoch: number) {
    if (epoch !== sessionEpochRef.current) return;
    refreshSessionClock();
    if (!canEditTranscript(phaseRef.current, sessionMode)) return;
    const nextTranscript = boundWorkspaceText(value);
    transcriptValueRef.current = nextTranscript;
    setTranscript(nextTranscript);
  }

  function createPlaybackUrl(source: Blob) {
    const url = URL.createObjectURL(source);
    const playback = localAudioUrl(url, window.location.origin);
    if (!playback) {
      URL.revokeObjectURL(url);
      setAudioMessage("Unable to open local audio in this browser.");
    }
    return playback;
  }

  function chooseAudio(file: File | undefined) {
    if (!file) return;
    const error = audioFileError(file);
    if (error) {
      setAudioMessage(error);
      return;
    }
    const playback = createPlaybackUrl(file.slice(0, file.size, audioMediaType(file)));
    if (!playback) return;
    resetSession(profile);
    setAudioUrl(playback);
    setAudioName(file.name);
    setAudioDuration(undefined);
    setVoiceEnabled(false);
    setAudioMessage(`Human recording ready: ${file.name}`);
  }

  function clearRecordingTimer() {
    if (recordingTimerRef.current !== undefined) window.clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = undefined;
  }

  function cancelHumanRecording() {
    recordingEpochRef.current += 1;
    recordingActiveRef.current = false;
    clearRecordingTimer();
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    recorderRef.current = null;
    recordingStreamRef.current = null;
    recordingClockRef.current = null;
    recordingChunksRef.current = [];
    recordingBytesRef.current = 0;
    recordingStopMessageRef.current = null;
    if (mountedRef.current) setIsRecording(false);
  }

  function enforceRecordingDeadline() {
    if (!recordingClockRef.current) return;
    const sample = readSessionClock(recordingClockRef.current, performance.now());
    recordingClockRef.current = sample.clock;
    if (sample.expired) stopHumanRecording("Recording stopped at the 10-minute limit.");
  }

  async function startHumanRecording() {
    if (recordingActiveRef.current || phaseRef.current !== "setup") return;
    if (!navigator.mediaDevices?.getUserMedia || !("MediaRecorder" in window)) {
      setAudioMessage("Microphone recording is not available on this device. Import an original or licensed audio file instead.");
      return;
    }
    cancelHumanRecording();
    const epoch = recordingEpochRef.current;
    recordingActiveRef.current = true;
    setIsRecording(true);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || epoch !== recordingEpochRef.current || phaseRef.current !== "setup") {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      const current = () => mountedRef.current && epoch === recordingEpochRef.current && recorder === recorderRef.current;
      recorder.ondataavailable = (event) => {
        if (!current() || !event.data.size) return;
        if (recordingClockRef.current && performance.now() > (sessionDeadlineMs(recordingClockRef.current) ?? Infinity)) {
          stopHumanRecording("Recording stopped at the 10-minute limit.");
          return;
        }
        if (recordingBytesRef.current + event.data.size > AUDIO_FILE_LIMIT) {
          stopHumanRecording("Recording stopped at the 25 MB limit.");
          return;
        }
        recordingChunksRef.current.push(event.data);
        recordingBytesRef.current += event.data.size;
        if (recordingBytesRef.current === AUDIO_FILE_LIMIT) stopHumanRecording("Recording stopped at the 25 MB limit.");
      };
      recorder.onstop = () => {
        stream?.getTracks().forEach((track) => track.stop());
        if (!current()) return;
        clearRecordingTimer();
        const blob = new Blob(recordingChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        const stopMessage = recordingStopMessageRef.current;
        recorderRef.current = null;
        recordingClockRef.current = null;
        recordingChunksRef.current = [];
        recordingBytesRef.current = 0;
        recordingActiveRef.current = false;
        setIsRecording(false);
        recordingStreamRef.current = null;
        if (!blob.size) {
          setAudioMessage(stopMessage ?? "No audio was captured. Try recording again or import an audio file.");
          return;
        }
        const playback = createPlaybackUrl(blob);
        if (!playback) return;
        stopPlayback(true);
        setAudioUrl(playback);
        setAudioName(`${profile.shortName.replace(/\s+/gu, "-").toLocaleLowerCase()}-human-recording.webm`);
        setAudioDuration(undefined);
        setVoiceEnabled(false);
        setAudioMessage(stopMessage ?? "Human recording captured locally. Check its duration, play it back, then start the session.");
      };
      recorder.onerror = () => {
        if (!current()) return;
        cancelHumanRecording();
        setAudioMessage("Microphone recording failed. Try again or import an audio recording.");
      };
      recordingClockRef.current = startSessionClock(RECORDING_DURATION_LIMIT_MS / 1000, performance.now());
      recorder.start(1000);
      recordingTimerRef.current = window.setInterval(enforceRecordingDeadline, 250);
      setAudioMessage(`Recording a real ${profile.language === "hi" ? "Hindi" : "English"} human voice. Read the original script at ${profile.dictationWpm} WPM.`);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (!mountedRef.current || epoch !== recordingEpochRef.current) return;
      cancelHumanRecording();
      setAudioMessage("Microphone access was denied. Enable microphone permission or import a human recording.");
    }
  }

  function stopHumanRecording(message: string | null = null) {
    if (!recorderRef.current) {
      cancelHumanRecording();
      setAudioMessage("Recording cancelled before microphone access completed.");
      return;
    }
    if (message) recordingStopMessageRef.current = message;
    clearRecordingTimer();
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
  }

  function chooseLanguage(language: TypingLanguageCode) {
    const next = STENOGRAPHY_PROFILES.find((item) => item.language === language && item.environment === profile.environment && item.verification === "practice")
      ?? STENOGRAPHY_PROFILES.find((item) => item.language === language)
      ?? profile;
    chooseProfile(next.id);
  }

  function chooseSessionMode(nextMode: SessionMode) {
    setSessionMode(nextMode);
    localStorage.setItem("bhashayantra:steno:mode-v1", nextMode);
    resetSession(profile);
  }

  async function testVoice() {
    const epoch = sessionEpochRef.current;
    stopPlayback();
    const playbackEpoch = playbackEpochRef.current;
    setAudioMessage("Testing the installed voice…");
    try {
      const status = await testStenographyNarration(profile.language);
      if (!mountedRef.current || epoch !== sessionEpochRef.current || playbackEpoch !== playbackEpochRef.current) return;
      setNarrationStatus(status);
      setAudioMessage(status.engine === "unavailable" ? status.label : `Voice test started through ${status.label}`);
    } catch {
      if (mountedRef.current && epoch === sessionEpochRef.current && playbackEpoch === playbackEpochRef.current) setAudioMessage("Voice test could not start. Import a human recording or try another installed voice.");
    }
  }

  async function openSpeechSettings() {
    const opened = await openWindowsSpeechSettings();
    if (!mountedRef.current) return;
    setAudioMessage(opened
      ? "Windows Speech settings opened. Install the matching language voice, then run Voice test again."
      : "Open Windows Settings > Time & language > Speech, install the matching voice, then run Voice test again.");
  }

  return (
    <section className="steno-studio steno-exam-studio steno-premium" data-phase={phase}>
      <header className="steno-hero">
        <div><span className="page-eyebrow"><AudioLines aria-hidden="true" /> Dictation & transcription</span><h1><span className="steno-title-mask"><span>Stenography studio</span></span></h1><p>Practise dictation with original scripts, then transcribe the passage. Each phase has its own timer.</p></div>
        <div className="steno-hero-meta"><span className="steno-local-note"><ShieldCheck aria-hidden="true" /> Local practice workspace</span><div className={`steno-session-status ${phase}`} role="status"><span aria-hidden="true" />{scoreError ? "Result unavailable" : phase === "setup" ? isRecording ? "Recording audio" : audioReady ? phaseLabel(phase) : "Audio setup needed" : phaseLabel(phase)}</div>{(phase === "setup" || phase === "result") && <Button onClick={startSession} disabled={!audioReady || isRecording} title={audioReady ? "Start the selected timed session" : "Test a local voice or import audio first"}><Play aria-hidden="true" /> Begin session</Button>}</div>
      </header>

      <section className="steno-briefing" aria-labelledby="steno-briefing-title">
        <div className="steno-section-heading"><div><span className="steno-step-label">01 / Session setup</span><h2 id="steno-briefing-title">Practice environment</h2></div><span>Choose a courtroom or office script</span></div>
        <SelectionGroup><div className="steno-environment-grid" role="group" aria-label="Practice environment">
          <button type="button" aria-pressed={profile.environment === "courtroom"} className={profile.environment === "courtroom" ? "active" : ""} onClick={() => chooseEnvironment("courtroom")} disabled={phase !== "setup" && phase !== "result"}>{profile.environment === "courtroom" && <SelectionSurface id="environment" className="steno-environment-selection" />}<Gavel aria-hidden="true" /><span><strong>Courtroom</strong><em>Orders, evidence, registry and hearing vocabulary</em></span><span className="steno-selection-dot" aria-hidden="true">{profile.environment === "courtroom" && <CheckCircle2 />}</span></button>
          <button type="button" aria-pressed={profile.environment === "office"} className={profile.environment === "office" ? "active" : ""} onClick={() => chooseEnvironment("office")} disabled={phase !== "setup" && phase !== "result"}>{profile.environment === "office" && <SelectionSurface id="environment" className="steno-environment-selection" />}<Building2 aria-hidden="true" /><span><strong>Government office</strong><em>Noting, dispatch, review and public-service vocabulary</em></span><span className="steno-selection-dot" aria-hidden="true">{profile.environment === "office" && <CheckCircle2 />}</span></button>
        </div></SelectionGroup>

        <SelectionGroup><div className="steno-session-mode" role="group" aria-label="Stenography session mode">
          <button type="button" aria-pressed={sessionMode === "exam-simulation"} className={sessionMode === "exam-simulation" ? "active" : ""} onClick={() => chooseSessionMode("exam-simulation")} disabled={phase !== "setup" && phase !== "result"}>{sessionMode === "exam-simulation" && <SelectionSurface id="session-mode" className="steno-mode-selection" />}<LockKeyhole aria-hidden="true" /><span><strong>Exam simulation</strong><small>Shorthand first. The typing pad unlocks after dictation.</small></span></button>
          <button type="button" aria-pressed={sessionMode === "listen-type"} className={sessionMode === "listen-type" ? "active" : ""} onClick={() => chooseSessionMode("listen-type")} disabled={phase !== "setup" && phase !== "result"}>{sessionMode === "listen-type" && <SelectionSurface id="session-mode" className="steno-mode-selection" />}<Headphones aria-hidden="true" /><span><strong>Listen & type</strong><small>Listen and transcribe together, with practice controls.</small></span></button>
        </div></SelectionGroup>

        <div className="steno-profile-console">
          <label className="steno-language-select"><span>Dictation language</span><select value={profile.language} disabled={phase !== "setup" && phase !== "result"} onChange={(event) => chooseLanguage(event.target.value as TypingLanguageCode)}><option value="hi">Hindi</option><option value="en">English</option></select></label>
          <label className="steno-profile-select"><span>Exam / practice profile · {STENOGRAPHY_PROFILES.filter((item) => item.language === profile.language).length} available</span><select value={profile.id} disabled={phase !== "setup" && phase !== "result"} onChange={(event) => chooseProfile(event.target.value)}><optgroup label="Courtroom practice">{STENOGRAPHY_PROFILES.filter((item) => item.language === profile.language && item.environment === "courtroom" && item.verification === "practice").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup><optgroup label="Government office practice">{STENOGRAPHY_PROFILES.filter((item) => item.language === profile.language && item.environment === "office" && item.verification === "practice").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup><optgroup label="Official-rule simulations">{STENOGRAPHY_PROFILES.filter((item) => item.language === profile.language && item.verification === "official-reference").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup></select></label>
          <div className="steno-timing-metric"><span>Dictation</span><strong>{profile.dictationWpm}<small> WPM</small></strong><em>{profile.dictationSeconds / 60} minutes</em></div>
          <div className="steno-timing-metric"><span>Transcription</span><strong>{profile.transcriptionSeconds / 60}<small> min</small></strong><em>Separate timed phase</em></div>
        </div>

        <div className="steno-rule-strip"><div className={`steno-verification ${officialProfile ? "official" : "practice"}`}><ShieldCheck aria-hidden="true" /><span>{officialProfile ? strictExamMode ? "Official-reference rules" : "Official timing · training entry" : "Guided practice"}</span></div><details><summary>Session rules & provenance</summary><div className="steno-rules-content"><b>{profile.authority}</b><p>{profile.description}</p><ul>{profile.rules.map((rule) => <li key={rule}>{rule}</li>)}</ul>{profile.sourceUrl ? <a href={profile.sourceUrl} target="_blank" rel="noreferrer">{profile.sourceLabel} <ExternalLink aria-hidden="true" /></a> : <span className="original-script-label"><FileAudio aria-hidden="true" /> Original BhashaYantra script</span>}</div></details></div>
      </section>

      <section className="steno-audio-library" aria-label="Dictation audio source">
        <div className="steno-audio-choice"><span className="steno-step-label">02 / Audio source</span><strong>{audioUrl ? "Human recording ready" : voiceEnabled ? "Local system narration" : "Choose an audio source"}</strong><small>{audioUrl ? `${audioName}${audioDuration ? ` · ${Math.round(audioDuration)} sec` : ""}` : "Synthetic narration requires a matching voice installed on this device. Run Voice test below before starting."}</small></div>
        <div className="steno-audio-library-actions"><Button variant="outline" onClick={() => void testVoice()} disabled={phase !== "setup" && phase !== "result"}><Volume2 aria-hidden="true" /> Test local voice</Button><Button variant="outline" onClick={() => audioInputRef.current?.click()} disabled={phase !== "setup" || isRecording}><FileAudio aria-hidden="true" /> Import human audio</Button>{isRecording ? <Button variant="danger" onClick={() => stopHumanRecording()}><Square aria-hidden="true" /> Stop recording</Button> : <Button variant="outline" onClick={() => void startHumanRecording()} disabled={phase !== "setup"}><Mic2 aria-hidden="true" /> Record human voice</Button>}</div>
        <p className="steno-source-feedback" role="status">{audioMessage}</p>
        <div className="steno-audio-evidence"><div className="steno-audio-truth"><span><strong>0</strong> built-in licensed human packs</span><small>No official or competitor recording is bundled. Use an original or licensed recording for real voice.</small></div><details><summary>View original recording script</summary><p lang={profile.language}>{script}</p><small>Target: {profile.dictationWpm} WPM for {profile.dictationSeconds / 60} minutes ({tokenizeStenographyText(script).length} words).</small></details></div>
      </section>

      <ol className="steno-phase-rail" aria-label="Session phases">
        {(["setup", "dictation", "transcription", "result"] as const).map((item, index) => <li aria-current={(phase === item || (phase === "countdown" && item === "dictation") || (phase === "paused" && item === "dictation")) ? "step" : undefined} className={(phase === item || (phase === "countdown" && item === "dictation") || (phase === "paused" && item === "dictation")) ? "active" : ""} key={item}><span aria-hidden="true">{index + 1}</span><b>{item === "setup" ? "Briefing" : item[0].toUpperCase() + item.slice(1)}</b></li>)}
      </ol>

      <div className="steno-workbench exam-phases">
        <article className="dictation-console">
          <div className="panel-kicker"><Headphones aria-hidden="true" /><h2>Dictation console</h2><strong>{formatTime(dictationRemaining)}</strong></div>
          <div className="dictation-stage official-audio-stage">
            <div className="waveform" aria-hidden="true">{Array.from({ length: 34 }, (_, index) => <i key={index} style={{ height: `${18 + ((index * 17) % 58)}%` }} />)}</div>
            {phase === "countdown" ? <><span className="dictation-label">Get ready</span><strong className="countdown-number">{Math.max(1, countdown)}</strong><p>{sessionMode === "listen-type" ? "The typing pad will focus when audio begins." : "Keep your shorthand notebook ready. Transcript entry stays locked."}</p></> : <><span className="dictation-label">{phase === "dictation" ? "Audio in progress" : phase === "transcription" ? "Dictation complete" : "Selected session"}</span><strong>{profile.shortName}</strong><p>{audioUrl ? `Human recording · ${audioName}` : `Original ${profile.language === "hi" ? "Hindi" : "English"} ${profile.environment} script · ${narrationStatus.label}`}</p></>}
          </div>
          <div className={`steno-audio-status ${audioSourceStatus}`}><div className="steno-audio-status-message" role="status"><Volume2 aria-hidden="true" /><span><strong>{audioMessage}</strong><small>Synthetic system narration is not an official exam recording.</small></span></div><div className="steno-voice-actions">{narrationStatus.engine === "unavailable" && !audioUrl && <Button variant="outline" onClick={() => void openSpeechSettings()} disabled={phase !== "setup" && phase !== "result"}>Voice settings</Button>}<Button variant="outline" onClick={() => void testVoice()} disabled={phase !== "setup" && phase !== "result"}><Volume2 aria-hidden="true" /> Voice test</Button></div></div>
          <div className="dictation-progress" role="progressbar" aria-label="Dictation progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={dictationProgress}><span style={{ width: `${dictationProgress}%` }} /></div>
          {audioUrl && <audio ref={audioRef} className="steno-audio" controls={!officialMode} src={audioUrl} onLoadedMetadata={(event) => setAudioDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : undefined)} />}
          <div className="dictation-actions">
            {(phase === "setup" || phase === "result") && <Button onClick={startSession} disabled={!audioReady || isRecording} title={audioReady ? "Start the selected timed session" : "Run Voice test successfully or import audio first"}><Play /> Start session</Button>}
            {phase === "dictation" && !officialMode && <Button variant="outline" onClick={pauseSession}><Pause /> Pause</Button>}
            {phase === "paused" && <Button onClick={resumeSession}><Play /> Resume</Button>}
            {phase === "dictation" && !officialMode && <Button variant="outline" onClick={beginTranscription}><SkipForward /> Begin transcription</Button>}
            <Button variant="outline" onClick={() => resetSession(profile)}><RotateCcw /> Reset</Button>
            <Button variant="outline" onClick={() => audioInputRef.current?.click()} disabled={phase !== "setup" || isRecording}><FileAudio /> Import audio</Button>
            <input ref={audioInputRef} hidden tabIndex={-1} type="file" accept="audio/*" onChange={(event) => chooseAudio(event.target.files?.[0])} />
            <button type="button" aria-pressed={voiceEnabled} className={voiceEnabled ? "steno-inline-voice active" : "steno-inline-voice"} onClick={() => { const next = !voiceEnabled; setVoiceEnabled(next); localStorage.setItem("bhashayantra:steno:voice-v1", String(next)); }} disabled={Boolean(audioUrl) || phase !== "setup"}>{voiceEnabled ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />} Local voice</button>
          </div>
        </article>

        <article className={`transcript-console ${!transcriptEnabled && !pausedDraft && phase !== "result" ? "locked" : ""}`}>
          <div className="panel-kicker"><Square aria-hidden="true" /><h2>{sessionMode === "listen-type" ? "Live typing pad" : "Transcription workstation"}</h2><strong>{phase === "transcription" ? formatTime(transcriptionRemaining) : `${tokenizeStenographyText(transcript).length} words`}</strong></div>
          <div className="steno-transcript-area">{!transcriptEnabled && !pausedDraft && phase !== "result" && <div className="transcript-lock"><span className="steno-lock-icon"><LockKeyhole aria-hidden="true" /></span><strong>{sessionMode === "listen-type" ? "Ready for live typing" : "Shorthand first. Transcription next."}</strong><span>{sessionMode === "listen-type" ? "The typing pad unlocks and receives focus automatically when the audio begins." : "This pad is locked during dictation and opens automatically when the transcription phase begins."}</span></div>}
          <textarea key={sessionRevision} ref={transcriptRef} value={transcript} lang={profile.language} maxLength={WORKSPACE_TEXT_LIMIT} disabled={!transcriptEnabled && !pausedDraft} readOnly={pausedDraft} onChange={(event) => changeTranscript(event.target.value, sessionRevision)} onPaste={(event) => { if (officialMode) event.preventDefault(); }} placeholder={sessionMode === "listen-type" ? "Type here while the dictation plays…" : "Transcription phase will open here…"} aria-label="Stenography transcript" spellCheck={false} /></div>
          <div className="transcript-footer"><span>{pausedDraft ? "Session paused. Resume to continue typing." : transcriptEnabled ? "Draft stays on this device · submit when ready" : "Exam phases are enforced locally."}</span><Button onClick={() => finishTranscript()} disabled={(!transcriptEnabled && !pausedDraft) || !transcript.trim()}><CheckCircle2 /> Submit transcript</Button></div>
        </article>
      </div>

      {scoreError && <p className="steno-source-feedback" role="alert"><strong>Scoring unavailable.</strong> {scoreError}</p>}
      <div className="steno-insights">
        <article className="steno-score-card"><div className="panel-kicker"><Target aria-hidden="true" /><h2>Session result</h2><span className="steno-result-local">Local word comparison</span></div>{score ? <div className="score-summary"><div className="score-ring" style={{ "--score": `${score.accuracy * 3.6}deg` } as CSSProperties}><strong>{score.accuracy}%</strong><span>accuracy</span></div><div className="score-metrics"><span><small>Dictation speed</small><strong>{profile.dictationWpm} WPM</strong></span><span><small>Transcript speed</small><strong>{calculateTranscriptWpm(score.typedWords, transcriptionElapsed)} WPM</strong></span><span><small>Reference / typed</small><strong>{score.expectedWords} / {score.typedWords}</strong></span><span><small>Correct words</small><strong>{score.correct}</strong></span><span><small>Omitted / extra</small><strong>{score.missing} / {score.extra}</strong></span><span><small>Changed words</small><strong>{score.substitutions}</strong></span></div></div> : <div className="empty-score"><Radio aria-hidden="true" /><strong>Your progress, clearly measured.</strong><span>Complete the session to see transcript speed, accuracy and word-level errors.</span></div>}</article>
        <article className="steno-history-card"><div className="panel-kicker"><BarChart3 aria-hidden="true" /><h2>Recent attempts</h2><button type="button" onClick={() => { setAttempts([]); localStorage.removeItem(ATTEMPT_KEY); }} disabled={!attempts.length}>Clear</button></div>{attempts.length ? <div className="steno-attempt-list">{attempts.slice(0, 5).map((attempt) => <div key={attempt.id}><span><strong>{attempt.title}</strong><small>{new Date(attempt.createdAt).toLocaleDateString()} · {attempt.environment}</small></span><b>{attempt.accuracy}%</b><em>{attempt.transcriptWpm} WPM</em></div>)}</div> : <div className="empty-score compact"><Clock3 aria-hidden="true" /><strong>A fresh start.</strong><span>Completed attempts are saved on this device.</span></div>}</article>
      </div>
    </section>
  );
}
