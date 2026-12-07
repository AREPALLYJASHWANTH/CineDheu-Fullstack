import { NextResponse } from "next/server";
import { getPublicMaintenanceStatus } from "@/services/maintenance";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getPublicMaintenanceStatus();
    return NextResponse.json(status, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=5, stale-while-revalidate=10"
      }
    });
  } catch {
    return NextResponse.json(
      { error: { code: "STATUS_UNAVAILABLE", message: "Could not read application status." } },
      { status: 500 }
    );
  }
}
