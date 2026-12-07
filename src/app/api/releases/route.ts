import { NextResponse, type NextRequest } from "next/server";
import { fetchGithubReleases, verifyGithubReleaseMetadata, UpstreamApiError } from "@/lib/api/catalogue";
import { jsonError } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const verifyTag = searchParams.get("verifyTag")?.trim() || "";

  try {
    const releases = await fetchGithubReleases();
    if (verifyTag) {
      const target = releases.find((r) => r.tagName === verifyTag);
      if (!target) {
        return jsonError("NOT_FOUND", `Release ${verifyTag} not found.`, 404);
      }
      const verification = await verifyGithubReleaseMetadata(target);
      return NextResponse.json({ release: target, verification });
    }
    return NextResponse.json({ releases });
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("RELEASES_ERROR", "Could not fetch releases from GitHub.", 502);
  }
}
