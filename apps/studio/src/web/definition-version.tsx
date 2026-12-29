import { shortVersion } from "@tasuki/core/workflow/version.ts";
import type { Messages } from "./messages.ts";

type Props = { t: Messages; version: string; label?: string };

/** 定義の版（短い表記。全体は title に出す） */
export function DefinitionVersion({ t, version, label = t.version }: Props) {
  return (
    <span className="muted" title={`${version}\n${t.versionHint}`}>
      {label} <code>{shortVersion(version)}</code>
    </span>
  );
}
