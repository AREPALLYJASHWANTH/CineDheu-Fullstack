import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { AI_WORKER_URL } from "@/lib/constants";
import { enforceCatalogueAccessGate, getPublicAppConfig } from "@/services/maintenance";
import { checkRateLimit, getClientIp, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";

const AiChatSchema = z.object({
  message: z.string().trim().min(1).max(800),
  language: z.enum(["en", "bn"]).default("en"),
  imageBase64: z.string().max(4_000_000).optional(),
  imageUrl: z.string().url().max(1000).optional()
});

export async function POST(request: NextRequest) {
  const maint = await enforceCatalogueAccessGate(request);
  if (maint) return maint;

  const cfg = await getPublicAppConfig();
  if (!cfg.featureFlags.aiEnabled) {
    return jsonError("AI_DISABLED", "Dheu AI is currently disabled by the administrator.", 403);
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit(`ai:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return jsonError("RATE_LIMITED", "Too many Dheu AI requests. Please wait a moment.", 429);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = AiChatSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Enter a valid message (1-800 chars).", 422);
  }

  const { message, language, imageBase64, imageUrl } = parsed.data;
  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;

  // Match active Firestore knowledge entries for fast local/curated answers
  let matchedKnowledge: Array<{ id: string; category: string; question: string; answer: string }> = [];
  if (db) {
    try {
      const snap = await db.collection("aiKnowledge").where("active", "==", true).limit(200).get();
      const lower = message.toLowerCase();
      matchedKnowledge = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as Record<string, any>)
        .filter((k) => {
          const keywords = [
            ...(Array.isArray(k.keywordsEn) ? k.keywordsEn : []),
            ...(Array.isArray(k.keywordsBn) ? k.keywordsBn : [])
          ].map((w) => String(w).toLowerCase());
          return (
            keywords.some((kw) => kw && lower.includes(kw)) ||
            String(k.question || "").toLowerCase().includes(lower)
          );
        })
        .slice(0, 3)
        .map((k) => ({
          id: k.id,
          category: String(k.category || ""),
          question: String(k.question || ""),
          answer: String(k.answer || "")
        }));

      await db
        .collection("aiStats")
        .doc("daily")
        .set(
          {
            totalChats: FieldValue.increment(1),
            [language === "bn" ? "bnChats" : "enChats"]: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        )
        .catch(() => {});
    } catch {
      // Non-fatal
    }
  }

  try {
    const workerPayload: Record<string, unknown> = { message, language };
    if (imageBase64) workerPayload.image = imageBase64;
    if (imageUrl) workerPayload.imageUrl = imageUrl;

    const workerRes = await fetch(AI_WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(workerPayload),
      signal: AbortSignal.timeout(20000)
    });

    if (workerRes.ok) {
      const data = (await workerRes.json()) as Record<string, unknown>;
      const replyText = String(data.reply || data.message || "").trim();
      const kbAppendix = matchedKnowledge.length
        ? `\n\n${matchedKnowledge.map((k) => `• ${k.answer}`).join("\n")}`
        : "";
      return NextResponse.json({
        ok: true,
        reply: (replyText || matchedKnowledge[0]?.answer || "I could not find an answer.") + (replyText ? kbAppendix : ""),
        identifiedTitles: Array.isArray(data.identifiedTitles) ? data.identifiedTitles : [],
        knowledgeHits: matchedKnowledge,
        model: data.model || "dheu-ai"
      });
    }

    if (matchedKnowledge.length) {
      return NextResponse.json({
        ok: true,
        reply: matchedKnowledge.map((k) => k.answer).join("\n\n"),
        identifiedTitles: [],
        knowledgeHits: matchedKnowledge,
        model: "firestore-knowledge"
      });
    }

    return jsonError("AI_UPSTREAM_ERROR", `Dheu AI returned HTTP ${workerRes.status}.`, workerRes.status);
  } catch {
    if (matchedKnowledge.length) {
      return NextResponse.json({
        ok: true,
        reply: matchedKnowledge.map((k) => k.answer).join("\n\n"),
        identifiedTitles: [],
        knowledgeHits: matchedKnowledge,
        model: "firestore-knowledge"
      });
    }
    return jsonError("AI_UNAVAILABLE", "Dheu AI could not be reached right now.", 502);
  }
}
