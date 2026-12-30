/** Location をそのままの UTF-8 で送るサーバーもある。ヘッダーは 1 バイト 1 文字で読まれるので戻す（fetch の既定と同じ） */
function decodeLocation(location: string): string {
  const codes = Array.from(location, function code(char) {
    return char.charCodeAt(0);
  });
  const isBytes = codes.every(function oneByte(code) {
    return code <= 0xff;
  });
  return isBytes ? new TextDecoder().decode(Uint8Array.from(codes)) : location;
}

/** Location が指す、次の URL */
export function nextUrl(location: string, from: URL): URL {
  const decoded = decodeLocation(location);
  if (!URL.canParse(decoded, from.href)) {
    throw new Error("リダイレクト先の URL を読めない");
  }
  const next = new URL(decoded, from);
  if (next.username !== "" || next.password !== "") {
    // fetch に渡しても断られ、そのエラーには認証情報の入った URL が載る
    throw new Error(`認証情報の入った URL へのリダイレクトは追わない（${next.origin}）`);
  }
  return next;
}
