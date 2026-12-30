declare module "cloudflare:workers" {
  export type WorkflowStep = {
    do: (
      name: string,
      config: { retries: { limit: number; delay: number }; timeout: string },
      callback: () => Promise<string>,
    ) => Promise<string>;
    /** ms だけ待つ。instance が落ちても待ち直さない */
    sleep: (name: string, ms: number) => Promise<void>;
    /** 同じ type の sendEvent が届くまで待つ。待ち始める前に届いたものも受け取る。期限が過ぎたら投げる */
    waitForEvent: <T>(
      name: string,
      options: { type: string; timeout: number },
    ) => Promise<{ payload: T }>;
  };

  export class WorkflowEntrypoint<Env> {
    protected env: Env;
    constructor(ctx: object, env: Env);
  }
}
