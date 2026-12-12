export type AccountWorkspaceRole = "student" | "institute";

export interface StudentWorkspaceProfile {
  readonly displayName: string;
  readonly candidateId: string;
  readonly targetExam: string;
  readonly studyLanguage: "hi" | "en";
}

export interface InstituteWorkspaceProfile {
  readonly instituteName: string;
  readonly instituteCode: string;
  readonly administratorName: string;
  readonly seatLimit: number;
}

export const STUDENT_WORKSPACE_KEY = "bhashayantra:account:student-v1";
export const INSTITUTE_WORKSPACE_KEY = "bhashayantra:account:institute-v1";
export const ACTIVE_WORKSPACE_ROLE_KEY = "bhashayantra:account:role-v1";

export const DEFAULT_STUDENT_WORKSPACE: StudentWorkspaceProfile = {
  displayName: "",
  candidateId: "",
  targetExam: "SSC Stenographer",
  studyLanguage: "hi",
};

export const DEFAULT_INSTITUTE_WORKSPACE: InstituteWorkspaceProfile = {
  instituteName: "",
  instituteCode: "",
  administratorName: "",
  seatLimit: 25,
};

export const WORKSPACE_PERMISSIONS = {
  student: [
    "Personal practice plan",
    "Private attempts and result reports",
    "Personal typing and stenography settings",
  ],
  institute: [
    "Student roster and batches",
    "Institute assignments and lab defaults",
    "Server-verified institute reports",
  ],
} as const satisfies Record<AccountWorkspaceRole, readonly string[]>;

export function isAccountWorkspaceRole(value: unknown): value is AccountWorkspaceRole {
  return value === "student" || value === "institute";
}

export function sanitizeSeatLimit(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_INSTITUTE_WORKSPACE.seatLimit;
  return Math.min(5000, Math.max(1, Math.round(value)));
}

function readWorkspaceFields(key: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // A malformed record must not prevent Settings or the exam result from opening.
  }
  return {};
}

export function readStudentWorkspace(): StudentWorkspaceProfile {
  const fields = readWorkspaceFields(STUDENT_WORKSPACE_KEY);
  const defaults = DEFAULT_STUDENT_WORKSPACE;
  return {
    displayName: typeof fields.displayName === "string" ? fields.displayName : defaults.displayName,
    candidateId: typeof fields.candidateId === "string" ? fields.candidateId : defaults.candidateId,
    targetExam: typeof fields.targetExam === "string" ? fields.targetExam : defaults.targetExam,
    studyLanguage: fields.studyLanguage === "en" || fields.studyLanguage === "hi" ? fields.studyLanguage : defaults.studyLanguage,
  };
}

export function readInstituteWorkspace(): InstituteWorkspaceProfile {
  const fields = readWorkspaceFields(INSTITUTE_WORKSPACE_KEY);
  const defaults = DEFAULT_INSTITUTE_WORKSPACE;
  return {
    instituteName: typeof fields.instituteName === "string" ? fields.instituteName : defaults.instituteName,
    instituteCode: typeof fields.instituteCode === "string" ? fields.instituteCode : defaults.instituteCode,
    administratorName: typeof fields.administratorName === "string" ? fields.administratorName : defaults.administratorName,
    seatLimit: typeof fields.seatLimit === "number" ? sanitizeSeatLimit(fields.seatLimit) : defaults.seatLimit,
  };
}
