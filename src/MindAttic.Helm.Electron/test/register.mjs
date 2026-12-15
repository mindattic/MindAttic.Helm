// Lets `node --test` load the app's TypeScript sources, which import siblings without an extension (bundler style)
// while Node's ESM resolver needs one (M.ORCH-T5212). Registered with `node --import ./test/register.mjs`.
import { register } from "node:module";

register("./resolve-hook.mjs", import.meta.url);
