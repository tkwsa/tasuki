import { isWorkflowId, type ParseResult, parseWorkflow, type Workflow } from "./schema.ts";
import type { WorkflowFiles } from "./store-files.ts";
import { withVersion } from "./version.ts";

export type WorkflowEntry = { id: string; source: string } & ParseResult;

type ChangeListener = () => void | Promise<void>;

/** 定義を検証しながら読み書きする。置き場所は WorkflowFiles で差し替える */
export class WorkflowStore {
  readonly #files: WorkflowFiles;
  readonly #listeners: ChangeListener[] = [];

  constructor(files: WorkflowFiles) {
    this.#files = files;
  }

  async list(): Promise<WorkflowEntry[]> {
    const ids = (await this.#files.ids()).sort();
    const entries = await Promise.all(ids.map(this.get, this));
    return entries.filter(function (entry): entry is WorkflowEntry {
      return entry !== null;
    });
  }

  /** 定義が正しく読めたものだけを返す */
  async workflows(): Promise<Workflow[]> {
    return (await this.list()).flatMap(function (entry) {
      return entry.ok ? [entry.workflow] : [];
    });
  }

  /** 定義が正しく読めたものだけを返す（workflow ステップが呼ぶ先を引くのに使う） */
  async workflow(id: string): Promise<Workflow | null> {
    const entry = await this.get(id);
    return entry?.ok ? entry.workflow : null;
  }

  async get(id: string): Promise<WorkflowEntry | null> {
    if (!isWorkflowId(id)) {
      return null;
    }
    const source = await this.#files.read(id);
    if (source === null) {
      return null;
    }
    const parsed = await withVersion(parseWorkflow(source), source);
    if (!parsed.ok) {
      return { id, source, ok: false, errors: parsed.errors };
    }
    if (parsed.workflow.id !== id) {
      const error = `id「${parsed.workflow.id}」がファイル名「${id}.yaml」と一致しない`;
      return { id, source, ok: false, errors: [error] };
    }
    return { id, source, ok: true, workflow: parsed.workflow };
  }

  /** 既存の定義を上書きする。id は変えられない */
  async update(id: string, source: string): Promise<ParseResult> {
    const parsed = await withVersion(parseWorkflow(source), source);
    if (!parsed.ok) {
      return parsed;
    }
    if (parsed.workflow.id !== id) {
      return { ok: false, errors: [`id は「${id}」から変えられない`] };
    }
    if (!(await this.#files.update(id, source))) {
      return { ok: false, errors: [`ワークフロー「${id}」が見つからない`] };
    }
    await this.notify();
    return parsed;
  }

  /** 新しい定義を作る。同じ id があれば失敗する */
  async create(source: string): Promise<ParseResult> {
    const parsed = await withVersion(parseWorkflow(source), source);
    if (!parsed.ok) {
      return parsed;
    }
    if (!(await this.#files.create(parsed.workflow.id, source))) {
      return { ok: false, errors: [`ワークフロー「${parsed.workflow.id}」はすでにある`] };
    }
    await this.notify();
    return parsed;
  }

  onChange(listener: ChangeListener): void {
    this.#listeners.push(listener);
  }

  /** 定義が変わったことを知らせる。置き場所が外から書き換わったときにも呼ぶ（読むのは毎回なので、知らせるだけでよい） */
  async notify(): Promise<void> {
    for (const listener of this.#listeners) {
      await listener();
    }
  }
}
