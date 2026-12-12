import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_INSTITUTE_WORKSPACE, DEFAULT_STUDENT_WORKSPACE, INSTITUTE_WORKSPACE_KEY,
  isAccountWorkspaceRole, readInstituteWorkspace, readStudentWorkspace, sanitizeSeatLimit, STUDENT_WORKSPACE_KEY,
  WORKSPACE_PERMISSIONS,
} from "./account-workspaces";

afterEach(() => vi.unstubAllGlobals());

describe("account workspaces", () => {
  it("keeps student and institute permissions separate", () => {
    expect(WORKSPACE_PERMISSIONS.student).not.toEqual(WORKSPACE_PERMISSIONS.institute);
    expect(WORKSPACE_PERMISSIONS.student.join(" ")).not.toContain("roster");
    expect(WORKSPACE_PERMISSIONS.institute.join(" ")).toContain("roster");
  });

  it("validates roles and seat limits", () => {
    expect(isAccountWorkspaceRole("student")).toBe(true);
    expect(isAccountWorkspaceRole("admin")).toBe(false);
    expect(sanitizeSeatLimit(0)).toBe(1);
    expect(sanitizeSeatLimit(99999)).toBe(5000);
  });

  it("preserves valid student fields while replacing malformed report fields", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === STUDENT_WORKSPACE_KEY
        ? JSON.stringify({ displayName: null, candidateId: 42, targetExam: "Local practice", studyLanguage: "en", obsolete: true })
        : null,
    });
    const student = readStudentWorkspace();
    expect(student).toEqual({ displayName: "", candidateId: "", targetExam: "Local practice", studyLanguage: "en" });
    expect(student.displayName.trim() || "Local candidate").toBe("Local candidate");
    expect(student.candidateId.trim()).toBe("");
  });

  it("reads legacy partial institute profiles without treating malformed fields as settings", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => key === INSTITUTE_WORKSPACE_KEY
        ? JSON.stringify({ instituteName: "Local lab", administratorName: ["old"], seatLimit: 99_999 })
        : null,
    });
    expect(readInstituteWorkspace()).toEqual({ ...DEFAULT_INSTITUTE_WORKSPACE, instituteName: "Local lab", seatLimit: 5_000 });
    expect(readStudentWorkspace()).toEqual(DEFAULT_STUDENT_WORKSPACE);
  });

  it("uses defaults for invalid JSON, array records, and failed storage reads", () => {
    vi.stubGlobal("localStorage", { getItem: () => "[" });
    expect(readStudentWorkspace()).toEqual(DEFAULT_STUDENT_WORKSPACE);
    vi.stubGlobal("localStorage", { getItem: () => '["invalid"]' });
    expect(readInstituteWorkspace()).toEqual(DEFAULT_INSTITUTE_WORKSPACE);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("Unavailable"); } });
    expect(readStudentWorkspace()).toEqual(DEFAULT_STUDENT_WORKSPACE);
  });
});
