import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  return NextResponse.json({
    ok: true,
    uid: authRes.actor.uid,
    email: authRes.actor.email,
    role: authRes.actor.role,
    isAdmin: authRes.actor.isAdmin,
    authMethod: authRes.actor.authMethod
  });
}
