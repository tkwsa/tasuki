type Value = { stringValue?: string; timestampValue?: string };
type Doc = { name: string; fields: Record<string, Value>; updateTime: string };
type Write = {
  update: { name: string; fields: Record<string, Value> };
  currentDocument?: { exists?: boolean; updateTime?: string };
};

const fail = (code: number, status: string) =>
  Response.json({ error: { code, status, message: status } }, { status: code });
const textOf = (value: Value | undefined) => value?.stringValue ?? value?.timestampValue;

/**
 * Firestore の REST API のうち、使う分だけを真似る。before が応答を返すか投げると、それを代わりに使う。
 * after は書いたあとに呼び、投げると「書けたのに応答が届かなかった」になる
 */
export const fakeFirestore = () => {
  const docs = new Map<string, Doc>();
  const calls: string[] = [];
  let clock = 0;
  const hooks: { before?: (kind: string) => Response | undefined; after?: (kind: string) => void } =
    {};
  const commit = ({ writes }: { writes: Write[] }) => {
    const [write] = writes;
    if (write === undefined || writes.length !== 1) {
      return fail(400, "INVALID_ARGUMENT");
    }
    const { update, currentDocument: condition } = write;
    const current = docs.get(update.name);
    if (condition?.exists === false && current !== undefined) {
      return fail(409, "ALREADY_EXISTS");
    }
    if (condition?.updateTime !== undefined && condition.updateTime !== current?.updateTime) {
      return current === undefined ? fail(404, "NOT_FOUND") : fail(400, "FAILED_PRECONDITION");
    }
    clock += 1;
    const updateTime = new Date(clock).toISOString();
    docs.set(update.name, { ...update, updateTime });
    return Response.json({ writeResults: [{ updateTime }], commitTime: updateTime });
  };
  const query = (body: {
    structuredQuery: {
      from: { collectionId: string }[];
      where?: { fieldFilter: { field: { fieldPath: string }; op: string; value: Value } };
      orderBy?: { field: { fieldPath: string }; direction: string }[];
      limit: number;
    };
  }) => {
    const { from, where, orderBy, limit } = body.structuredQuery;
    const filter = where?.fieldFilter;
    const by = orderBy?.[0]?.field.fieldPath;
    const found = [...docs.values()]
      .filter(({ name }) => name.includes(`/documents/${from[0]?.collectionId}/`))
      .filter(({ fields }) => {
        const value = textOf(fields[filter?.field.fieldPath ?? ""]);
        const target = textOf(filter?.value) ?? "";
        return (
          filter === undefined ||
          (value !== undefined && (filter.op === "EQUAL" ? value === target : value < target))
        );
      })
      .sort((a, b) =>
        by === undefined
          ? 0
          : (textOf(b.fields[by]) ?? "").localeCompare(textOf(a.fields[by]) ?? ""),
      )
      .slice(0, limit);
    return Response.json(
      found.length === 0
        ? [{ readTime: "t" }]
        : found.map((document) => ({ document, readTime: "t" })),
    );
  };
  const send = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace("/v1/", "");
    const kind = path.endsWith(":commit") ? "commit" : path.endsWith(":runQuery") ? "query" : "get";
    calls.push(kind);
    const early = hooks.before?.(kind);
    if (early !== undefined) {
      return early;
    }
    if (kind === "get") {
      const doc = docs.get(path);
      return doc === undefined ? fail(404, "NOT_FOUND") : Response.json(doc);
    }
    const body = JSON.parse(String(init.body));
    const response = kind === "commit" ? commit(body) : query(body);
    hooks.after?.(kind);
    return response;
  }) as unknown as typeof fetch;
  return { send, docs, calls, hooks };
};
