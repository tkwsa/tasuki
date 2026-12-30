import { useState } from "react";

/**
 * 保存やテスト実行でサーバーが返した、定義のエラー。送った定義と一緒に持ち、返る前に書き換えられていたら、
 * 今の定義のエラーとしては見せない（outdated で知らせる）
 */
export function useServerErrors(source: string, initial: string[]) {
  const [failed, setFailed] = useState({ source, errors: initial });
  const same = failed.source === source;
  return {
    errors: same ? failed.errors : [],
    outdated: same ? undefined : failed.errors[0],
    fail(sent: string, errors: string[]): void {
      setFailed({ source: sent, errors });
    },
    clear(): void {
      setFailed({ source, errors: [] });
    },
  };
}
