# Third-party notices

The server distribution includes the following compiled components. Its browser application uses native JavaScript, CSS and original SVG paths, with system fonts and no external runtime assets.

| Component | Version used for release checks | License |
| --- | --- | --- |
| [Go runtime and standard library](https://go.dev/) | 1.27.5 | [BSD-style notice](notices/go.txt) and [patent grant](notices/go-patents.txt) |
| [bbolt](https://pkg.go.dev/go.etcd.io/bbolt) | 1.5.1 | [MIT](notices/bbolt.txt) |
| [golang.org/x/sys](https://pkg.go.dev/golang.org/x/sys) | 0.45.0 | [BSD-style notice](notices/x-sys.txt) |

The static demo and documentation screenshot use the synthetic Orbit walkthrough by cobalt-otter from Frameglint 0.1.0. See [source and checksum](demo/SOURCE.md) and the [MIT notice](demo/FRAMEGLINT-LICENSE.txt). The walkthrough is included separately as a practice clip. It is never sampled from user storage.

Development-only tools include Playwright and its test runner (Apache-2.0), Chromium for testing and Prettier (MIT). They are installed separately and are excluded from the application, static site and binary releases. Dependency versions and integrity records are in `go.mod`, `go.sum` and `package-lock.json`.
