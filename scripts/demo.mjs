// Assemble a relocatable GitHub Pages site. No credentials or server data.
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises"
import { createHash } from "node:crypto"
const dest = "dist/frameparley/"
await mkdir(dest, { recursive: true })
const files = [
  "index.html",
  "logo.svg",
  "style.css",
  "app.js",
  "api.js",
  "demo.js",
  "player.js",
  "marks.js",
  "ui.js",
  "discussion.js",
  "dialogs.js",
  "export.js",
]
for (const name of files) {
  if (name === "index.html") {
    const html = await readFile("web/index.html", "utf8")
    await writeFile(dest + name, html.replace('<html lang="en">', '<html lang="en" data-demo="true">'))
  } else await copyFile("web/" + name, dest + name)
}
for (const name of ["orbit.webm", "SOURCE.md", "FRAMEGLINT-LICENSE.txt"]) {
  await copyFile("demo/" + name, dest + name)
  files.push(name)
}
const hash = createHash("sha256")
for (const n of files.sort()) hash.update(await readFile(dest + n))
const worker = await readFile("scripts/worker.js", "utf8")
hash.update(worker)
const prefix = "frameparley-offline-"
const cache = prefix + hash.digest("hex").slice(0, 16)
await writeFile(
  dest + "worker.js",
  "const CACHE=" + JSON.stringify(cache) + ", ASSETS=" + JSON.stringify(files) + ";\n" + worker,
)
console.log("Built " + dest)
