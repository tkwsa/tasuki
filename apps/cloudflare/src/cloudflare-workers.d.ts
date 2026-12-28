declare module "cloudflare:workers" {
  export type WorkflowStep = {
    do: (
      name: string,
      config: { retries: { limit: number; delay: number }; timeout: string },
      callback: () => Promise<string>,
    ) => Promise<string>;
  };

  export class WorkflowEntrypoint<Env> {
    protected env: Env;
    constructor(ctx: object, env: Env);
  }
}
