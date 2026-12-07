import { NextResponse, type NextRequest } from "next/server";
import { enforceCatalogueAccessGate } from "@/services/maintenance";
import { jsonError } from "@/lib/auth/server";
import { normalizeUrl } from "@/lib/utils";

export async function GET(request: NextRequest) {
  const maint = await enforceCatalogueAccessGate(request);
  if (maint) return maint;

  const { searchParams } = new URL(request.url);
  const subUrl = normalizeUrl(searchParams.get("url") || "");
  if (!subUrl) {
    return jsonError("VALIDATION_ERROR", "Valid HTTPS subtitle URL is required.", 422);
  }

  let parsed: URL;
  try {
    parsed = new URL(subUrl);
  } catch {
    return jsonError("VALIDATION_ERROR", "Invalid subtitle URL.", 422);
  }

  // Block SSRF to private IP/localhost addresses
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    host.endsWith(".local")
  ) {
    return jsonError("FORBIDDEN_HOST", "Subtitle host is not permitted.", 403);
  }

  try {
    const res = await fetch(subUrl, {
      signal: AbortSignal.timeout(15000),
      cache: "no-store"
    });
    if (!res.ok) {
      return jsonError("SUBTITLE_FETCH_FAILED", `Subtitle fetch failed (HTTP ${res.status}).`, res.status);
    }
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    let text = await res.text();
    const trimmed = text.replace(/^\uFEFF/, "").trim();
    const bodyAfterHeader = trimmed.replace(/^WEBVTT[^\r\n]*[\r\n]*/i, "").trim();
    const looksLikeMarkupError =
      trimmed.startsWith("<?xml") ||
      trimmed.startsWith("<!doctype") ||
      trimmed.startsWith("<html") ||
      trimmed.startsWith("<Error") ||
      trimmed.startsWith("<error") ||
      bodyAfterHeader.startsWith("<?xml") ||
      bodyAfterHeader.startsWith("<!doctype") ||
      bodyAfterHeader.startsWith("<html") ||
      bodyAfterHeader.startsWith("<Error") ||
      bodyAfterHeader.startsWith("<error") ||
      contentType.includes("xml") ||
      contentType.includes("text/html");
    if (!trimmed || trimmed.length < 4 || looksLikeMarkupError) {
      return jsonError("SUBTITLE_NOT_FOUND", "Subtitle track was not found or returned invalid markup.", 404);
    }
    if (!/^WEBVTT/i.test(trimmed)) {
      text = text.replace(/\r/g, "").replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
      if (!/^WEBVTT/i.test(text.trim())) {
        text = `WEBVTT\n\n${text}`;
      }
    }
    return new NextResponse(text, {
      status: 200,
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        "Cache-Control": "public, max-age=300"
      }
    });
  } catch {
    return jsonError("SUBTITLE_TIMEOUT", "Could not fetch external subtitle.", 504);
  }
}
