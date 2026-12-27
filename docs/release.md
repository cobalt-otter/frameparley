# Release checklist

A release requires a fresh audit of the exact candidate. Verification on pushes to main and pull requests has read-only repository permissions. It never tags, publishes a site, uploads an archive or changes repository settings.

## Candidate and audit

1. Start from a reviewed clean checkout. Match the version in `main.go`, `package.json`, the root entries of `package-lock.json` and both READMEs. Check the license year and all distribution notices.
2. Review every tracked file, including hidden workflow files. Exclude local data, private media, credentials, machine paths, dependency trees, reports and generated output. Verify the [Orbit source and SHA-256](../demo/SOURCE.md). Confirm that new runtime dependencies are necessary, pinned and licensed.
3. Inspect authorization on every API route, transaction boundaries and concurrent writes. Check role separation across rooms, invitation revocation, stale edits, link handling and browser storage. Review upload and range limits, error redaction, CSP and untrusted text in the UI and exports.
4. Review accessibility and visual changes at phone, tablet and desktop sizes, with keyboard-only input and with touch. Check annotation alignment at more than one aspect ratio. Inspect the actual README screenshot. Validate the English and Chinese guides together.

For official binaries, follow the [manual distribution procedure](https://github.com/cobalt-otter/frameparley/blob/main/.github/RELEASING.md) after review. Only the repository owner can start the separate publication workflow.

## Verification

Use the pinned Go 1.27.5 toolchain and the locked development dependencies. Run the full [contributor checks](../CONTRIBUTING.md) in a clean checkout and review CI results for the candidate commit. Also run the following.

```sh
go mod tidy -diff
npm audit
git diff --check
git status --short
python3 scripts/package.py
```

The script builds six CGO-free archives for Linux, macOS and Windows on amd64 and arm64. They contain the executable, docs, practice clip, license and notices. The output is `dist/packages/` with a `SHA256SUMS` manifest. A single-target check such as `python3 scripts/package.py --target linux-amd64` omits the manifest. These builds are unsigned. Cross-compilation alone does not demonstrate native compatibility.

- Verify checksums and archive paths. Extract each release candidate on its target, run `-version`, create a temporary room, upload synthetic media and check an isolated reviewer and viewer. Drill a stopped backup and restore. Record target coverage and limitations.
- Simulate a dropped connection and a server restart. Check revocation and compare behavior with uneven durations, browser-specific codecs, range seeking and video errors. Verify the export contents and escaping.
- Build the static demo in a clean output directory. Serve only `dist/frameparley/` at the Pages project root. Check the source link, local-storage explanation, offline reload, demo reset and absence of backend calls. Do not deploy the parent `dist/` directory.
- Collect the audit findings, fixes, test evidence, release notes and remaining limitations. Re-check after every fix. Obtain maintainer approval for the final commit, archives, checksums, tag and any separate Pages update before publication.

## Rollback

Keep the previous binary and a matched offline backup. If a release fails, isolate access, stop the service and restore the previous version with its matching data. Account for changes made since the snapshot, including revoked invitations, before restoring access. A static demo rollback is independent of the private service.
