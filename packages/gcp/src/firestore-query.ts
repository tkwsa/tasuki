import { toValue } from "./firestore-values.ts";

type Filter = { field: string; op: "EQUAL" | "LESS_THAN"; value: string | Date };
/** newestBy は、その項目の新しい順に並べる */
export type Query = { where?: Filter; newestBy?: string; limit: number };

export function toStructuredQuery(collection: string, { where, newestBy, limit }: Query): object {
  const query: Record<string, object | number> = { from: [{ collectionId: collection }], limit };
  if (where !== undefined) {
    const { field, op, value } = where;
    query.where = { fieldFilter: { field: { fieldPath: field }, op, value: toValue(value) } };
  }
  if (newestBy !== undefined) {
    query.orderBy = [{ field: { fieldPath: newestBy }, direction: "DESCENDING" }];
  }
  return query;
}
