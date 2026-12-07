import { NextResponse, type NextRequest } from "next/server";
import { enforceMaintenanceGate } from "@/services/maintenance";
import { fetchSearchCatalogue, isUpstreamWafOrTransient, UpstreamApiError } from "@/lib/api/catalogue";
import { checkRateLimit, getClientIp, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { hashString, sanitizePlainText } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const maint = await enforceMaintenanceGate(request);
  if (maint) return maint;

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

  try {
    const data = await fetchSearchCatalogue(query);
    if (isFirebaseAdminConfigured()) {
      const db = getAdminDb();
      const [ovSnap, entSnap] = await Promise.all([
        db.collection("catalogueOverrides").limit(500).get().catch(() => null),
        db.collection("contentEntitlements").limit(500).get().catch(() => null)
      ]);
      const ovMap = new Map<string, Record<string, unknown>>();
      const entMap = new Map<string, string>();
      ovSnap?.forEach((d) => ovMap.set(String(d.data().contentUrl || d.id), d.data()));
      entSnap?.forEach((d) => {
        if (d.data().accessLevel === "vip_only") {
          entMap.set(String(d.data().contentUrl || d.id), "vip_only");
        }
      });

      data.results = data.results
        .filter((item) => {
          const ov = ovMap.get(item.link) || ovMap.get(hashString(item.link));
          return !(ov?.hidden || ov?.published === false);
        })
        .map((item) => {
          const id = hashString(item.link);
          const ov = ovMap.get(item.link) || ovMap.get(id);
          const isVip = ov?.accessLevel === "vip_only" || entMap.get(item.link) === "vip_only" || entMap.get(id) === "vip_only";
          return {
            ...item,
            title: typeof ov?.title === "string" && ov.title ? ov.title : item.title,
            image: typeof ov?.poster === "string" && ov.poster ? ov.poster : item.image,
            accessLevel: isVip ? ("vip_only" as const) : ("free" as const)
          };
        });
    }

    return NextResponse.json({
      ...data,
      fallbackSuggested: data.results.length === 0
    });
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      if (isUpstreamWafOrTransient(err)) {
        return NextResponse.json(
          {
            error: { code: "UPSTREAM_WAF_BLOCKED", message: err.message },
            upstreamStatus: err.status,
            fallbackAllowed: true
          },
          { status: 502 }
        );
      }
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("SEARCH_ERROR", "Search request failed.", 502);
  }
}
