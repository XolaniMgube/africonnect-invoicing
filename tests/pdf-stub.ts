/**
 * Stands in for @react-pdf/renderer in Node tests (its ESM-only parts don't
 * load under the test runner). Primitives become plain element names, so a
 * template's element tree can be walked for its text. Import it first.
 */
import Module from "node:module";

const primitive = (name: string) => name.toUpperCase();
const stub = {
  Document: primitive("document"),
  Page: primitive("page"),
  View: primitive("view"),
  Text: primitive("text"),
  Image: primitive("image"),
  Svg: primitive("svg"),
  Path: primitive("path"),
  Circle: primitive("circle"),
  Polygon: primitive("polygon"),
  Rect: primitive("rect"),
  StyleSheet: { create: <T>(styles: T) => styles },
  Font: { register() {}, registerHyphenationCallback() {} },
  pdf: () => ({ toBlob: async () => new Blob() }),
};

const loader = Module as unknown as {
  _load: (request: string, ...rest: unknown[]) => unknown;
};
const load = loader._load;
loader._load = function (request: string, ...rest: unknown[]) {
  if (request === "@react-pdf/renderer") return stub;
  return load.call(this, request, ...rest);
};
