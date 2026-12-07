import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { fsRestCreateDoc } from "@/lib/firebase/firestore-rest";

export interface AuditRecordInput {
  actorUid: string;
  actorEmail?: string;
  action: string;
  entity: string;
  before?: unknown;
  after?: unknown;
  targetUid?: string;
  metadata?: Record<string, unknown>;
}

export async function writeAdminAudit(db: Firestore, input: AuditRecordInput): Promise<string> {
  const ref = await db.collection("adminAudit").add({
    actorUid: input.actorUid,
    actorEmail: input.actorEmail || "",
    action: input.action,
    entity: input.entity,
    before: input.before ?? null,
    after: input.after ?? null,
    metadata: input.metadata ?? null,
    createdAt: FieldValue.serverTimestamp()
  });
  return ref.id;
}

export async function writeAdminAuditViaRest(bearerToken: string, input: AuditRecordInput): Promise<void> {
  await fsRestCreateDoc(
    "adminAudit",
    {
      actorUid: input.actorUid,
      actorEmail: input.actorEmail || "",
      action: input.action,
      entity: input.entity,
      before: input.before ?? null,
      after: input.after ?? null,
      metadata: input.metadata ?? null,
      createdAt: new Date().toISOString()
    },
    bearerToken
  ).catch(() => {});
}

export async function writeVipAudit(db: Firestore, input: AuditRecordInput): Promise<string> {
  const ref = await db.collection("vipAudit").add({
    actorUid: input.actorUid,
    actorEmail: input.actorEmail || "",
    targetUid: input.targetUid || "",
    action: input.action,
    entity: input.entity,
    before: input.before ?? null,
    after: input.after ?? null,
    metadata: input.metadata ?? null,
    createdAt: FieldValue.serverTimestamp()
  });
  return ref.id;
}
