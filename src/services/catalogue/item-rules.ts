import type { CatalogueItem } from "@/lib/schemas/catalogue";
import { hashString } from "@/lib/utils";

export interface CatalogueItemOverrideRule {
  title?: string;
  poster?: string;
  backdrop?: string;
  quality?: string;
  language?: string;
  rating?: string;
  type?: string;
  pinned?: boolean;
  featured?: boolean;
  hidden?: boolean;
  published?: boolean;
  accessLevel?: "free" | "vip_only";
}

export interface SerializedCatalogueItemRules {
  overrides: Record<string, CatalogueItemOverrideRule>;
  vipKeys: string[];
  customItems: CatalogueItem[];
}

/**
 * Applies Firestore catalogue overrides, hidden flags, featured flags,
 * and VIP-only access rules uniformly across server routes and client CORS fallbacks.
 */
export function decorateCatalogueItem(
  item: CatalogueItem,
  rules?: SerializedCatalogueItemRules | null,
  options?: { sectionVip?: boolean }
): CatalogueItem | null {
  const id = hashString(item.link);
  const ov = rules?.overrides?.[item.link] || rules?.overrides?.[id];
  if (ov?.hidden || ov?.published === false) return null;

  const vipSet = new Set(rules?.vipKeys || []);
  const isVip =
    Boolean(options?.sectionVip) ||
    ov?.accessLevel === "vip_only" ||
    vipSet.has(item.link) ||
    vipSet.has(id);

  return {
    ...item,
    title: typeof ov?.title === "string" && ov.title ? ov.title : item.title,
    image: typeof ov?.poster === "string" && ov.poster ? ov.poster : item.image,
    backdrop: typeof ov?.backdrop === "string" && ov.backdrop ? ov.backdrop : item.backdrop,
    quality: typeof ov?.quality === "string" && ov.quality ? ov.quality : item.quality,
    language: typeof ov?.language === "string" && ov.language ? ov.language : item.language,
    rating: typeof ov?.rating === "string" && ov.rating ? ov.rating : item.rating,
    type: typeof ov?.type === "string" && ov.type ? ov.type : item.type,
    isPinned: ov?.pinned !== undefined ? Boolean(ov.pinned) : item.isPinned,
    featured: ov?.featured !== undefined ? Boolean(ov.featured) : item.featured,
    accessLevel: isVip ? "vip_only" : "free"
  };
}
