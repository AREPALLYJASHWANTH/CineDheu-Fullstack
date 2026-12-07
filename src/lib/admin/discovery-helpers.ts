export interface DiscoveryManageRow {
  id?: string;
  name: string;
  slug?: string;
  url?: string;
  logoUrl?: string;
  count?: number;
  visible: boolean;
  vipOnly: boolean;
}

export interface BuildDiscoveryRowsInput<T extends { name?: string; title?: string; slug?: string; url?: string; logoUrl?: string; id?: string; items?: unknown[] }> {
  items: T[];
  hidden: string[];
  order: string[];
  vipCategories: string[];
  kind: "ott" | "named" | "section";
}

function normKey(v?: string): string {
  return (v || "").trim().toLowerCase();
}

/**
 * Merges upstream catalogue categories/sections with saved admin visibility, order,
 * and VIP flags, preserving disabled entries even when upstream responses omit them.
 */
export function buildAdminDiscoveryRows<
  T extends {
    name?: string;
    title?: string;
    slug?: string;
    url?: string;
    logoUrl?: string;
    id?: string;
    items?: unknown[];
  }
>(input: BuildDiscoveryRowsInput<T>): DiscoveryManageRow[] {
  const hiddenSet = new Set(input.hidden.map(normKey).filter(Boolean));
  const vipSet = new Set(input.vipCategories.map(normKey).filter(Boolean));
  const orderKeys = input.order.map(normKey).filter(Boolean);

  const byKey = new Map<string, DiscoveryManageRow>();

  for (const item of input.items) {
    const label = String(item.title || item.name || item.slug || item.id || "").trim();
    if (!label) continue;
    const primary =
      input.kind === "ott"
        ? String(item.slug || label).trim()
        : input.kind === "section"
          ? String(item.id || label).trim()
          : label;
    const primaryNorm = normKey(primary);
    const labelNorm = normKey(label);
    const urlNorm = normKey(item.url);

    const isHidden =
      hiddenSet.has(primaryNorm) ||
      hiddenSet.has(labelNorm) ||
      (Boolean(urlNorm) && hiddenSet.has(urlNorm));
    const isVip = vipSet.has(primaryNorm) || vipSet.has(labelNorm);

    byKey.set(primaryNorm, {
      ...(input.kind === "section" ? { id: primary } : {}),
      name: label,
      ...(input.kind === "ott" ? { slug: primary } : {}),
      ...(item.url ? { url: item.url } : {}),
      ...(item.logoUrl ? { logoUrl: item.logoUrl } : {}),
      ...(input.kind === "section" ? { count: Array.isArray(item.items) ? item.items.length : 0 } : {}),
      visible: !isHidden,
      vipOnly: isVip
    });
  }

  // Re-attach any hidden or ordered keys absent from the current upstream list so
  // admins can always see and re-enable previously disabled items.
  for (const extraRaw of [...input.order, ...input.hidden]) {
    const keyNorm = normKey(extraRaw);
    if (!keyNorm || byKey.has(keyNorm)) continue;
    const displayName =
      input.kind === "ott"
        ? extraRaw
            .replace(/[-_]+/g, " ")
            .replace(/\b\w/g, (ch) => ch.toUpperCase())
        : extraRaw;
    byKey.set(keyNorm, {
      ...(input.kind === "section" ? { id: extraRaw } : {}),
      name: displayName,
      ...(input.kind === "ott" ? { slug: extraRaw } : {}),
      ...(input.kind === "section" ? { count: 0 } : {}),
      visible: !hiddenSet.has(keyNorm),
      vipOnly: vipSet.has(keyNorm) || vipSet.has(normKey(displayName))
    });
  }

  const orderIndex = (row: DiscoveryManageRow): number => {
    const candidates = [
      normKey(row.id),
      normKey(row.slug),
      normKey(row.name)
    ].filter(Boolean);
    for (const c of candidates) {
      const idx = orderKeys.indexOf(c);
      if (idx >= 0) return idx;
    }
    return 9999;
  };

  return Array.from(byKey.values()).sort((a, b) => orderIndex(a) - orderIndex(b));
}
