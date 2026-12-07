import type { Firestore } from "firebase-admin/firestore";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import type {
  CatalogueItemOverrideRule,
  SerializedCatalogueItemRules
} from "./item-rules";

/**
 * Loads Firestore catalogue overrides, VIP item entitlements, and curated custom titles
 * once per request so both server responses and WAF fallback payloads stay consistent.
 */
export async function loadSerializedItemRules(
  db: Firestore | null
): Promise<SerializedCatalogueItemRules> {
  if (!db) {
    return { overrides: {}, vipKeys: [], customItems: [] };
  }

  const [ovSnap, entSnap, customSnap] = await Promise.all([
    db.collection("catalogueOverrides").limit(500).get().catch(() => null),
    db.collection("contentEntitlements").limit(500).get().catch(() => null),
    db.collection("customCatalogue").where("published", "==", true).limit(200).get().catch(() => null)
  ]);

  const overrides: Record<string, CatalogueItemOverrideRule> = {};
  const vipKeys = new Set<string>();
  const customItems: CatalogueItem[] = [];

  ovSnap?.forEach((doc) => {
    const d = doc.data();
    const rule: CatalogueItemOverrideRule = {
      ...(typeof d.title === "string" && d.title ? { title: d.title } : {}),
      ...(typeof d.poster === "string" && d.poster ? { poster: d.poster } : {}),
      ...(typeof d.backdrop === "string" && d.backdrop ? { backdrop: d.backdrop } : {}),
      ...(typeof d.quality === "string" && d.quality ? { quality: d.quality } : {}),
      ...(typeof d.language === "string" && d.language ? { language: d.language } : {}),
      ...(typeof d.rating === "string" && d.rating ? { rating: d.rating } : {}),
      ...(typeof d.type === "string" && d.type ? { type: d.type } : {}),
      ...(d.pinned !== undefined ? { pinned: Boolean(d.pinned) } : {}),
      ...(d.featured !== undefined ? { featured: Boolean(d.featured) } : {}),
      ...(d.hidden !== undefined ? { hidden: Boolean(d.hidden) } : {}),
      ...(d.published !== undefined ? { published: Boolean(d.published) } : {}),
      ...(d.accessLevel === "vip_only" || d.accessLevel === "free"
        ? { accessLevel: d.accessLevel }
        : {})
    };
    const key = String(d.contentUrl || doc.id);
    overrides[key] = rule;
    overrides[doc.id] = rule;
  });

  entSnap?.forEach((doc) => {
    const d = doc.data();
    if (d.accessLevel === "vip_only") {
      const key = String(d.contentUrl || doc.id);
      vipKeys.add(key);
      vipKeys.add(doc.id);
    }
  });

  customSnap?.forEach((doc) => {
    const d = doc.data();
    if (d.link && d.title && !d.hidden) {
      customItems.push({
        id: doc.id,
        title: String(d.title),
        link: String(d.link),
        image: String(d.poster || d.image || ""),
        backdrop: String(d.backdrop || ""),
        type: String(d.type || "movie"),
        quality: String(d.quality || ""),
        language: String(d.language || ""),
        views: String(d.views || ""),
        uploadTime: "Curated",
        isPinned: Boolean(d.pinned),
        seasonTag: "",
        episodeTag: "",
        rating: String(d.rating || ""),
        source: "CineDheu",
        synopsis: String(d.synopsis || ""),
        featured: Boolean(d.featured),
        hidden: false,
        accessLevel: d.accessLevel === "vip_only" ? "vip_only" : "free"
      });
    }
  });

  return {
    overrides,
    vipKeys: Array.from(vipKeys),
    customItems
  };
}
