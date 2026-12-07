import { NextResponse, type NextRequest } from "next/server";
import { enforceCatalogueAccessGate } from "@/services/maintenance";
import { fetchTmdbEnrichment } from "@/lib/api/catalogue";
import { jsonError } from "@/lib/auth/server";
import { sanitizePlainText } from "@/lib/utils";

export async function GET(request: NextRequest) {
  const maint = await enforceCatalogueAccessGate(request);
  if (maint) return maint;

  const { searchParams } = new URL(request.url);
  const query = sanitizePlainText(searchParams.get("query") || "", 120);
  const type = searchParams.get("type") === "series" ? "series" : "movie";
  const year = sanitizePlainText(searchParams.get("year") || "", 8);

  if (!query) {
    return jsonError("VALIDATION_ERROR", "query parameter is required.", 422);
  }

  const result = await fetchTmdbEnrichment(query, type, year);
  if (result.status === "BLOCKED") {
    return NextResponse.json(result, { status: 503 });
  }
  return NextResponse.json(result);
}
