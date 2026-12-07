// The login page: plain HTML, no scripts.

/** What the user lets Claude do. `write` includes reading. */
export type Access = "read" | "write";

const STYLE = `
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { max-width: 24rem; margin: 12vh auto; padding: 0 1.25rem; line-height: 1.5; }
  h1 { font-size: 1.4rem; }
  label { display: block; font-weight: 600; margin-top: 1.5rem; }
  fieldset { border: 0; margin: 1.5rem 0 0; padding: 0; }
  legend { font-weight: 600; padding: 0; }
  fieldset label { font-weight: 400; margin-top: .5rem; }
  input[type=password], button { font: inherit; width: 100%; box-sizing: border-box; padding: .7rem; margin-top: .5rem; border-radius: .5rem; }
  input[type=password] { border: 1px solid GrayText; }
  button { border: 1px solid GrayText; background: transparent; color: inherit; cursor: pointer; }
  button.main { background: #1f5fbf; border-color: #1f5fbf; color: #fff; }
  [role=alert] { border-left: 4px solid #c0392b; padding-left: .75rem; }
`;

/** `form-action` covers the redirect after the form too: back to Claude. */
export const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai; frame-ancestors 'none'; base-uri 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  // Not `no-referrer`: browsers would then send the form with `Origin: null`, which is refused.
  "Referrer-Policy": "same-origin",
} as const;

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${title}</h1>
${body}
</main>
</body>
</html>
`;
}

/** `problem` and `message` are Sagwan's own words, never anything from the request. */
export function loginPage(problem?: string, access: Access = "read"): string {
  const option = (value: Access, text: string): string =>
    `<label><input type="radio" name="access" value="${value}"${value === access ? " checked" : ""}> ${text}</label>`;
  return page(
    "Connect Claude to Sagwan",
    `<p>Claude will be able to use the files listed in your Sagwan configuration. Any earlier connection stops working.</p>
${problem === undefined ? "" : `<p role="alert">${problem}</p>`}
<form method="post">
<fieldset>
<legend>What Claude may do</legend>
${option("read", "Read only")}
${option("write", "Read, save and undo")}
</fieldset>
<label for="password">Your Sagwan password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
<button class="main" name="action" value="connect">Connect</button>
<button name="action" value="cancel" formnovalidate>Cancel</button>
</form>
<p>Only continue if you just asked Claude to connect.</p>`,
  );
}

export function messagePage(message: string): string {
  return page("Sagwan", `<p>${message}</p>`);
}
