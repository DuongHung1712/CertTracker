import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { isoToExcelSerial, mapHeaders } from "@/features/import/clean";
import { buildImportPlan, type ImportLookups } from "@/features/import/plan";
import { readImportTable } from "@/features/import/workbook";
import type { RecordRow } from "@/features/records/queries";
import { EXPORT_COLUMNS, learningExportRows, recordsToCsv, recordsToXlsx, withCareerColumns, type ExportRow } from "@/features/export/records-export";
import type { LearningRow } from "@/features/learning/queries";

const CRLF = String.fromCharCode(13, 10);
const NOTE ="Dòng một\nDòng hai\n\nDòng bốn";

const RECORDS: RecordRow[] = [
  { id: "r1", memberId: "an", memberCode: "M001", memberName: "Nguyễn Văn An", memberEmail: "an@x.vn", teamId: "cloud", teamName: "Team Cloud", certificateId: "saa", certificateName: "AWS SAA", certificateKind: "exam", courseId: null, courseName: null, certTypeName: "Cloud", providerName: "AWS", validityMonths: 36, cost: 150, costCurrency: "USD", estHours: 40, status: "done", progress: 100, plannedExamDate: null, issuedDate: "2024-02-29", certificateUrl: "https://credly.com/b/1", hasEvidence: false, viaCompany: true, refundStatus: "paid", notes: "=cần kiểm tra", expiryDate: "2027-02-28", daysToExpiry: 150, expiryStatus: "Active", approval: "approved", approvalNote: null },
  { id: "r2", memberId: "an", memberCode: "M001", memberName: "Nguyễn Văn An", memberEmail: "an@x.vn", teamId: "cloud", teamName: "Team Cloud", certificateId: "gcp", certificateName: "GCP ACE", certificateKind: "exam", courseId: null, courseName: null, certTypeName: null, providerName: "Google", validityMonths: null, cost: 3500000, costCurrency: "VND", estHours: null, status: "in_progress", progress: 1, plannedExamDate: "2026-12-01", issuedDate: null, certificateUrl: null, hasEvidence: false, viaCompany: false, refundStatus: "n_a", notes: null, expiryDate: null, daysToExpiry: null, expiryStatus: "No Expiry", approval: null, approvalNote: null },
  { id: "r3", memberId: "an", memberCode: "M001", memberName: "Nguyễn Văn An", memberEmail: "an@x.vn", teamId: "cloud", teamName: "Team Cloud", certificateId: "az", certificateName: "Azure AZ-900", certificateKind: "exam", courseId: null, courseName: null, certTypeName: "Cloud", providerName: "AWS", validityMonths: 12, cost: null, costCurrency: null, estHours: 12, status: "in_progress", progress: 55, plannedExamDate: null, issuedDate: null, certificateUrl: null, hasEvidence: false, viaCompany: false, refundStatus: "pending", notes: NOTE, expiryDate: null, daysToExpiry: null, expiryStatus: "N/A", approval: null, approvalNote: null },
];

const ROWS: ExportRow[] = [
  { ...RECORDS[0]!, careerRoleName: "Senior Engineer", yoeYears: 3.5 },
  { ...RECORDS[1]!, careerRoleName: "Senior Engineer", yoeYears: 3.5 },
  { ...RECORDS[2]!, careerRoleName: null, yoeYears: null },
];

const baseRecord = (row: ExportRow) => ({
  id: row.id, memberId: row.memberId, certificateId: row.certificateId, courseId: row.courseId, status: row.status, progress: row.progress,
  plannedExamDate: row.plannedExamDate, issuedDate: row.issuedDate, certificateUrl: row.certificateUrl,
  viaCompany: row.viaCompany, refundStatus: row.refundStatus, notes: row.notes,
});

// Decision #72: a row that is not Completed is a learning item (the export writes Item type Learning).
const baseLearning = (row: ExportRow) => ({
  id: row.id, memberId: row.memberId, courseId: row.courseId, targetCertificateId: row.certificateId, status: row.status,
  progress: row.progress, plannedDate: row.plannedExamDate, finishedDate: null, notes: row.notes,
});

const LOOKUPS: ImportLookups = {
  members: [{ id: "an", email: "an@x.vn", fullName: "Nguyễn Văn An", teamId: "cloud", isActive: true }],
  teams: [{ id: "cloud", name: "Team Cloud" }],
  providers: [{ id: "aws", name: "AWS" }, { id: "google", name: "Google" }],
  certTypes: [{ id: "tc", name: "Cloud" }],
  certificates: [
    { id: "saa", name: "AWS SAA", providerId: "aws", certTypeId: "tc", validityMonths: 36, cost: 150, costCurrency: "USD", estHours: 40 },
    { id: "gcp", name: "GCP ACE", providerId: "google", certTypeId: null, validityMonths: null, cost: 3500000, costCurrency: "VND", estHours: null },
    { id: "az", name: "Azure AZ-900", providerId: "aws", certTypeId: "tc", validityMonths: 12, cost: null, costCurrency: null, estHours: 12 },
  ],
  studyCourses: [{ id: "k-saa", name: "SAA Bootcamp", preparesForId: "saa", grantsId: null, cost: 150, costCurrency: "USD", estHours: 40 }],
  records: ROWS.filter((row) => row.status === "done").map(baseRecord),
  learningItems: ROWS.filter((row) => row.status !== "done").map(baseLearning),
};

const actions = (rows: ExportRow[], lookups: ImportLookups = LOOKUPS) => {
  const table = readImportTable(recordsToXlsx(rows));
  if (!table.ok) throw new Error(table.error);
  return buildImportPlan(table.value, lookups, "2026-09-30").rows.map((row) => [row.action, row.errors]);
};

const lookupsFor = (rows: ExportRow[]): ImportLookups => ({
  ...LOOKUPS,
  records: rows.filter((row) => row.status === "done").map(baseRecord),
  learningItems: rows.filter((row) => row.status !== "done").map(baseLearning),
});

describe("records export", () => {
  it("re-imports an exported workbook with zero changes (1% progress, leap day, multi-line note)", () => {
    expect(actions(ROWS)).toEqual([["skip", []], ["skip", []], ["skip", []]]);
  });

  it("imports a file exported before the English switch (old Vietnamese headers and values) with zero errors", () => {
    // Built from literals on purpose: this is what the previous release wrote, and it must keep importing (decision #26).
    const oldHeaders = ["Mã", "Họ tên", "Email", "Team", "Career role", "YoE", "Khóa học", "Nhà cung cấp", "Loại chứng chỉ", "Thời hạn (tháng)", "Cost", "Currency", "Study hours", "Trạng thái", "Tiến độ (%)", "Ngày thi dự kiến", "Ngày cấp", "Ngày hết hạn", "Số ngày còn lại", "Trạng thái hạn", "Link chứng chỉ", "Qua công ty", "Hoàn tiền", "Ghi chú"];
    const issued = isoToExcelSerial("2024-02-29");
    const oldRows: (string | number | null)[][] = [
      ["M001", "Nguyễn Văn An", "an@x.vn", "Team Cloud", "Senior Engineer", 3.5, "AWS SAA", "AWS", "Cloud", 36, 150, "USD", 40, "Hoàn thành", 1, null, issued, issued + 1000, 150, "Còn hiệu lực", "https://credly.com/b/1", "Có", "Đã hoàn tiền", "=cần kiểm tra"],
      ["M001", "Nguyễn Văn An", "an@x.vn", "Team Cloud", "Senior Engineer", 3.5, "GCP ACE", "Google", null, null, 3500000, "VND", null, "Đang học", 0.01, "01/12/2026", null, null, null, "Không thời hạn", null, "Không", "Không áp dụng", null],
      ["M001", "Nguyễn Văn An", "an@x.vn", "Team Cloud", null, null, "Azure AZ-900", "AWS", "Cloud", 12, null, null, 12, "Đang học", 0.55, null, null, null, null, "Chưa cấp", null, "Không", "Chờ duyệt", NOTE],
    ];
    const sheet = XLSX.utils.aoa_to_sheet([oldHeaders, ...oldRows]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Chứng chỉ");
    const table = readImportTable(new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer));
    if (!table.ok) throw new Error(table.error);
    expect(table.value.unknownColumns).toEqual(["Mã", "Career role", "YoE", "Ngày hết hạn", "Số ngày còn lại", "Trạng thái hạn"]);
    const planned = buildImportPlan(table.value, LOOKUPS, "2026-09-30").rows;
    expect(planned.map((row) => [row.action, row.errors, row.warnings])).toEqual([["skip", [], []], ["skip", [], []], ["skip", [], []]]);
  });

  it("keeps the line breaks of a note intact in the workbook cell", () => {
    const book = XLSX.read(recordsToXlsx(ROWS), { type: "array" });
    const sheet = book.Sheets["Certificates"]!;
    const column = EXPORT_COLUMNS.findIndex((c) => c.header === "Notes");
    expect(sheet[XLSX.utils.encode_cell({ r: 3, c: column })]?.v).toBe(NOTE);
  });

  it("round-trips the course studied: unchanged when the record has it, an update when it differs", () => {
    const studied = [{ ...ROWS[0]!, courseId: "k-saa", courseName: "SAA Bootcamp" }, ROWS[1]!, ROWS[2]!];
    expect(actions(studied, lookupsFor(studied))).toEqual([["skip", []], ["skip", []], ["skip", []]]);
    const before = studied.map((row, i) => (i === 0 ? { ...row, courseId: null } : row));
    expect(actions(studied, lookupsFor(before))[0]).toEqual(["update", []]);
  });

  it("round-trips a column where every progress is exactly 100%", () => {
    const rows = ROWS.map((row) => ({ ...row, status: "done" as const, progress: 100, issuedDate: row.issuedDate ?? "2025-03-01" }));
    expect(actions(rows, lookupsFor(rows))).toEqual([["skip", []], ["skip", []], ["skip", []]]);
  });

  it("round-trips a column holding only 0% and 100%", () => {
    const idle = { status: "not_started" as const, progress: 0 };
    const rows = [{ ...ROWS[0]!, progress: 100 }, { ...ROWS[1]!, ...idle }, { ...ROWS[2]!, ...idle }];
    expect(actions(rows, lookupsFor(rows))).toEqual([["skip", []], ["skip", []], ["skip", []]]);
  });

  it("writes real date cells and percent cells in the workbook", () => {
    const book = XLSX.read(recordsToXlsx(ROWS), { type: "array", cellDates: true });
    const sheet = book.Sheets["Certificates"]!;
    const col = (header: string) => EXPORT_COLUMNS.findIndex((c) => c.header === header);
    const issued = sheet[XLSX.utils.encode_cell({ r: 1, c: col("Issue date") })]!;
    expect(issued.t).toBe("d");
    expect(issued.w).toBe("29/02/2024");
    const progress = sheet[XLSX.utils.encode_cell({ r: 2, c: col("Progress (%)") })]!;
    expect(progress.v).toBeCloseTo(0.01);
    expect(progress.w).toBe("1%");
  });

  it("maps import headers through the aliases and leaves display-only columns unmapped", () => {
    const { map, unknown, duplicates } = mapHeaders(EXPORT_COLUMNS.map((c) => c.header));
    expect(duplicates).toEqual([]);
    expect(unknown).toEqual(["Code", "Career role", "YoE", "Kind", "Approval", "Expiry date", "Days left", "Expiry status"]);
    expect(Object.keys(map)).toHaveLength(20);
  });

  it("puts Career role and YoE right after Team and writes their values", () => {
    const headers = EXPORT_COLUMNS.map((c) => c.header);
    expect(headers.slice(headers.indexOf("Team"), headers.indexOf("Team") + 3)).toEqual(["Team", "Career role", "YoE"]);
    const lines = recordsToCsv(ROWS).split(CRLF);
    expect(lines[1]).toContain("Team Cloud,Senior Engineer,3.5,AWS SAA");
    expect(lines[3]).toContain("Team Cloud,,,Azure AZ-900,Certificate");
  });

  it("orders the certificate and course columns as in spec 6.4", () => {
    const headers = EXPORT_COLUMNS.map((c) => c.header);
    const at = headers.indexOf("YoE");
    expect(headers.slice(at + 1, at + 13)).toEqual([
      "Certificate", "Kind", "Provider", "Certificate type", "Validity (months)", "Course studied", "Cost", "Currency", "Duration (hours)", "Status", "Approval", "Progress (%)",
    ]);
    expect(headers).not.toContain("Course");
    expect(headers).not.toContain("Study hours");
  });

  it("writes the kind and the course studied, with the cost of that course", () => {
    const studied = { ...ROWS[0]!, certificateKind: "completion" as const, courseName: "ML Specialization" };
    const lines = recordsToCsv([studied, ROWS[1]!]).split(CRLF);
    expect(lines[1]).toContain("AWS SAA,Course completion,AWS,Cloud,36,ML Specialization,150,USD,40,");
    expect(lines[2]).toContain("GCP ACE,Certificate,Google,,,,3500000,VND,,");
  });

  it("re-imports the cost columns without a single warning or error", () => {
    const table = readImportTable(recordsToXlsx(ROWS));
    if (!table.ok) throw new Error(table.error);
    const planned = buildImportPlan(table.value, LOOKUPS, "2026-09-30").rows;
    expect(planned.map((row) => [row.action, row.errors, row.warnings])).toEqual([["skip", [], []], ["skip", [], []], ["skip", [], []]]);
  });

  it("joins the career profile of each record's member", () => {
    const profiles = new Map([["an", { careerRoleName: "Team Lead", yoeYears: 6 }]]);
    const joined = withCareerColumns([RECORDS[0]!, { ...RECORDS[1]!, memberId: "unknown" }], profiles);
    expect(joined.map((row) => [row.careerRoleName, row.yoeYears])).toEqual([["Team Lead", 6], [null, null]]);
  });

  it("writes English headers and labels, dd/mm/yyyy dates and guarded text in CSV", () => {
    const csv = recordsToCsv(ROWS);
    expect(csv.startsWith("\uFEFFCode,Full name,Email,Team,Career role,YoE,Certificate,Kind")).toBe(true);
    expect(csv).toContain("29/02/2024");
    expect(csv).toContain("Completed");
    expect(csv).toContain("Refunded");
    expect(csv).toContain("'=cần kiểm tra");
    expect(csv).toContain("1%");
    expect(csv).toContain("Yes");
    expect(csv).toContain("No");
  });

  it("quotes a multi-line note as one CSV field", () => {
    expect(recordsToCsv(ROWS)).toContain(`"${NOTE}"`);
  });

  it("writes a header-only file when there are no records", () => {
    expect(recordsToCsv([]).split("\r\n").filter(Boolean)).toHaveLength(1);
    const table = readImportTable(recordsToXlsx([]));
    expect(table.ok && table.value.rows).toEqual([]);
  });

  it("writes the Approval column for Completed items only and still re-imports with no error or warning", () => {
    const at = EXPORT_COLUMNS.findIndex((c) => c.header === "Approval");
    const cell = (row: ExportRow) => EXPORT_COLUMNS[at]!.value(row);
    expect(cell({ ...ROWS[0]!, approval: "waiting" })).toBe("Waiting for approval");
    expect(cell({ ...ROWS[0]!, approval: "returned" })).toBe("Returned");
    expect(cell(ROWS[0]!)).toBe("Approved");
    expect(cell(ROWS[1]!)).toBeNull();
    const rows = [{ ...ROWS[0]!, approval: "waiting" as const }, ROWS[1]!, ROWS[2]!];
    const table = readImportTable(recordsToXlsx(rows));
    if (!table.ok) throw new Error(table.error);
    expect(table.value.unknownColumns).toContain("Approval");
    const planned = buildImportPlan(table.value, LOOKUPS, "2026-09-30").rows;
    expect(planned.map((row) => [row.action, row.errors, row.warnings])).toEqual(rows.map(() => ["skip", [], []]));
  });

  it("writes Item type last: Certificate for a result, Learning for an open item (decision #72)", () => {
    const headers = EXPORT_COLUMNS.map((c) => c.header);
    expect(headers.at(-1)).toBe("Item type");
    const lines = recordsToCsv(ROWS).split(CRLF);
    expect(lines[1]!.endsWith(",Certificate")).toBe(true);
    expect(lines[2]!.endsWith(",Learning")).toBe(true);
  });

  it("exports open learning items, course-only ones too, and they import back unchanged", () => {
    const item: LearningRow = {
      id: "li-1", memberId: "an", memberCode: "M001", memberName: "Nguyễn Văn An", memberEmail: "an@x.vn", teamId: "cloud", teamName: "Team Cloud",
      courseId: "k-saa", courseName: "SAA Bootcamp", providerName: "Udemy", courseCatalogueStatus: "approved",
      targetCertificateId: null, targetCertificateName: null, status: "in_progress", progress: 30,
      plannedDate: "2026-12-20", finishedDate: null, notes: null, isSelfStudy: false,
    };
    const finished: LearningRow = { ...item, id: "li-2", status: "done", progress: 100, finishedDate: "2026-09-01" };
    const rows = [ROWS[0]!, ...learningExportRows([item, finished], new Map())];
    expect(rows).toHaveLength(2);
    const lookups: ImportLookups = {
      ...LOOKUPS,
      records: [baseRecord(ROWS[0]!)],
      learningItems: [{ id: "li-1", memberId: "an", courseId: "k-saa", targetCertificateId: null, status: "in_progress", progress: 30, plannedDate: "2026-12-20", finishedDate: null, notes: null }],
    };
    expect(actions(rows, lookups)).toEqual([["skip", []], ["skip", []]]);
  });
});
