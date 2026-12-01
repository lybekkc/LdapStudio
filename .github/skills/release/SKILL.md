---
name: release
description: Cut and publish a LdapStudio GitHub release (version bump, tag, CI build, publish draft). Use when asked to release, ship, tag or publish a new version.
---

# Release LdapStudio

A tag `vX.Y.Z` pushed to `main` triggers `.github/workflows/build.yml` (tauri-action). It builds macOS, Windows and Linux bundles and attaches them to a **draft** release named `LDAP Studio vX.Y.Z`. Publishing that draft is a manual step.

`release.sh` does steps 3–5 interactively, but it uses macOS-only `sed -i ''` and prompts, so an agent runs the steps by hand.

## Steps

1. **Pick the version.** Run `git --no-pager log --oneline $(git describe --tags --abbrev=0)..HEAD`, propose a semver bump (feat → minor, fix-only → patch), and confirm it with the user via `ask_user`. That confirmation also approves pushing.
   Done when: the user has chosen `X.Y.Z`.

2. **Date the CHANGELOG.** Insert `## [X.Y.Z] - YYYY-MM-DD` directly below `## [Unreleased]` in `CHANGELOG.md`, so the unreleased entries now belong to it. Keep an empty `## [Unreleased]` on top.
   Done when: the new section holds every user-facing change since the last tag.

3. **Bump versions.** Set `"version"` in `app/src-tauri/tauri.conf.json` and `app/package.json`. The Cargo crate versions stay at `0.1.0`; the bundle version comes from `tauri.conf.json`.

4. **Validate** from `app/`: `npx tsc --noEmit && npx vitest run`. From `app/src-tauri`: `cargo clippy -q --all-targets -- -D warnings`.
   Done when: all are green.

5. **Commit, tag and push.**
   ```bash
   git add CHANGELOG.md app/src-tauri/tauri.conf.json app/package.json
   git commit -m "chore: bump version to X.Y.Z" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin main && git push origin vX.Y.Z
   ```

6. **Watch CI.** Run `gh run list --workflow build.yml --limit 1`, then `gh run watch <id> --exit-status`. A full build takes about 15–25 minutes.
   Done when: the run succeeds. If a platform fails, read the log with `gh run view <id> --log-failed`, fix, and re-tag: `gh release delete vX.Y.Z --yes` (the half-built draft), delete the tag locally and remotely, then tag the fix commit.

7. **Verify assets.** The draft's tag shows as `untagged-…` until it is published, so find it with `gh release list`. Expected assets:
   - `.dmg` and `.app.tar.gz` (aarch64)
   - `-setup.exe` and `.msi`
   - `.deb`, `.rpm` and `.AppImage`
   - `latest.json` appears **only** when the `TAURI_SIGNING_PRIVATE_KEY` secret is set (README "In-app updates (signing)"). Without it, the in-app updater does not see the release. Tell the user.

8. **Publish** with the CHANGELOG section as notes:
   ```bash
   awk '/^## \[X.Y.Z\]/{f=1;next} /^## \[/{if(f)exit} f' CHANGELOG.md > /tmp/notes.md
   gh release edit vX.Y.Z --draft=false --latest --notes-file /tmp/notes.md
   rm /tmp/notes.md
   gh release view vX.Y.Z --json isDraft,url
   ```
   Done when: `isDraft` is `false`. Report the URL to the user.
