// What `npm run auth:setup` writes to .env.
import { randomBytes } from "node:crypto";
import { hashPassword } from "./password.js";

const random = (bytes: number): string => randomBytes(bytes).toString("base64url");

/** The text of .env with every value the login needs. Only the password replaces an old value. */
export async function withLogin(env: string, password: string): Promise<string> {
  let text = env;
  const set = (name: string, value: string, replace: boolean): void => {
    const line = new RegExp(`^${name}=(.*)$`, "m");
    const old = line.exec(text);
    if (old?.[1] !== undefined && old[1].trim() !== "" && !replace) return;
    if (old) text = text.replace(line, () => `${name}=${value}`);
    else text += `${text === "" || text.endsWith("\n") ? "" : "\n"}${name}=${value}\n`;
  };
  set("SAGWAN_OAUTH_CLIENT_ID", random(16), false);
  set("SAGWAN_OAUTH_CLIENT_SECRET", random(32), false);
  set("SAGWAN_SIGNING_KEY", random(32), false);
  set("SAGWAN_LOGIN_PASSWORD_HASH", await hashPassword(password), true);
  return text;
}
