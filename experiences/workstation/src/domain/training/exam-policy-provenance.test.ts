import { describe, expect, it } from "vitest";
import { EXAM_PROFILES } from "./exam-profiles";
import { EXAM_POLICY_PROVENANCE, getExamPolicyProvenance } from "./exam-policy-provenance";

const PRIMARY_HOSTS = new Set(["ssc.gov.in", "sscer.org", "rrbsecunderabad.gov.in", "rrbajmer.gov.in",
  "rrbthiruvananthapuram.gov.in", "dda.gov.in", "dsssb.delhi.gov.in", "cpct.mp.gov.in", "hcraj.nic.in",
  "allahabadhighcourt.in", "exams.nta.ac.in", "rssb.rajasthan.gov.in", "cbse.gov.in"]);
const facts = (id: string) => EXAM_POLICY_PROVENANCE[id].verifiedFacts;
const statement = (id: string, field: string) => facts(id).filter(f => f.field === field).map(f => f.statement).join(" ");

describe("fact-scoped exam evidence", () => {
  it("covers exactly 33 real profiles with unique versioned records", () => {
    expect(EXAM_PROFILES).toHaveLength(33);
    expect(Object.keys(EXAM_POLICY_PROVENANCE).sort()).toEqual(EXAM_PROFILES.map(p => p.id).sort());
    expect(new Set(Object.values(EXAM_POLICY_PROVENANCE).map(p => p.policyVersion)).size).toBe(33);
    for (const profile of EXAM_PROFILES) {
      const record = getExamPolicyProvenance(profile);
      expect(record.policyVersion.startsWith(profile.id + "@" + record.checkedOn + ".v")).toBe(true);
      if (profile.id.startsWith("allahabad-hc-")) expect(record.checkedOn).toBe("2026-12-03");
      else expect(record.checkedOn).toMatch(/^2026-10-(10|11)$/);
      expect(record.reviewNote.length).toBeGreaterThan(30);
      expect(record.unverifiedScopes.join(" ")).toContain("not an official result");
    }
  });
  it("counts reviewed fact sets rather than certified engines", () => {
    const records = Object.values(EXAM_POLICY_PROVENANCE);
    expect(records.filter(p => p.evidenceStatus === "local-practice")).toHaveLength(2);
    expect(records.filter(p => p.evidenceStatus === "reference-only")).toHaveLength(2);
    expect(records.filter(p => p.evidenceStatus === "primary-source-reviewed")).toHaveLength(29);
    for (const id of ["general-english", "general-hindi"]) expect(facts(id)).toEqual([]);
  });
  it("requires every verified fact to name a reviewed primary source", () => {
    for (const record of Object.values(EXAM_POLICY_PROVENANCE)) {
      for (const source of record.sources) {
        expect(new URL(source.url).protocol).toBe("https:");
        expect(source.locator.length).toBeGreaterThan(15);
        if (source.documentDate) expect(source.documentDate <= record.checkedOn).toBe(true);
        if (!PRIMARY_HOSTS.has(new URL(source.url).hostname.replace(/^www\./, ""))) {
          expect(new URL(source.url).hostname).toBe("www.typingwale.com");
          expect(source.label).toContain("not an official source");
        }
      }
      for (const fact of record.verifiedFacts) {
        const source = record.sources.find(item => item.id === fact.sourceId);
        expect(source?.availability).toBe("reviewed");
        expect(PRIMARY_HOSTS.has(new URL(source!.url).hostname.replace(/^www\./, ""))).toBe(true);
      }
    }
  });
  it("does not replace unresolved BSF direct rules with an LDCE allowance", () => {
    for (const id of ["bsf-hcm-english", "bsf-hcm-hindi"]) {
      expect(EXAM_POLICY_PROVENANCE[id].evidenceStatus).toBe("reference-only");
      expect(facts(id)).toEqual([]);
      expect(EXAM_POLICY_PROVENANCE[id].unverifiedScopes.join(" ")).toContain("Neither vendor 5% nor LDCE 10%");
    }
  });
  it("reviews only CBSE Junior Assistant speed facts, not its unsupported printed/native setting", () => {
    for (const id of ["cbse-jsa-english", "cbse-jsa-hindi"]) {
      expect(facts(id).map(f => f.field)).toEqual(["targetWpm", "targetKdph"]);
      expect(EXAM_POLICY_PROVENANCE[id].reviewNote).toContain("not KVS/NVS Junior Secretariat Assistant");
      expect(EXAM_POLICY_PROVENANCE[id].unverifiedScopes.join(" ")).toContain("printed medium");
    }
  });
  it("keeps corrected graduate and undergraduate RRB timing separate", () => {
    expect(statement("rrb-ntpc-english", "examStages")).toContain("60/60/600");
    expect(statement("rrb-ntpc-ug-english", "examStages")).toContain("60/300/600");
    expect(statement("rrb-ntpc-english", "submissionPolicy")).toContain("irrespective");
    expect(statement("rrb-ntpc-hindi", "scoringFormula")).toContain("full + half/2");
    expect(statement("rrb-ntpc-hindi", "scoringFormula")).toContain("5%");
    expect(EXAM_POLICY_PROVENANCE["rrb-ntpc-english"].unverifiedScopes.join(" ")).toContain("interpretation limit");
  });
  it("scopes SSC 2026 Mangal, correction and full/half categories", () => {
    expect(statement("ssc-chsl-hindi", "requiredDisplayFont")).toContain("Mangal only");
    expect(statement("ssc-chsl-english", "errorCategories")).toContain("misspelt");
    expect(statement("ssc-chsl-english", "backspacePolicy")).toContain("revise and correct");
    expect(statement("ssc-dest-15000", "paperFormat")).toContain("3,700-4,000");
    expect(statement("ssc-cgl-dest", "errorAllowance")).toContain("20% UR");
    expect(EXAM_POLICY_PROVENANCE["ssc-cgl-dest"].unverifiedScopes.join(" ")).toContain("denominator");
  });
  it("keeps DDA direct penalty/stages separate from departmental scoring gaps", () => {
    expect(statement("dda-direct-jsa-english", "examStages")).toContain("120-second trial");
    expect(statement("dda-direct-jsa-english", "errorAllowance")).toContain("No errors are ignored");
    expect(statement("dda-direct-jsa-hindi", "requiredLayoutLabel")).toContain("Remington GAIL");
    expect(statement("dda-stenographer-english", "scoringFormula")).toBe("");
    expect(EXAM_POLICY_PROVENANCE["dda-stenographer-english"].reviewNote).toContain("issued later");
  });
  it("reviews CPCT elapsed-time/completion but retains full-sitting timing conflicts", () => {
    expect(statement("cpct-english", "assessmentTimeBasis")).toContain("time taken");
    expect(statement("cpct-english", "submissionPolicy")).toContain("entire reference");
    expect(statement("cpct-hindi", "scoringFormula")).toContain("no additional wrong-word multiplier");
    expect(EXAM_POLICY_PROVENANCE["cpct-hindi"].unverifiedScopes.join(" ")).toContain("130/165");
  });
  it("separates court speed parts and native/combined qualification gaps", () => {
    expect(EXAM_POLICY_PROVENANCE["rajasthan-hc-english"].recruitmentCycle).toContain("2017");
    expect(statement("rhc-2022-english-speed", "durationSeconds")).toContain("five minutes");
    expect(statement("rhc-2022-hindi-speed", "marksRequirement")).toContain("not that minimum separately");
    expect(statement("rhc-2022-hindi-speed", "backspacePolicy")).toContain("current word");
    expect(EXAM_POLICY_PROVENANCE["allahabad-hc-hindi"].recruitmentCycle).toContain("2024-25");
    expect(statement("allahabad-hc-hindi", "requiredLayoutLabel")).toContain("InScript");
    expect(statement("rssb-2024-english-speed", "marksRequirement")).toContain("9 of 25");
    expect(EXAM_POLICY_PROVENANCE["rssb-2024-hindi-speed"].unverifiedScopes.join(" ")).toContain("DevLys");
  });
  it("freezes nested records and denies unknown or prototype names reviewed facts", () => {
    for (const record of Object.values(EXAM_POLICY_PROVENANCE)) {
      for (const item of [record, record.sources, record.verifiedFacts, record.unverifiedScopes, ...record.sources, ...record.verifiedFacts]) expect(Object.isFrozen(item)).toBe(true);
    }
    for (const id of ["future-exam", "__proto__", "constructor", "toString"]) {
      const record = getExamPolicyProvenance({ id, verification: "official-reference" });
      expect(record.evidenceStatus).toBe("reference-only"); expect(record.sources).toEqual([]); expect(record.verifiedFacts).toEqual([]);
    }
  });
});
