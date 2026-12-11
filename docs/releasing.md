# Releasing a new version

1. Change `version` in `package.json` to the new number, for example `0.2.0`, and merge that to main.
2. On GitHub open Actions, choose the **Release** workflow, press **Run workflow** on the `main` branch. (Pushing a tag `v0.2.0` that matches the version also starts it, but a tag is not needed.)
3. The workflow checks the code, builds the installer and puts it on GitHub Releases as a **draft** for `v0.2.0`. Nobody's app sees a draft. The tag does not exist yet.
4. Open the draft release on GitHub, install it, then press Publish. Publishing creates the `v0.2.0` tag on that commit, and installed apps pick the release up on their own.
