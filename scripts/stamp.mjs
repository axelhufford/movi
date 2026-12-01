// Name each script in index.html by its contents (/app.js?v=1a2b3c4d5e), so a browser holding an
// older copy loads the new one at once. Cloudflare lets browsers keep scripts for hours; the page
// itself is always fresh. Part of `npm run build`; run it alone after editing a data file.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const page = new URL("index.html", root);

export function stamp(html) {
  return html.replace(/<script src="\/([\w-]+\.js)(?:\?v=\w+)?">/g, (_, file) => {
    const v = createHash("sha256").update(readFileSync(new URL(file, root))).digest("hex").slice(0, 10);
    return `<script src="/${file}?v=${v}">`;
  });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  writeFileSync(page, stamp(readFileSync(page, "utf8")));
}
