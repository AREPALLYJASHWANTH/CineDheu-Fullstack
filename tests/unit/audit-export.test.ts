import { describe, expect, it } from "vitest";
import { auditCsvCell, auditLogsToCsv, auditLogsToJson, type AuditLogEntry } from "@/lib/audit-export";

const log: AuditLogEntry = {
  id: "event1",
  createdAt: "2026-12-07T00:00:00.000Z",
  actorUid: "admin1",
  actorEmail: "admin@example.test",
  targetUid: "user1",
  action: "settings.update",
  entity: "appConfig/public",
  before: { appName: "Old", nested: ["a", 1] },
  after: { appName: 'NovaFilm "TV"\nNext' }
};

describe("audit export", () => {
  it("escapes CSV quotes, multiline values, and nested JSON", () => {
    const csv = auditLogsToCsv([log]);
    expect(csv).toContain('"event1"');
    expect(csv).toContain('"admin@example.test"');
    expect(csv).toContain('""appName"":""Old""');
    expect(csv).toContain('NovaFilm \\""TV\\""\\nNext');
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("neutralizes spreadsheet formula injection in cells", () => {
    expect(auditCsvCell("=1+1")).toBe('"\'=1+1"');
    expect(auditCsvCell("+cmd")).toBe('"\'+cmd"');
    expect(auditCsvCell("-2")).toBe('"\'-2"');
    expect(auditCsvCell("@SUM(A1)")).toBe('"\'@SUM(A1)"');
  });

  it("exports parseable JSON without dropping diffs", () => {
    const output = JSON.parse(auditLogsToJson("adminAudit", [log], "2026-12-07T01:00:00.000Z"));
    expect(output.scope).toBe("adminAudit");
    expect(output.count).toBe(1);
    expect(output.logs[0].before.nested).toEqual(["a", 1]);
    expect(output.logs[0].after.appName).toBe('NovaFilm "TV"\nNext');
  });
});
