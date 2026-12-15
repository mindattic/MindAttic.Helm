// Resolve and load hooks for the unit tests (M.ORCH-T5212): a relative specifier with no extension is tried as .ts, .tsx,
// then a folder's index.ts / index.tsx, before Node's default resolution; a .tsx file (which Node's type stripping can't
// read, as it holds JSX) is compiled by esbuild, already installed with Vite, to plain ESM with the automatic JSX runtime;
// a .css import loads as nothing.
import { transform } from "esbuild";
const TRIES = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const hasExtension = (specifier) => /\.[cm]?[jt]sx?$|\.json$|\.css$/.test(specifier);

export async function resolve(specifier, context, nextResolve) {
  const relative = specifier.startsWith("./") || specifier.startsWith("../");
  if (relative && !hasExtension(specifier)) {
    for (const suffix of TRIES) {
      try {
        return await nextResolve(specifier + suffix, context);
      } catch {
        // try the next form
      }
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
  if (!url.endsWith(".tsx")) return nextLoad(url, context);
  const { source } = await nextLoad(url, { ...context, format: "module" });
  const { code } = await transform(String(source), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
  return { format: "module", source: code, shortCircuit: true };
}
