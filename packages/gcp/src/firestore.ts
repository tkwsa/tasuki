import { type Query, toStructuredQuery } from "./firestore-query.ts";
import { type Document, type Fields, fromDocument, toValue } from "./firestore-values.ts";
import { requestWithRetry } from "./request.ts";

/** 書くときの条件。absent は無いとき、updateTime は読んだときから変わっていないときだけ書く */
type Condition = "absent" | { updateTime: string } | null;

export type Firestore = {
  /** 条件を満たさなければ書かずに false */
  write: (path: string, fields: Fields, condition: Condition) => Promise<boolean>;
  get: (path: string) => Promise<Document | undefined>;
  query: (collection: string, query: Query) => Promise<Document[]>;
};

const NOT_MET = new Set(["ALREADY_EXISTS", "FAILED_PRECONDITION"]);

/** Firestore の REST API の、使う分だけの client。documents は `.../databases/<d>/documents` までの URL */
export function createFirestore(
  documents: string,
  send: typeof fetch,
  accessToken: () => Promise<string>,
): Firestore {
  const root = documents.slice(documents.indexOf("projects/"));
  async function call(url: string, body?: object) {
    return requestWithRetry(send, url, async function init() {
      return {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${await accessToken()}`,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      };
    });
  }
  return {
    async write(path, fields, condition) {
      const encoded = Object.fromEntries(
        Object.entries(fields).map(function encode([key, value]) {
          return [key, toValue(value)];
        }),
      );
      const currentDocument = condition === "absent" ? { exists: false } : condition;
      const update = { name: `${root}/${path}`, fields: encoded };
      const writes = [{ update, ...(currentDocument === null ? {} : { currentDocument }) }];
      const result = await call(`${documents}:commit`, { writes });
      if (result.ok) {
        return true;
      }
      // 読んだあとに消えた（保持の期限切れ）ときの書き換えも、条件を満たさないのと同じ
      const gone = result.status === "NOT_FOUND" && typeof condition === "object";
      if (condition !== null && (NOT_MET.has(result.status) || gone)) {
        return false;
      }
      throw result.error;
    },
    async get(path) {
      const result = await call(`${documents}/${path}`);
      if (result.ok) {
        return fromDocument(result.body);
      }
      if (result.status === "NOT_FOUND") {
        return undefined;
      }
      throw result.error;
    },
    async query(collection, query) {
      const structuredQuery = toStructuredQuery(collection, query);
      const result = await call(`${documents}:runQuery`, { structuredQuery });
      if (!result.ok) {
        throw result.error;
      }
      // 当てはまるものが無いときも、document の無い要素が 1 つ返る
      return (result.body as { document?: object }[]).flatMap(function ({ document }) {
        return document === undefined ? [] : [fromDocument(document)];
      });
    },
  };
}
