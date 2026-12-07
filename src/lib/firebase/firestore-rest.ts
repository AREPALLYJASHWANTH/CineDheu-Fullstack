import { PUBLIC_FIREBASE_CONFIG } from "@/lib/constants";

function firestoreBaseUrl(): string {
  const projectId = PUBLIC_FIREBASE_CONFIG.projectId;
  const dbId = PUBLIC_FIREBASE_CONFIG.databaseId || "(default)";
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

export function decodeFirestoreValue(v: unknown): unknown {
  if (!v || typeof v !== "object") return undefined;
  const obj = v as Record<string, unknown>;
  if ("stringValue" in obj) return obj.stringValue;
  if ("booleanValue" in obj) return obj.booleanValue;
  if ("integerValue" in obj) return Number(obj.integerValue);
  if ("doubleValue" in obj) return Number(obj.doubleValue);
  if ("timestampValue" in obj) return obj.timestampValue;
  if ("nullValue" in obj) return null;
  if ("arrayValue" in obj) {
    const av = obj.arrayValue as { values?: unknown[] };
    return Array.isArray(av?.values) ? av.values.map(decodeFirestoreValue) : [];
  }
  if ("mapValue" in obj) {
    const mv = obj.mapValue as { fields?: Record<string, unknown> };
    return decodeFirestoreFields(mv?.fields);
  }
  return undefined;
}

export function decodeFirestoreFields(fields?: Record<string, unknown>): Record<string, any> {
  if (!fields) return {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

export function encodeFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (typeof val === "string") {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(val)) {
      return { timestampValue: val };
    }
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item))
      }
    };
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (obj.__serverTimestamp === true || obj.constructor?.name === "FieldValue") {
      return { timestampValue: new Date().toISOString() };
    }
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function encodeFirestoreFields(data: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  }
  return fields;
}

function docIdFromName(name: string): string {
  const idx = name.lastIndexOf("/");
  return idx >= 0 ? name.slice(idx + 1) : name;
}

export async function fsRestGetDoc(
  docPath: string,
  bearerToken?: string
): Promise<{ exists: boolean; id: string; data: Record<string, any> | null }> {
  const cleanPath = docPath.replace(/^\/+/, "");
  const res = await fetch(`${firestoreBaseUrl()}/${cleanPath}`, {
    headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(8000)
  });
  if (res.status === 404) {
    return { exists: false, id: docIdFromName(cleanPath), data: null };
  }
  if (!res.ok) {
    throw new Error(`Firestore REST GET ${cleanPath} failed (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as { name?: string; fields?: Record<string, unknown> };
  return {
    exists: true,
    id: docIdFromName(json.name || cleanPath),
    data: decodeFirestoreFields(json.fields)
  };
}

export async function fsRestPatchDoc(
  docPath: string,
  data: Record<string, unknown>,
  bearerToken: string
): Promise<void> {
  const cleanPath = docPath.replace(/^\/+/, "");
  const cleanData: Record<string, unknown> = {};
  const maskKeys: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      cleanData[k] = v;
      maskKeys.push(k);
    }
  }
  if (!maskKeys.length) return;
  const url = new URL(`${firestoreBaseUrl()}/${cleanPath}`);
  for (const k of maskKeys) {
    url.searchParams.append("updateMask.fieldPaths", k);
  }
  const res = await fetch(url.toString(), {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ fields: encodeFirestoreFields(cleanData) }),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Firestore REST PATCH ${cleanPath} failed (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
}

export async function fsRestCreateDoc(
  collectionPath: string,
  data: Record<string, unknown>,
  bearerToken: string,
  docId?: string
): Promise<string> {
  const cleanCol = collectionPath.replace(/^\/+/, "");
  const url = new URL(`${firestoreBaseUrl()}/${cleanCol}`);
  if (docId) url.searchParams.set("documentId", docId);
  const res = await fetch(url.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ fields: encodeFirestoreFields(data) }),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Firestore REST CREATE ${cleanCol} failed (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
  const json = (await res.json()) as { name?: string };
  return docIdFromName(json.name || "");
}

export async function fsRestDeleteDoc(docPath: string, bearerToken: string): Promise<void> {
  const cleanPath = docPath.replace(/^\/+/, "");
  const res = await fetch(`${firestoreBaseUrl()}/${cleanPath}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${bearerToken}` },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Firestore REST DELETE ${cleanPath} failed (HTTP ${res.status}).`);
  }
}

export async function fsRestListCollection(
  collectionPath: string,
  bearerToken?: string,
  pageSize = 200
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const cleanCol = collectionPath.replace(/^\/+/, "");
  const url = `${firestoreBaseUrl()}/${cleanCol}?pageSize=${Math.min(300, Math.max(1, pageSize))}`;
  const res = await fetch(url, {
    headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    if (res.status === 404) return [];
    throw new Error(`Firestore REST LIST ${cleanCol} failed (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as {
    documents?: Array<{ name: string; fields?: Record<string, unknown> }>;
  };
  return (json.documents || []).map((d) => ({
    id: docIdFromName(d.name),
    data: decodeFirestoreFields(d.fields)
  }));
}

export async function fsRestQueryEquals(
  collectionId: string,
  field: string,
  value: string | number | boolean,
  bearerToken: string,
  limitCount = 50
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const projectId = PUBLIC_FIREBASE_CONFIG.projectId;
  const dbId = PUBLIC_FIREBASE_CONFIG.databaseId || "(default)";
  const runUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;
  const res = await fetch(runUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath: field },
            op: "EQUAL",
            value: encodeFirestoreValue(value)
          }
        },
        limit: limitCount
      }
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, unknown> } }>;
  return rows
    .filter((r) => Boolean(r.document))
    .map((r) => ({
      id: docIdFromName(r.document!.name),
      data: decodeFirestoreFields(r.document!.fields)
    }));
}
