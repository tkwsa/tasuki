/** 失敗したときの中身。errors は定義の検証エラーなど、画面にそのまま出す文 */
export type Failure = { ok: false; status: number; errors: string[] };
export type Result<T> = { ok: true; value: T } | Failure;

export type Fetch = (request: Request) => Response | Promise<Response>;

/** 失敗を画面に出す文。中身が無ければ status から作る */
export function failureText(failure: Failure, requestFailed: (status: number) => string): string[] {
  return failure.errors.length > 0 ? failure.errors : [requestFailed(failure.status)];
}
