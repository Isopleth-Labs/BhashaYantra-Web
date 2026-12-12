import { typingSourceToUnicode, unicodeToTypingSource } from "@/domain/typing/typing-engine";
import { TYPING_LAYOUT_PROFILES, type ReadyTypingLayoutId, type TypingLanguageCode } from "@/domain/typing/typing-profiles";
import { buildCanonicalLesson, type LessonPracticeMode } from "@/domain/training/curriculum-content";

export type CurriculumStageId = "learn-keys" | "practice-words" | "numeric-entry" | "sentences" | "paragraphs";
export type ExerciseTier = "free" | "pro";

export interface CurriculumDrillBlock {
  readonly label: string;
  readonly purpose: string;
  readonly keys: string;
  readonly target: string;
}

export interface CurriculumExercise {
  readonly id: string;
  readonly layoutId: ReadyTypingLayoutId;
  readonly stageId: CurriculumStageId;
  readonly sequence: number;
  readonly title: string;
  readonly phaseTitle: string;
  readonly moduleTitle: string;
  readonly moduleLesson: number;
  readonly moduleLessonCount: number;
  readonly drillLabel: string;
  readonly objective: string;
  readonly competency: string;
  readonly practiceMode: LessonPracticeMode;
  readonly requiredPasses: number;
  readonly drillBlocks: readonly CurriculumDrillBlock[];
  readonly keys: string;
  readonly target: string;
  readonly focusKeys: readonly string[];
  readonly difficulty: 1 | 2 | 3 | 4 | 5;
  readonly estimatedSeconds: number;
  readonly minimumAccuracy: number;
  readonly targetWpm: number;
  readonly wordCount: number;
  readonly characterCount: number;
  readonly tier: ExerciseTier;
  readonly conversionWarnings: number;
}

export interface CurriculumStage {
  readonly id: CurriculumStageId;
  readonly title: string;
  readonly description: string;
  readonly exercises: readonly CurriculumExercise[];
}

export interface CurriculumCourse {
  readonly id: string;
  readonly layoutId: ReadyTypingLayoutId;
  readonly language: TypingLanguageCode;
  readonly title: string;
  readonly description: string;
  readonly instructions: readonly string[];
  readonly stages: readonly CurriculumStage[];
  readonly exerciseCount: number;
}

const READY_LAYOUT_IDS: readonly ReadyTypingLayoutId[] = [
  "bhashayantra-smart",
  "classic-hindi",
  "inscript",
  "remington-gail",
  "remington-cbi",
  "english-qwerty",
];

const STAGE_DEFINITIONS: readonly {
  readonly id: CurriculumStageId;
  readonly title: string;
  readonly description: string;
  readonly count: number;
  readonly difficulty: 1 | 2 | 3 | 4 | 5;
}[] = [
  { id: "learn-keys", title: "Learn Keys", description: "Build key and finger memory with focused repetitions.", count: 60, difficulty: 1 },
  { id: "practice-words", title: "Practice Words", description: "Build alphabetic control, then master professional and government vocabulary.", count: 200, difficulty: 2 },
  { id: "numeric-entry", title: "Number & Data Entry", description: "Master number-row reach, dates, amounts, records, and professional data fields.", count: 40, difficulty: 2 },
  { id: "sentences", title: "Type Sentences", description: "Develop rhythm, spacing, punctuation, and accuracy.", count: 120, difficulty: 3 },
  { id: "paragraphs", title: "Type Paragraphs", description: "Prepare for sustained office and exam passages.", count: 90, difficulty: 4 },
] as const;

const STAGE_PHASES: Readonly<Record<CurriculumStageId, readonly string[]>> = {
  "learn-keys": ["Orientation", "Finger Control", "Keyboard Coverage", "Mastery Checkpoints"],
  "practice-words": ["Core Vocabulary", "Office Operations", "Government & Legal"],
  "numeric-entry": ["Number Row", "Structured Fields", "Professional Data"],
  sentences: ["Sentence Accuracy", "Administrative Flow", "Timed Composition"],
  paragraphs: ["Document Copy", "Government Passages", "Exam Readiness"],
};

function phaseFor(stageId: CurriculumStageId, index: number, count: number) {
  const phases = STAGE_PHASES[stageId];
  return phases[Math.min(phases.length - 1, Math.floor(index / Math.ceil(count / phases.length)))];
}

function focusKeysFor(value: string) {
  return Array.from(new Set(Array.from(value.toLocaleLowerCase()).filter((key) => /[^\s]/u.test(key)))).slice(0, 12);
}

function prepareLesson(stage: CurriculumStageId, index: number, base: "english-qwerty" | "bhashayantra-smart") {
  const lesson = buildCanonicalLesson(stage, index, base === "english-qwerty");
  return { lesson, target: typingSourceToUnicode(lesson.content, base),
    blocks: lesson.drillBlocks.map(block => ({ ...block, target: typingSourceToUnicode(block.content, base).output })) };
}

const preparedLessons = new Map<string, ReturnType<typeof prepareLesson>>();

function canonicalLesson(stage: CurriculumStageId, index: number, base: "english-qwerty" | "bhashayantra-smart") {
  const key = `${base}/${stage}/${index}`;
  const cached = preparedLessons.get(key);
  if (cached) return cached;
  const prepared = prepareLesson(stage, index, base);
  preparedLessons.set(key, prepared);
  return prepared;
}

function buildExercise(
  layoutId: ReadyTypingLayoutId,
  stage: (typeof STAGE_DEFINITIONS)[number],
  index: number,
): CurriculumExercise {
  const base = layoutId === "english-qwerty" ? "english-qwerty" : "bhashayantra-smart";
  const { lesson, target, blocks } = canonicalLesson(stage.id, index, base);
  const canonicalTarget = target.output;
  const sourceResult = layoutId === base
    ? { output: lesson.content, warnings: [] as const }
    : unicodeToTypingSource(canonicalTarget, layoutId);
  const roundTrip = layoutId === base ? target : typingSourceToUnicode(sourceResult.output, layoutId);
  const keys = sourceResult.output;
  const sequence = index + 1;
  const characterCount = Array.from(keys).length;
  const wordCount = keys.trim() ? keys.trim().split(/\s+/u).length : 0;
  const difficulty = Math.min(5, stage.difficulty + Math.floor(index / Math.max(1, stage.count / 3))) as 1 | 2 | 3 | 4 | 5;
  const moduleLessonCount = stage.id === "learn-keys"
    ? 3
    : stage.id === "numeric-entry"
      ? 4
    : stage.id === "practice-words"
      ? 4
      : stage.id === "paragraphs"
        ? 6
        : 8;
  const moduleLesson = (index % moduleLessonCount) + 1;
  const drillBlocks = blocks.map((block) => {
    const blockSource = layoutId === base
      ? block.content
      : unicodeToTypingSource(block.target, layoutId).output;
    return { label: block.label, purpose: block.purpose, keys: blockSource, target: block.target };
  });

  return {
    id: `${layoutId}-${stage.id}-${String(sequence).padStart(3, "0")}`,
    layoutId,
    stageId: stage.id,
    sequence,
    title: lesson.title,
    phaseTitle: phaseFor(stage.id, index, stage.count),
    moduleTitle: lesson.moduleTitle,
    moduleLesson,
    moduleLessonCount,
    drillLabel: lesson.drillLabel,
    objective: lesson.objective,
    competency: lesson.competency,
    practiceMode: lesson.practiceMode,
    requiredPasses: lesson.requiredPasses,
    drillBlocks,
    keys,
    target: canonicalTarget,
    focusKeys: focusKeysFor(keys),
    difficulty,
    estimatedSeconds: Math.max(45, Math.ceil(characterCount / Math.max(1, lesson.targetWpm * 5) * 60)),
    minimumAccuracy: lesson.minimumAccuracy,
    targetWpm: lesson.targetWpm,
    wordCount,
    characterCount,
    tier: sequence <= 10 ? "free" : "pro",
    conversionWarnings: sourceResult.warnings.length + roundTrip.warnings.length + (roundTrip.output === canonicalTarget ? 0 : 1),
  };
}

const courseCache = new Map<ReadyTypingLayoutId, CurriculumCourse>();

export function getCurriculumCourse(layoutId: ReadyTypingLayoutId): CurriculumCourse {
  const cached = courseCache.get(layoutId);
  if (cached) return cached;

  const profile = TYPING_LAYOUT_PROFILES.find((item) => item.id === layoutId);
  const language: TypingLanguageCode = layoutId === "english-qwerty" ? "en" : "hi";
  const stages = STAGE_DEFINITIONS
    .filter((stage) => stage.id !== "numeric-entry" || layoutId === "english-qwerty")
    .map((stage) => ({
    id: stage.id,
    title: stage.title,
    description: stage.description,
    exercises: Array.from({ length: stage.count }, (_, index) => buildExercise(layoutId, stage, index)),
  }));
  const exerciseCount = stages.reduce((total, stage) => total + stage.exercises.length, 0);
  const course: CurriculumCourse = {
    id: `${layoutId}-complete-course-v1`,
    layoutId,
    language,
    title: `${profile?.name ?? layoutId} Complete Course`,
    description: "A structured original curriculum from key memory to sustained exam-style paragraphs.",
    instructions: [
      "Use the selected keyboard layout for the entire lesson.",
      "Prioritize accuracy before speed and review weak keys after every attempt.",
      layoutId === "english-qwerty"
        ? "Complete key drills, words, numeric data, sentences, and paragraphs in order."
        : "Complete key drills, words, sentences, and paragraphs in order.",
      "Exam notices can change; verify current official rules before a real test.",
    ],
    stages,
    exerciseCount,
  };
  courseCache.set(layoutId, course);
  return course;
}

export function getCurriculumExercise(layoutId: ReadyTypingLayoutId, exerciseId: string) {
  const course = getCurriculumCourse(layoutId);
  return course.stages.flatMap((stage) => stage.exercises).find((exercise) => exercise.id === exerciseId);
}

export function getCurriculumCatalogSummary() {
  const courses = READY_LAYOUT_IDS.map(getCurriculumCourse);
  return {
    courseCount: courses.length,
    exerciseCount: courses.reduce((total, course) => total + course.exerciseCount, 0),
    freeExerciseCount: courses.reduce(
      (total, course) => total + course.stages.flatMap((stage) => stage.exercises).filter((exercise) => exercise.tier === "free").length,
      0,
    ),
  };
}
