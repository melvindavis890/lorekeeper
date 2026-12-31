# Contributing

Lorekeeper is Electron and TypeScript, compiled as CommonJS. `npm run typecheck`, `npm test`, and `npm run build` must pass before a branch is merged. Pull requests run all three on Windows and Linux. `npm run build` bundles the renderer without checking its types, so only the typecheck sees those errors. Do not commit game logs or inventory exports.

## Where a change goes

A new section is one object in `SECTIONS` in `src/renderer/sections.ts`. Give it an `id`, a `label`, and an `icon` (SVG path data). The shell lists every object, pinned entries last. Set `view` to a function that returns the section body. Until that exists, set `placeholder` to the sentence the shell should show. A view that belongs with others is a sub-tab instead: add an `id` and a `label` to that section's `subs`, and draw it under the same id in `sectionBody` in `src/renderer/app.ts`. View ids are unique across sections. If an id is renamed, keep the old one in `OLD_IDS`, so jumps to it still work. Ctrl+1 through Ctrl+9 select the first nine sections that are not pinned. Arrow up and down move through the whole list, including Settings.

The character switcher is not a section. Register it with `setCharacterSwitcher` in that same file. The shell renders it into `#character-switcher` on every paint, so do not write into that element after the fact.

Put the section's styles at the end of `src/renderer/styles.css`, under a comment that names the section. The sidebar width is fixed, and the content column fills the rest. The window minimum stays 1180 by 720.

Anything the tab needs to read is a field on `Snapshot` in `src/shared/view.ts`. Anything it writes is a new member of the `Command` union in that same file, handled in `Host.command` in `src/main/host.ts`. Add the field or the command at the end of the existing list.

A new log line is parsed in `src/shared/parse.ts` and folded in `src/shared/fold.ts`. Cover it from `tests/`. A parser that is not a log line lives in `src/shared/<name>.ts` with `tests/<name>.test.ts`.

An overlay draws in `src/renderer/overlay.ts`. The window is created with `createOverlay` in `src/main/main.ts`.

Wiki-shaped data lives in `data/<name>.json`. If a newer copy should download from `main`, add the filename to `data/schema.json` and leave `schema` at 1 unless the shape itself changes.

## Files that collide

Add a case or a field at the end of these, and leave the surrounding code alone.

- `src/main/host.ts` owns the log tail, the older-history scan, the inventory watch, and the update check. Do not rewrite `readFile`, `runHistory`, or `checkForUpdates`.
- `src/shared/inventory.ts` is `parseInventory`, which Quests > Epics counts. The Gear > Inventory layout is `src/shared/inventoryLayout.ts`.
- `src/shared/parse.ts` owns the `/who` row.
- `src/main/updater.ts`, `electron-builder.yml`, and `.github/workflows/release.yml` are the installer and the release. Leave them for the integrator.

## Branches

Open a pull request into `main`. Three lanes can move at the same time:

- Fight timeline, a richer breakdown, charm pets, the event log, and overlay modes.
- Sound alerts and the share-setup string. A charm break is a `charmBreak` event on the log line. `createAlertFromLine(line)` in `src/shared/alerts.ts` and the `lorekeeper:alert-from-line` channel pre-fill a custom rule from an event-log line.
- Raid targets, Plane of Sky tests, AA and level charts, loot item knowledge, and the character switcher.

`/who`, the updater, full-log history, Gear > Inventory, the installer, and the release workflow stay with the integrator, who reviews and merges those pull requests.
