// Memory shapes (ticket 2.3): receipt ids and the block IDs that tie each written line
// to its receipt. Release 1 has no kinds (Q114); they return in release 2.
export * from "./ids.js";
export * from "./read.js";
export { save, type SaveRequest } from "./save.js";
export { gitSource, TargetLocks, type WriteDeps } from "./target.js";
export { undo, UndoError, type UndoErrorCode, type UndoRequest } from "./undo.js";
