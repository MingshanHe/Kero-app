// Minimal typings for the vendored KaTeX build (https://katex.org, MIT license).
export interface KatexOptions {
  displayMode?: boolean;
  throwOnError?: boolean;
  errorColor?: string;
  macros?: Record<string, string>;
  trust?: boolean;
  strict?: boolean | "ignore" | "warn" | "error";
  output?: "html" | "mathml" | "htmlAndMathml";
}
export declare function render(tex: string, element: HTMLElement, options?: KatexOptions): void;
export declare function renderToString(tex: string, options?: KatexOptions): string;
declare const katex: { render: typeof render; renderToString: typeof renderToString; version: string };
export default katex;
