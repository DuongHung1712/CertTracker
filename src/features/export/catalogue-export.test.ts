import { describe, expect, it } from "vitest";
import type { CertificateRow } from "@/features/certificates/queries";
import * as XLSX from "xlsx";
import {
  CERTIFICATE_HEADERS,
  COURSE_HEADERS,
  catalogueToCsv,
  catalogueToXlsx,
  certificateExportRows,
  courseExportRows,
} from "@/features/export/catalogue-export";

const exam: CertificateRow = {
  id: "e1", name: "AWS SAA", kind: "exam", certTypeId: "t", certTypeName: "Cloud", providerId: "p", providerName: "AWS",
  level: "Associate", validityMonths: 36, url: "https://x.test", courseId: null, courseName: null, catalogueStatus: "approved",
};
const completion: CertificateRow = { ...exam, id: "c1", name: "Intro done", kind: "completion", validityMonths: 12, courseId: "k1", courseName: "Intro" };
const course = (over: Partial<Parameters<typeof courseExportRows>[0][number]>) => ({
  id: "k1", name: "Intro", providerId: "p", providerName: "AWS", preparesForId: null, preparesForName: null,
  grantsCertificateName: null, refundable: false, cost: null, costCurrency: null, estHours: null, url: null, refundConditions: null, catalogueStatus: "approved" as const,
  ...over,
});

describe("certificateExportRows", () => {
  it("labels kinds, keeps validity for exams only and preserves Granting course without Prepared by", () => {
    const [examRow, completionRow] = certificateExportRows([exam, completion]);
    expect(examRow).toEqual(["AWS SAA", "Exam certificate", "Cloud", "AWS", "Associate", 36, "https://x.test", null]);
    expect(completionRow[1]).toBe("Course certificate");
    expect(completionRow[5]).toBeNull();
    expect(completionRow[7]).toBe("Intro");
  });
});

describe("courseExportRows", () => {
  it("omits Prepares for and drops refund conditions of a non-refundable course", () => {
    expect(COURSE_HEADERS).not.toContain("Prepares for");
    const [row] = courseExportRows([course({ preparesForId: "e1", preparesForName: "AWS SAA", refundable: false, refundConditions: "stale", cost: 10, costCurrency: "USD" })]);
    expect(row).toEqual(["Intro", "AWS", null, 10, "USD", null, "No", null, null]);
  });
});

describe("catalogueToCsv", () => {
  it("starts with a BOM and English sentence-case headers without Prepared by or Prepares for (H4)", () => {
    expect(CERTIFICATE_HEADERS).not.toContain("Prepared by");
    expect(CERTIFICATE_HEADERS).toContain("Granting course");
    const csv = catalogueToCsv([exam]);
    expect(csv.startsWith("\uFEFFName,Kind,Certificate type,Provider,Level,Validity (months),Link,Granting course\r\n")).toBe(true);
    expect(csv).not.toContain("Prepared by");
    expect(csv).not.toContain("Prepares for");
  });
});

describe("formula injection", () => {
  const evil = { ...exam, name: "=1+1" };

  it("neutralises a formula-like name in CSV", () => {
    expect(catalogueToCsv([evil])).toContain("\r\n'=1+1,");
  });

  it("stores it as a plain string cell in xlsx, not a formula", () => {
    const book = XLSX.read(catalogueToXlsx([evil], []), { type: "array" });
    const cell = book.Sheets.Certificates.A2;
    expect(cell.t).toBe("s");
    expect(cell.v).toBe("=1+1");
    expect(cell.f).toBeUndefined();
  });
});
