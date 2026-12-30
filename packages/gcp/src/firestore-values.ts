/** 使う値は文字列と時刻だけ（中身は JSON の文字列にして、1 つの項目に入れる） */
export type Fields = Record<string, string | Date>;

export type Document = { fields: Record<string, string>; updateTime: string };

type RawValue = { stringValue?: string; timestampValue?: string };

export function toValue(value: string | Date): RawValue {
  return typeof value === "string"
    ? { stringValue: value }
    : { timestampValue: value.toISOString() };
}

/** 応答のドキュメントを読む。時刻も文字列のまま返す */
export function fromDocument(raw: object): Document {
  const { fields = {}, updateTime = "" } = raw as {
    fields?: Record<string, RawValue>;
    updateTime?: string;
  };
  return {
    updateTime,
    fields: Object.fromEntries(
      Object.entries(fields).map(function decode([key, value]) {
        return [key, value.stringValue ?? value.timestampValue ?? ""];
      }),
    ),
  };
}
