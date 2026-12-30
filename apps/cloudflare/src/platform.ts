// Cloudflare の binding のうち使うところだけの型。@cloudflare/workers-types は DOM の型とぶつかるので入れない

export type D1Statement = {
  bind: (...values: (string | number)[]) => D1Statement;
  all: () => Promise<{ results: { result: string }[] }>;
};

export type D1 = {
  prepare: (sql: string) => D1Statement;
  batch: (statements: D1Statement[]) => Promise<{ results: { result?: unknown }[] }[]>;
};

export type JobInstance = {
  status: () => Promise<{ status: string }>;
  sendEvent: (event: { type: string; payload: object }) => Promise<void>;
};

export type JobsBinding = {
  /** 無い id なら投げる */
  get: (id: string) => Promise<JobInstance>;
  create: (options: { id?: string; params: object }) => Promise<unknown>;
};

export type RateLimitBinding = {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
};

export type ExecutionContext = { waitUntil: (promise: Promise<unknown>) => void };

export type AssetsBinding = { fetch: (request: Request) => Promise<Response> };

/** wrangler.studio.jsonc で付ける binding と値 */
export type StudioEnv = {
  DB: D1;
  ASSETS: AssetsBinding;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
};

/** wrangler.jsonc で付ける binding と、secret に置く値 */
export type TasukiEnv = {
  DB: D1;
  JOBS: JobsBinding;
  BOT_RUNS: RateLimitBinding;
  SLACK_BOT_TOKEN?: string;
  SLACK_SIGNING_SECRET?: string;
};
