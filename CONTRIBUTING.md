# Contributing to FrameParley

Use synthetic inputs. Never attach client footage, real invitation links, cookies, database files, exported reviews or private logs to an issue, patch or screenshot. Describe security problems privately to the maintainer before publishing reproduction details.

## Development loop

Use Go 1.26+ and a current Node 24 or 26 installation. The verification suite targets macOS or Linux with Chromium. On Linux install Playwright’s OS prerequisites in your development environment. Python 3.10+ is optional for packaging and serving the static demo.

```sh
npm ci --ignore-scripts
npx --no-install playwright install chromium
go mod verify
go vet ./...
go test -race ./...
go build -trimpath -o frameparley .
npm run check
npm run demo
npm test
```

The Go build embeds the web application. Rebuild after any browser change. For a manual local session, run `./frameparley -data ./data` and use the printed origin. Use different profiles for different links in the same room. Automated browser tests start their own processes on ephemeral loopback ports and create disposable data directories. The Pages fixture serves the generated site at its project subpath.

Format Go with `gofmt -w main.go internal`. Format browser files with `npx --no-install prettier --write web scripts tests playwright.config.js`. Regenerate the real screenshot with `npm run demo && node tests/capture.mjs`. Review the desktop and mobile captures before committing changes.

## Code map

- `main.go` handles configuration, embedded assets, lifecycle and timeouts.
- `internal/review/model.go` defines the room model, mutation permissions and limits. `store.go` authorizes reads and writes against one snapshot. `http.go` handles sessions, origin policy and long polling. `media.go` streams opaque video data.
- `web/app.js` coordinates identity, selected version, navigation and room updates. `api.js` talks to the service. `demo.js` provides a local IndexedDB adapter. The static assembly script is the only build that enables it.
- `web/player.js` and `marks.js` implement the review clock, reference seeking and normalized drawing. `discussion.js`, `dialogs.js`, `ui.js` and `export.js` render feedback and handoff reports using text nodes.
- `scripts/demo.mjs` and `scripts/worker.js` produce the cacheable offline demo. Maintain the production and demo asset allowlists when adding a module.

Keep the two adapters consistent for shared operations. Enforce every permission in the server. A hidden control is only a convenience. Include regression tests for behavior changes, update both READMEs and call out any data-format or backup consequences. Avoid generated dependencies, network assets and automatic publication. See the [release checklist](docs/release.md).
