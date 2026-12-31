# Releasing Lorekeeper

Lorekeeper versions follow `package.json`. The copy shown in the app is `APP_VERSION` in `src/shared/version.ts`, and the two must match. `package.json` `"name"` stays `lorekeeper`, and the Windows product name stays Lorekeeper, so the install path and `%APPDATA%\Lorekeeper` user data folder do not move.

1. Put the release changes on `main`, with the new version in `package.json` and `src/shared/version.ts`.
2. Start the release one of two ways:
   - On GitHub, open **Actions**, choose **Release**, then **Run workflow** with the branch set to `main`. The workflow reads the version from `package.json` and creates the `vX.Y.Z` tag on that commit when it publishes. It stops before building if the run is not on `main` or if that tag already exists.
   - Or tag the commit `vX.Y.Z`, the same version as `package.json`, and push the tag.
3. GitHub Actions runs the tests, builds on Windows, and publishes `Lorekeeper.exe`, `Lorekeeper-Setup.exe`, and a SHA256 file for each.

Do not create the release by hand on the Releases page. The workflow creates it and fails if it already exists.

`Lorekeeper-Setup.exe` installs for the current user. It does not ask for an administrator password, and it adds a Start menu shortcut and a desktop shortcut. `Lorekeeper.exe` remains the portable build.

The app checks `https://api.github.com/repos/melvindavis890/lorekeeper/releases/latest` with no token. A portable copy downloads `Lorekeeper.exe`, checks it against `Lorekeeper.exe.sha256`, and replaces that exe after the current process exits. An installed copy downloads `Lorekeeper-Setup.exe`, checks `Lorekeeper-Setup.exe.sha256`, and runs the installer quietly. Settings and the log choice stay in the user data folder, not in the exe.

If the new build does not start, the helper puts the previous exe back. Offline checks, rate limits, and a repo with no release stay quiet.
