// `npm run auth:setup`: asks for the login password and writes what Claude's login needs to
// .env. Run it again to change the password. It prints no secret.
import { readFile, rename, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { MIN_PASSWORD_LENGTH } from "./auth/password.js";
import { withLogin } from "./auth/setup.js";

const FILE = ".env";

async function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  const silent = new Writable({
    write: (_chunk, _encoding, done) => {
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: true });
  rl.on("SIGINT", () => {
    process.stdout.write("\nNothing changed.\n");
    process.exit(1);
  });
  const answer = await rl.question("");
  rl.close();
  process.stdout.write("\n");
  return answer;
}

if (!process.stdin.isTTY) {
  console.error("Run this in a terminal: it asks for a password.");
  process.exit(1);
}
const password = await askHidden(
  `Choose a Sagwan password (at least ${String(MIN_PASSWORD_LENGTH)} characters): `,
);
if (password.length < MIN_PASSWORD_LENGTH) {
  console.error("Too short. Nothing changed.");
  process.exit(1);
}
if ((await askHidden("Type it again: ")) !== password) {
  console.error("The two don't match. Nothing changed.");
  process.exit(1);
}
const before = await readFile(FILE, "utf8");
const next = `${FILE}.new`;
await writeFile(next, await withLogin(before, password), { mode: 0o600 });
await rename(next, FILE);
console.log("Saved to .env. Restart Sagwan to use it: docker compose up -d");
