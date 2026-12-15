// Resolve hook for the unit tests (M.ORCH-T5212): a relative specifier with no extension is tried as .ts, .tsx, then a
// folder's index.ts / index.tsx, before Node's default resolution. Nothing else changes.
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
