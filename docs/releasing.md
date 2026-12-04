# Releasing a new version

1. Change `version` in `package.json` to the new number, for example `0.2.0`, and merge that to main.
2. Tag that commit `v0.2.0` (the same number, with a `v` in front).
3. Push the tag. The release workflow builds the installer and puts it on GitHub Releases, and installed apps pick it up on their own.
