// Public entry for shell-command classification used by tools.ts and the engine.
// The implementation is split into small pure modules: vocab, parse, flags, verifiers, verdict.
export { isCheckCommand, isMutatingCommand } from "./shell-verdict.ts";
