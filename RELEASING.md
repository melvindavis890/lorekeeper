# Releasing Lorekeeper

Lorekeeper versions follow `package.json`. The copy shown in the app is `APP_VERSION` in `src/shared/version.ts`, and the two must match.

1. Put the release changes on `main`, including `.github/workflows/release.yml`.
2. Tag that commit `vX.Y.Z`, the same version as `package.json`.
3. Push the tag. GitHub Actions runs the tests, builds `Lorekeeper.exe` on Windows, writes `Lorekeeper.exe.sha256`, and publishes both files on the GitHub Release.

The app checks `https://api.github.com/repos/melvindavis890/lorekeeper/releases/latest` with no token. It downloads `Lorekeeper.exe`, checks it against `Lorekeeper.exe.sha256`, and replaces the portable exe after the current process exits. Settings and the log choice stay in the user data folder, not in the exe.

If the new build does not start, the helper puts the previous exe back. Offline checks, rate limits, and a repo with no release stay quiet.
