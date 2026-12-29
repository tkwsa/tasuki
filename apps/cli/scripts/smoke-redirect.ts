import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

/** 手元の Workers に渡す環境変数を書く */
export function writeVars(dir: string, vars: Record<string, string>): Promise<void> {
  const lines = Object.entries(vars).map(function line([name, value]) {
    return `${name}=${value}\n`;
  });
  return writeFile(join(dir, ".dev.vars"), lines.join(""));
}

/**
 * リダイレクトするサーバー。/inside は同じ宛先の /end へ、/outside は許可していない宛先
 * （同じサーバーを localhost で呼んだもの）の /end へ送る。/end に届いた Host を seen に残す
 */
export async function withRedirects(
  use: (origin: string, seen: (string | undefined)[]) => Promise<void>,
): Promise<void> {
  const seen: (string | undefined)[] = [];
  const server = createServer(function answer(request, response) {
    const { port } = server.address() as AddressInfo;
    if (request.url === "/end") {
      seen.push(request.headers.host);
      response.end("arrived");
      return;
    }
    const location = request.url === "/inside" ? "/end" : `http://localhost:${port}/end`;
    response.writeHead(302, { location }).end();
  });
  await new Promise<void>(function listen(done) {
    server.listen(0, "127.0.0.1", done);
  });
  try {
    const { port } = server.address() as AddressInfo;
    await use(`http://127.0.0.1:${port}`, seen);
  } finally {
    server.close();
  }
}
