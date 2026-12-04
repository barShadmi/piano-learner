# Releasing a new version

1. Change `version` in `package.json` to the new number, for example `0.2.0`, and merge that to main.
2. Tag that commit `v0.2.0` (the same number, with a `v` in front). The tagged commit must be on main: the release workflow stops if it is not.
3. Push the tag. The release workflow checks the code, builds the installer and puts it on GitHub Releases as a draft. Nobody's app sees a draft.
4. Open the draft release on GitHub, install it, then press Publish. Once it is published, installed apps pick it up on their own.
