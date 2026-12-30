import { metadataAccessToken } from "./access-token.ts";
import { createFirestore, type Firestore } from "./firestore.ts";

const SCHEME = "firestore:";
const TARGET = /^firestore:\/\/(projects\/[^/\s]+\/databases\/[^/\s]+)$/;

export function isFirestoreUrl(runsDb: string): boolean {
  return runsDb.startsWith(SCHEME);
}

/**
 * RUNS_DB の `firestore://projects/<project>/databases/<database>` を開く。形が違えば起動を止める。
 * FIRESTORE_EMULATOR_HOST（ホスト:ポート）があれば、本物ではなくエミュレータに送る
 */
export function firestoreFromEnv(env: NodeJS.ProcessEnv, send: typeof fetch): Firestore {
  const raw = env.RUNS_DB ?? "";
  const database = TARGET.exec(raw)?.[1];
  if (database === undefined) {
    throw new Error(`RUNS_DB は firestore://projects/<p>/databases/<d> の形にする（${raw}）`);
  }
  const emulator = env.FIRESTORE_EMULATOR_HOST ?? "";
  if (emulator !== "") {
    return createFirestore(`http://${emulator}/v1/${database}/documents`, send, async function () {
      return "owner";
    });
  }
  const documents = `https://firestore.googleapis.com/v1/${database}/documents`;
  return createFirestore(documents, send, metadataAccessToken(send));
}
