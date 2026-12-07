export type ContentHealthSeverity = "error" | "warning";

export interface ContentHealthItem {
  id?: string;
  title?: string;
  name?: string;
  link?: string;
  url?: string;
  image?: string;
  poster?: string;
  posterUrl?: string;
  type?: string;
  mediaType?: string;
  language?: string;
}

export interface ContentHealthIssue {
  code:
    | "missing_title"
    | "missing_link"
    | "invalid_link"
    | "duplicate_link"
    | "duplicate_title"
    | "missing_poster"
    | "missing_type"
    | "missing_language";
  severity: ContentHealthSeverity;
  message: string;
  title: string;
  link: string;
  field?: string;
  itemKey: string;
}

export interface ContentHealthReport {
  checkedAt: string;
  totalItems: number;
  healthyItems: number;
  score: number;
  errorCount: number;
  warningCount: number;
  issueCounts: Record<string, number>;
  issues: ContentHealthIssue[];
  checksRun: string[];
  checksNotRun: string[];
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function titleOf(item: ContentHealthItem): string {
  return clean(item.title || item.name);
}

function linkOf(item: ContentHealthItem): string {
  return clean(item.link || item.url);
}

function posterOf(item: ContentHealthItem): string {
  return clean(item.image || item.poster || item.posterUrl);
}

function typeOf(item: ContentHealthItem): string {
  return clean(item.type || item.mediaType);
}

function normalizedTitle(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").replace(/[\p{P}\p{S}]/gu, "").trim();
}

function validHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/** Metadata-only health checks. This intentionally does not claim that streams or subtitles were tested. */
export function scanCatalogueHealth(items: ContentHealthItem[], checkedAt = new Date().toISOString()): ContentHealthReport {
  const issues: ContentHealthIssue[] = [];
  const seenLinks = new Map<string, number>();
  const seenTitles = new Map<string, number>();
  const affected = new Set<string>();

  const itemKeys = items.map((item, index) => linkOf(item) || `__item_${index}`);

  const add = (
    index: number,
    code: ContentHealthIssue["code"],
    severity: ContentHealthSeverity,
    message: string,
    field?: string
  ) => {
    const item = items[index] || {};
    const itemKey = itemKeys[index] || `__item_${index}`;
    issues.push({
      code,
      severity,
      message,
      title: titleOf(item),
      link: linkOf(item),
      field,
      itemKey
    });
    affected.add(itemKey);
  };

  items.forEach((item, index) => {
    const title = titleOf(item);
    const link = linkOf(item);

    if (!title) add(index, "missing_title", "error", "Title is missing.", "title");
    if (!link) {
      add(index, "missing_link", "error", "Content link is missing.", "link");
    } else if (!validHttpsUrl(link)) {
      add(index, "invalid_link", "error", "Content link must be a valid HTTPS URL.", "link");
    }

    const linkKey = link;
    if (linkKey) {
      if (seenLinks.has(linkKey)) add(index, "duplicate_link", "warning", "Another catalogue item uses the same content link.", "link");
      else seenLinks.set(linkKey, index);
    }

    const titleKey = normalizedTitle(title);
    if (titleKey) {
      if (seenTitles.has(titleKey)) add(index, "duplicate_title", "warning", "Another catalogue item has the same normalized title.", "title");
      else seenTitles.set(titleKey, index);
    }

    if (!posterOf(item)) add(index, "missing_poster", "warning", "Poster image is missing.", "image");
    if (!typeOf(item)) add(index, "missing_type", "warning", "Content type is missing.", "type");
    if (!clean(item.language)) add(index, "missing_language", "warning", "Language is missing.", "language");
  });

  const issueCounts: Record<string, number> = {};
  for (const issue of issues) issueCounts[issue.code] = (issueCounts[issue.code] || 0) + 1;

  const totalItems = items.length;
  const healthyItems = itemKeys.filter((key) => !affected.has(key)).length;
  return {
    checkedAt,
    totalItems,
    healthyItems,
    score: totalItems > 0 ? Math.round((healthyItems / totalItems) * 100) : 0,
    errorCount: issues.filter((issue) => issue.severity === "error").length,
    warningCount: issues.filter((issue) => issue.severity === "warning").length,
    issueCounts,
    issues,
    checksRun: [
      "required title and link",
      "HTTPS link format",
      "duplicate links and normalized titles",
      "poster availability",
      "content type",
      "language"
    ],
    checksNotRun: [
      "live stream playback",
      "stream server health",
      "subtitle contents",
      "external downloads",
      "upstream metadata completeness beyond fields supplied by the catalogue",
      "VIP entitlement correctness"
    ]
  };
}
