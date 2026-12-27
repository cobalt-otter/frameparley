**Review a video cut together, from a first annotation to a decision on the revision.**

[Try the Orbit demo](https://cobalt-otter.github.io/frameparley/) · [简体中文](https://github.com/cobalt-otter/frameparley/blob/v0.1.0/README.zh-CN.md) · [Operations guide](https://github.com/cobalt-otter/frameparley/blob/v0.1.0/docs/operations.md)

Make a timecoded drawing, reply to a thread, compare cuts and export feedback in Markdown or CSV. The browser demo uses a synthetic video and local browser storage. Real review rooms require the included self-hosted server.

Verify your platform ZIP against `SHA256SUMS.txt`, extract it and run `./frameparley -data ./data` or `.\frameparley.exe -data .\data`. Open the local address it prints. Use the generated creation key to create a room and save its owner link privately.

Unsigned macOS (darwin), Windows and Linux binaries are available for arm64 and amd64. The repository includes source build instructions. Use a browser with Web Locks, loopback or HTTPS, and a supported MP4 or WebM codec. Keep invite links, videos, keys and data directories private. Review the deployment guide before allowing other devices to connect.
