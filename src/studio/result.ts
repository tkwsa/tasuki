/** 失敗したときの中身。errors は定義の検証エラーなど、画面にそのまま出す文 */
export type Failure = { ok: false; status: number; errors: string[] };
export type Result<T> = { ok: true; value: T } | Failure;

export type Fetch = (request: Request) => Response | Promise<Response>;

/** 失敗を画面に出す文。中身が無ければ status から作る */
export function failureText(failure: Failure, requestFailed: (status: number) => string): string[] {
  return failure.errors.length > 0 ? failure.errors : [requestFailed(failure.status)];
}

/**
 * 依頼を送る。送れなかった（サーバーが止まっている・再起動中など）ときは status 0、
 * 失敗の応答なら本文の errors を Failure にして返し、画面を止めない
 */
export async function sendRequest(
  send: Fetch,
  url: string,
  init: RequestInit,
): Promise<{ ok: true; response: Response } | Failure> {
  let response: Response;
  try {
    response = await send(new Request(new URL(url, location.origin), init));
  } catch {
    return { ok: false, status: 0, errors: [] };
  }
  if (response.ok) {
    return { ok: true, response };
  }
  const json = (await response.json().catch(function () {
    return null;
  })) as { errors?: string[] } | null;
  return { ok: false, status: response.status, errors: json?.errors ?? [] };
}
