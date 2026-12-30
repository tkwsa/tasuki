declare module "cloudflare:workers" {
  export type WorkflowStep = {
    do: (
      name: string,
      config: { retries: { limit: number; delay: number }; timeout: string },
      callback: () => Promise<string>,
    ) => Promise<string>;
    /** ms だけ待つ。instance が落ちても待ち直さない */
    sleep: (name: string, ms: number) => Promise<void>;
  };

  export class WorkflowEntrypoint<Env> {
    protected env: Env;
    constructor(ctx: object, env: Env);
  }
}
