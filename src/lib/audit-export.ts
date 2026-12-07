export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  targetUid: string;
  action: string;
  entity: string;
  before: unknown;
  after: unknown;
  createdAt: string | null;
}

export const AUDIT_CSV_COLUMNS = [
  "id",
  "createdAt",
  "actorUid",
  "actorEmail",
  "targetUid",
  "action",
  "entity",
  "before",
  "after"
] as const;

function jsonCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** RFC-4180-style quoting plus spreadsheet formula-injection protection. */
export function auditCsvCell(value: unknown, nestedJson = false): string {
  let text = nestedJson ? jsonCell(value) : value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function auditLogsToCsv(logs: AuditLogEntry[]): string {
  const header = AUDIT_CSV_COLUMNS.map((column) => auditCsvCell(column)).join(",");
  const rows = logs.map((log) =>
    [
      auditCsvCell(log.id),
      auditCsvCell(log.createdAt || ""),
      auditCsvCell(log.actorUid),
      auditCsvCell(log.actorEmail),
      auditCsvCell(log.targetUid),
      auditCsvCell(log.action),
      auditCsvCell(log.entity),
      auditCsvCell(log.before, true),
      auditCsvCell(log.after, true)
    ].join(",")
  );
  return [header, ...rows].join("\r\n") + "\r\n";
}

export function auditLogsToJson(scope: string, logs: AuditLogEntry[], exportedAt = new Date().toISOString()): string {
  return JSON.stringify({ scope, exportedAt, count: logs.length, logs }, null, 2);
}
