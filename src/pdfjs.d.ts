// pdf.js ships types for its main entry only; the legacy build (which adds
// polyfills for older macOS WebKit) has the same API.
declare module "pdfjs-dist/legacy/build/pdf.mjs" {
  export * from "pdfjs-dist";
}
