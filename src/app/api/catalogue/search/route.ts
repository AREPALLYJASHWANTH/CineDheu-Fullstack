import { NextResponse, type NextRequest } from "next/server";
import { enforceCatalogueAccessGate } from "@/services/maintenance";
import { fetchSearchCatalogue, isUpstreamWafOrTransient, UpstreamApiError } from "@/lib/api/catalogue";
import { checkRateLimit, getClientIp, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import { loadSerializedItemRules } from "@/services/catalogue/decorations";
import { decorateCatalogueItem } from "@/services/catalogue/item-rules";
import { sanitizePlainText } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const gate = await enforceCatalogueAccessGate(request);
  if (gate) return gate;

  const ip = getClientIp(request);
  const rl = checkRateLimit(`search:${ip}`, 40, 60_000);
  if (!rl.allowed) {
    return jsonError("RATE_LIMITED", "Search rate limit reached. Please wait a moment.", 429);
  }

  const { searchParams } = new URL(request.url);
  const query = sanitizePlainText(searchParams.get("q") || "", 120);
  if (query.length < 1) {
    return jsonError("VALIDATION_ERROR", "Search query q is required.", 422);
  }

  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;

  try {
    const [data, itemRules] = await Promise.all([
      fetchSearchCatalogue(query),
      loadSerializedItemRules(db)
    ]);

    if (db) {
      data.results = data.results
        .map((item) => decorateCatalogueItem(item, itemRules))
        .filter((x): x is CatalogueItem => x !== null);
    }

    return NextResponse.json({
      ...data,
      itemRules,
      fallbackSuggested: data.results.length === 0
    });
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      if (isUpstreamWafOrTransient(err)) {
        const itemRules = await loadSerializedItemRules(db).catch(() => null);
        return NextResponse.json(
          {
            error: { code: "UPSTREAM_WAF_BLOCKED", message: err.message },
            upstreamStatus: err.status,
            fallbackAllowed: true,
            itemRules
          },
          { status: 502 }
        );
      }
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("SEARCH_ERROR", "Search request failed.", 502);
  }
}
