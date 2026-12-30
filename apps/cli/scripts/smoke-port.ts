import { randomInt } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";

// OS が外への接続に自動で割り当てる範囲（Linux は 32768 から、macOS は 49152 から）を避ける
const FIRST_PORT = 20_000;
const LAST_PORT = 29_999;

export async function isFree(port: number): Promise<boolean> {
  const server = createServer().listen(port, "127.0.0.1");
  try {
    await once(server, "listening");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") {
      throw error;
    }
    return false;
  }
  server.close();
  await once(server, "close");
  return true;
}

export async function freePort(): Promise<number> {
  for (;;) {
    const port = randomInt(FIRST_PORT, LAST_PORT + 1);
    if (await isFree(port)) {
      return port;
    }
  }
}
