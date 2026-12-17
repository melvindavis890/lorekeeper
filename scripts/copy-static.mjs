import { cpSync, existsSync, mkdirSync } from "node:fs"
mkdirSync("dist/renderer", { recursive: true })
for (const file of ["index.html", "overlay.html", "styles.css"]) {
  cpSync(`src/renderer/${file}`, `dist/renderer/${file}`)
}
if (existsSync("assets/sounds")) cpSync("assets/sounds", "dist/renderer/sounds", { recursive: true })
if (existsSync("assets/tray.png")) cpSync("assets/tray.png", "dist/tray.png")
