/**
 * Minimal in-memory Firestore-compatible mock supporting `collection().doc()`,
 * `where().limit().get()`, `set(..., { merge: true })`, and `runTransaction()`.
 * Used strictly in isolated unit/integration tests when Firestore emulator is unavailable.
 */
export function createMockFirestore(initialCollections: Record<string, Record<string, Record<string, any>>> = {}) {
  const store: Record<string, Map<string, Record<string, any>>> = {};
  let autoIdSeq = 1;

  for (const [col, docs] of Object.entries(initialCollections)) {
    const map = new Map<string, Record<string, any>>();
    for (const [id, data] of Object.entries(docs)) {
      map.set(id, { ...data });
    }
    store[col] = map;
  }

  function ensureCol(name: string) {
    if (!store[name]) store[name] = new Map();
    return store[name];
  }

  function resolveValues(data: Record<string, any>, existing: Record<string, any> | undefined, merge?: boolean) {
    const base = merge && existing ? { ...existing } : {};
    const out: Record<string, any> = { ...base };
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === "object" && v.constructor?.name === "FieldValue") {
        out[k] = new Date().toISOString();
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  function makeDocRef(colName: string, docId: string) {
    return {
      id: docId,
      path: `${colName}/${docId}`,
      colName,
      collection: (sub: string) => makeCollectionRef(`${colName}/${docId}/${sub}`),
      async get() {
        const col = ensureCol(colName);
        const val = col.get(docId);
        return {
          id: docId,
          exists: val !== undefined,
          ref: makeDocRef(colName, docId),
          data: () => (val ? { ...val } : undefined)
        };
      },
      async set(data: Record<string, any>, opts?: { merge?: boolean }) {
        const col = ensureCol(colName);
        col.set(docId, resolveValues(data, col.get(docId), opts?.merge));
      }
    };
  }

  function makeCollectionRef(colName: string) {
    const filters: Array<{ field: string; op: string; value: unknown }> = [];
    let lim = 1000;

    const queryObj: any = {
      doc: (id?: string) => makeDocRef(colName, id || `auto_${autoIdSeq++}`),
      add: async (data: Record<string, any>) => {
        const ref = makeDocRef(colName, `auto_${autoIdSeq++}`);
        await ref.set(data);
        return ref;
      },
      where: (field: string, op: string, value: unknown) => {
        filters.push({ field, op, value });
        return queryObj;
      },
      orderBy: () => queryObj,
      limit: (n: number) => {
        lim = n;
        return queryObj;
      },
      async get() {
        const col = ensureCol(colName);
        const docs: any[] = [];
        for (const [id, data] of col.entries()) {
          let ok = true;
          for (const f of filters) {
            if (f.op === "==") ok = ok && data[f.field] === f.value;
          }
          if (ok) {
            docs.push({
              id,
              exists: true,
              ref: makeDocRef(colName, id),
              data: () => ({ ...data })
            });
          }
          if (docs.length >= lim) break;
        }
        return { docs, empty: docs.length === 0, size: docs.length };
      }
    };
    return queryObj;
  }

  const db: any = {
    collection: (name: string) => makeCollectionRef(name),
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      return {
        set: (ref: any, data: Record<string, any>, opts?: { merge?: boolean }) => {
          ops.push(() => ref.set(data, opts));
        },
        delete: (ref: any) => {
          ops.push(async () => {
            ensureCol(ref.colName).delete(ref.id);
          });
        },
        async commit() {
          for (const op of ops) await op();
        }
      };
    },
    async runTransaction(fn: (tx: any) => Promise<any>) {
      const tx = {
        get: (target: any) => target.get(),
        set: (ref: any, data: Record<string, any>, opts?: { merge?: boolean }) => ref.set(data, opts)
      };
      return fn(tx);
    },
    _dump: (col: string) => Object.fromEntries(ensureCol(col).entries())
  };

  return db;
}
