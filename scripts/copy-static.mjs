import { cpSync, mkdirSync } from "node:fs"
mkdirSync("dist/renderer", { recursive: true })
for (const file of ["index.html", "overlay.html", "styles.css"]) {
  cpSync(`src/renderer/${file}`, `dist/renderer/${file}`)
}
