// esbuild が CSS を別ファイルにまとめる。TypeScript には中身の無いモジュールとして見せる
declare module "*.css";
// SVG は data: の URL として埋め込む
declare module "*.svg" {
  const url: string;
  export default url;
}
