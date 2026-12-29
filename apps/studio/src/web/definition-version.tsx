import { shortVersion } from "@tasuki/core/workflow/version.ts";
import type { Messages } from "./messages.ts";

/** 定義の版（短い表記。全体は title に出す） */
export function DefinitionVersion({ t, version }: { t: Messages; version: string }) {
  return (
    <span className="muted" title={`${version}\n${t.versionHint}`}>
      {t.version} <code>{shortVersion(version)}</code>
    </span>
  );
}
