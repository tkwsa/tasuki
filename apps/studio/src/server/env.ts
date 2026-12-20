import { portEnv } from "@tasuki/core/env.ts";

// 画面の待ち受け先
export const PORT = portEnv("PORT", 3000);
// 画面に認証が無いので、既定では手元からしか開けないようにする
export const HOST = process.env.HOST ?? "127.0.0.1";

/** 画面を開いてよい Host ヘッダー。手元の名前に、待ち受けるホストを足す */
export function allowedHosts(host: string, port: number): string[] {
  const local = [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
  return local.includes(`${host}:${port}`) ? local : [...local, `${host}:${port}`];
}
