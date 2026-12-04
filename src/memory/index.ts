// Memory shapes (ticket 2.3): receipt ids and the block IDs that tie each written line
// to its receipt. Release 1 has no kinds (Q114); they return in release 2.
export * from "./ids.js";
export { save, type SaveDeps, type SaveRequest } from "./save.js";
