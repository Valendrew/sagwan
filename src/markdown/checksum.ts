// The content checksum every read returns (R-WRT-02, Q80): SHA-256 of the whole file.
import { createHash } from "node:crypto";

export function checksum(text: string): string {
  return "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
}
