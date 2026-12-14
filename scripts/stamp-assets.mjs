// Gives every /app/ asset link a new ?v= tag so browsers fetch fresh copies after a deploy.
// The custom domain's zone sets a 4-hour browser cache, so without this a new page can run with
// yesterday's scripts. Run `npm run stamp` before committing a release.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";

const version = process.argv[2] || execSync("git rev-parse --short HEAD").toString().trim() + Date.now().toString(36).slice(-4);
const root = new URL("../src/", import.meta.url).pathname;
const files = [
  ...readdirSync(root).filter((f) => f.endsWith(".html")).map((f) => join(root, f)),
  join(root, "app/doc.js"),
  join(root, "app/doc-print.js"),
  join(root, "app/tex-page.js"),
  join(root, "app/sheet-page.js"),
  join(root, "app/project-notes.js"),
];
let changed = 0;
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const next = text.replace(/(\/app\/[\w./-]+\.(?:js|css))\?v=[\w-]+/g, `$1?v=${version}`);
  if (next !== text) {
    writeFileSync(file, next);
    changed++;
  }
}
console.log(`Stamped ${changed} files with ?v=${version}`);
