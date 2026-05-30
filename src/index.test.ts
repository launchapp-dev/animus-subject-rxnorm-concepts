import { describe, expect, it } from "vitest";
import {
  flattenConcepts,
  labelsFromRecord,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  normalized,
  parseRxNormSubjectId,
  priorityFromRecord,
  rxNormSubjectId,
  statusFromRecord,
  subjectFromRecord,
} from "./index";

const config = {
  apiUrl: "https://rxnav.nlm.nih.gov/REST",
  search: "aspirin",
  limit: 50,
};

const record = {
  rxcui: "1191",
  name: "aspirin",
  synonym: "",
  tty: "IN",
  language: "ENG",
  suppress: "N",
  umlscui: "",
};

describe("RxNorm concept helpers", () => {
  it("builds and parses subject ids", () => {
    expect(rxNormSubjectId("1191")).toBe("rxnorm.concept:1191");
    expect(parseRxNormSubjectId("rxnorm.concept:1191")).toBe("1191");
    expect(normalized("Acetaminophen / Aspirin")).toBe("acetaminophen-aspirin");
  });

  it("maps records to subjects", () => {
    const subject = subjectFromRecord(config, record, "2026-05-30T00:00:00.000Z");
    expect(subject.id).toBe("rxnorm.concept:1191");
    expect(subject.kind).toBe("rxnorm.concept");
    expect(subject.title).toBe("aspirin");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("active");
    expect(subject.priority).toBe(2);
    expect(subject.assignee).toBe("IN");
    expect(subject.custom?.rxcui).toBe("1191");
  });

  it("maps suppressed records conservatively", () => {
    expect(nativeStatus({ ...record, suppress: "O" })).toBe("suppressed");
    expect(statusFromRecord({ ...record, suppress: "O" })).toBe("blocked");
    expect(priorityFromRecord({ ...record, tty: "SCD" })).toBe(1);
    expect(priorityFromRecord({ ...record, tty: "SY" })).toBe(3);
  });

  it("labels and filters records", () => {
    expect(labelsFromRecord(config, record)).toContain("rxcui:1191");
    expect(labelsFromRecord(config, record)).toContain("tty:in");
    expect(matchesConfiguredFilters({ ...config, tty: "IN", suppress: "N", localQuery: "asp" }, record)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, tty: "SCD" }, record)).toBe(false);
    expect(matchesFilters(config, record, { labels_all: ["rxnorm", "concept", "active"] })).toBe(true);
    expect(matchesFilters(config, record, { assignee: ["SCD"] })).toBe(false);
    expect(listLimit({ limit: 2 }, 50)).toBe(2);
    expect(listLimit({ limit: 500 }, 50)).toBe(50);
  });

  it("flattens and deduplicates concept groups", () => {
    const concepts = flattenConcepts({
      drugGroup: {
        conceptGroup: [
          { tty: "IN", conceptProperties: [record] },
          { tty: "SCD", conceptProperties: [{ ...record, rxcui: "1191", tty: undefined }, { ...record, rxcui: "243670", name: "aspirin 81 MG Oral Tablet", tty: undefined }] },
        ],
      },
    });
    expect(concepts).toHaveLength(2);
    expect(concepts[1]?.tty).toBe("SCD");
  });
});
