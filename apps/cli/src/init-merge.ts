import { isScalar, parseDocument } from "yaml";

// すでにあるファイルに足りないものだけを足す。書いてある値は変えない。足すものが無ければ null

/** package.json の scripts に足す */
export function mergeScripts(source: string, scripts: Record<string, string>): string | null {
  const manifest = JSON.parse(source) as { scripts?: Record<string, string> };
  const missing = Object.entries(scripts).filter(function ([name]) {
    return manifest.scripts?.[name] === undefined;
  });
  if (missing.length === 0) {
    return null;
  }
  const indent = /^[ \t]+(?=")/m.exec(source)?.[0] ?? "  ";
  const merged = { ...manifest, scripts: { ...manifest.scripts, ...Object.fromEntries(missing) } };
  return `${JSON.stringify(merged, null, indent)}\n`;
}

/** 同じ名前で別の中身の script。残すので、tasuki のものではないと知らせる */
export function conflictingScripts(source: string, scripts: Record<string, string>): string[] {
  const written = (JSON.parse(source) as { scripts?: Record<string, string> }).scripts ?? {};
  return Object.entries(scripts).flatMap(function ([name, command]) {
    const same = written[name] === undefined || written[name] === command;
    return same
      ? []
      : [`注意      scripts.${name} は別の内容がある（tasuki のものは \`${command}\`）`];
  });
}

/** .gitignore に行を足す。`node_modules` と `node_modules/` は同じとみなす */
export function mergeIgnores(source: string, names: string[]): string | null {
  const written = new Set(
    source.split(/\r?\n/).map(function (line) {
      return line.trim().replace(/^\//, "").replace(/\/$/, "");
    }),
  );
  const missing = names.filter(function (name) {
    return !written.has(name.replace(/\/$/, ""));
  });
  if (missing.length === 0) {
    return null;
  }
  const head = source === "" || source.endsWith("\n") ? source : `${source}\n`;
  return `${head}${missing.join("\n")}\n`;
}

/** pnpm-workspace.yaml の allowBuilds に、動かさないビルドスクリプトとして足す（コメントは残す） */
export function mergeAllowBuilds(source: string, packages: string[]): string | null {
  const document = parseDocument(source);
  if (document.errors.length > 0) {
    throw new Error("pnpm-workspace.yaml を YAML として読めない");
  }
  // `allowBuilds:` だけ書いてあって値が空なら、空の一覧とみなす
  const written = document.get("allowBuilds", true);
  if (isScalar(written) && written.value === null) {
    document.delete("allowBuilds");
  }
  const missing = packages.filter(function (name) {
    return !document.hasIn(["allowBuilds", name]);
  });
  if (missing.length === 0) {
    return null;
  }
  for (const name of missing) {
    document.setIn(["allowBuilds", name], false);
  }
  return document.toString();
}
