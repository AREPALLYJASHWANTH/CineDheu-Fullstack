import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/server";
import { fetchHomeCatalogue } from "@/lib/api/catalogue";
import type { HomeResponse } from "@/lib/schemas/catalogue";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { scanCatalogueHealth, type ContentHealthItem } from "@/services/catalogue/content-health";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  let sourceItems: ContentHealthItem[] = [];
  let sourceAvailable = false;
  let sourceError = "";

  try {
    const result = await fetchHomeCatalogue(null, false);
    const home = result.data as HomeResponse;
    sourceItems = (home.sections || []).flatMap((section) => section.items || []);
    sourceAvailable = true;
  } catch (err) {
    sourceError = err instanceof Error ? err.message : "Upstream catalogue could not be read.";
  }

  let customItems: ContentHealthItem[] = [];
  let customSourceAvailable = false;
  let customSourceError = "";

  try {
    if (isFirebaseAdminConfigured()) {
      const db = getAdminDb();
      const snap = await db.collection("customCatalogue").limit(300).get();
      customItems = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      customSourceAvailable = true;
    }
  } catch (err) {
    customSourceError = err instanceof Error ? err.message : "Custom catalogue could not be read.";
  }

  const checkedAt = new Date().toISOString();
  const report = scanCatalogueHealth([...sourceItems, ...customItems], checkedAt);
  return NextResponse.json({
    ...report,
    sourceAvailable,
    sourceError,
    customSourceAvailable,
    customSourceError
  });
}
