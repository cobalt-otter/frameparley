# Running FrameParley 0.1

Use one process, a dedicated origin and a local filesystem owned by a restricted service user. A small trusted creative team is the intended audience. The process never invokes encoders, executes an upload, reads media paths supplied by clients or imports a remote URL. It stores opaque bytes and trusts metadata provided by the importing browser. Only give owner access to people you trust to provide safe media. Keep viewers’ browsers current.

## Local startup

```sh
./frameparley -data ./data -listen 127.0.0.1:8787 -max-mib 1024
```

The default address is loopback. Use the exact printed origin, including its port. The service rejects other Host values. Run `./frameparley -help` for flags and `./frameparley -version` for the build identity. A process handling real projects should have a dedicated absolute data path outside any source tree, web root or synchronized folder. Restrict the whole directory and backup destination to the operator. On Windows use filesystem ACLs.

| Location under `-data` | Contents |
| --- | --- |
| `create.key` | Generated creation credential. Enter it only in the local or trusted HTTPS creation form. It grants creation of new rooms. |
| `reviews.db` | bbolt metadata, comments, member names, decisions and hashes of room credentials. |
| `media/*.bin` | Original media contents under server-generated IDs. |
| `media/.upload-*` | Temporary files during bounded streaming uploads. |

Do not open a database from two processes, copy it live, place it on a network share or expose any part of the directory as static files. Data is not encrypted at rest. Use encrypted volumes and controlled backups where appropriate.

## Invitations and sessions

- Create one link for each person in each room. The name is a label for a bearer credential. Sharing a link shares authorship and privileges. All members see other members’ names, decisions, all cuts and the complete discussion. Even a viewer can save video bytes. Use separate rooms to isolate projects.
- Save the owner link privately at creation. It is shown once and cannot be recovered from the database. No email, recovery flow or public room index is provided. An owner with a valid session can still export notes and create guest invitations. If the owner link is lost or exposed, move the project to a new room and retire access to the original instance as needed. There is no per-room erase or owner-key rotation in this release.
- Invitations contain 32 random bytes in a URL fragment. The browser clears the fragment, presents the credential in a same-origin POST and receives a room-scoped HttpOnly, SameSite=Strict cookie. HTTPS adds Secure. The cookie lasts 30 days. Links themselves remain valid until revoked. Signing out clears that browser’s cookie only when it still matches the requesting tab’s identity. A saved link still works. A rejected invitation clears the room from that tab’s address so retrying the page cannot implicitly open a different saved session. Other tabs retain their existing access. Only credential digests are stored in the room record.
- The web app serializes sign-in and sign-out for each room using Web Locks. The lock spans the HTTP response, including the browser’s cookie update. A tab waits up to 15 seconds for a busy lock before asking you to retry. If Web Locks are missing or denied, check browser support, storage permissions and the exact HTTPS or local loopback origin. Session changes stop before the request is sent. This coordination applies to tabs of this app within one browser profile and origin. Keep all tabs on the same release and use a single canonical origin.
- Let an invitation finish before dismissing the form. If the dialog was closed while the server created the link, the app leaves any newer editor open and discards the link. Reopen **Invite**, revoke the unused entry and create a fresh invitation under a distinct name.
- The owner can revoke a guest under **Invite**. Revocation blocks subsequent reads and writes. In-flight streams, already delivered bytes, browser history, clipboard contents, exports and screenshots are outside its reach. A new link requires a fresh display name. Past posts and decisions retain their author.
- Cookies are shared across tabs and may span ports on one host. Use a dedicated trusted host and separate browser profiles to test different identities. Avoid extensions, proxies or logs that collect clipboard contents, full links, request bodies, cookies or responses. Access logs can reveal room IDs and upload names.
- To replace only the room creation key, stop the process, secure a backup, move `create.key` out of the directory and restart. A new key will be generated. Existing room access is unchanged.

## Private network deployment

Use a VPN or another private access boundary and an HTTPS reverse proxy with a dedicated origin. Keep the upstream private. The application itself speaks plain HTTP. Never forward a public port directly to the app. An explicit HTTPS origin is required to bind beyond loopback. On one machine, keep the upstream on loopback even with a proxy.

Example application command with an illustrative hostname

```sh
./frameparley -data /srv/frameparley/data -listen 127.0.0.1:8787 -origin https://review.example.org
```

Example nginx location inside a TLS virtual host for that exact hostname

```nginx
location / {
    client_max_body_size 1024m;
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Connection "";
    proxy_request_buffering off;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 90s;
    proxy_send_timeout 1800s;
    access_log off;
}
```

Supply your own TLS certificates and private access controls. Use the site root with no origin path or trailing slash. Preserve the browser’s original Host, Origin, cookie, request-method and Range headers. Forward the X-FrameParley and X-Actor request headers and the X-FrameParley-Session response header. Do not trust forwarded headers for identity. Keep API responses and media out of shared caches and disable body capture. Set upload limits, timeouts, connection limits, rate limits and disk monitoring at the host or proxy. This project does not provide abuse mitigation for an untrusted internet audience.

Before inviting anyone, test an upload, a seek, an update between two profiles, sign-out and revocation through the HTTPS endpoint. The initial invitation is tied to the printed origin. When migrating a private installation to a new origin, the operator must update the hostname on saved links without changing the query or fragment and protect the previous host.

## Limits and failure recovery

- The configurable per-video limit is 1–16,384 MiB. The default is 1,024 MiB. At most two uploads stream concurrently. Uploads have a 30-minute request read timeout, no resume, and no total disk quota. Keep capacity for temporary files, media, database growth and backups.
- Browser-playable WebM and MP4 are supported up to 12 hours of declared duration. Container support alone does not ensure codec support. Single byte ranges and HEAD are supported. Multipart ranges return 416. Filmstrip thumbnails are sampled locally only for clips up to 64 MiB and three minutes.
- Each room permits up to 50 cuts, 128 identities including revoked entries, 1,000 threads per cut, 200 posts per thread and 8 MiB of serialized room metadata. The first applicable limit wins. Each post permits 3,000 characters and the opening note supports 12 drawings. Start a fresh room before reaching these limits.
- Writes serialize in bbolt. Edits require the previous post revision. A long poll waits up to 20 seconds, then reconnects. After a connection failure it retries with a backoff up to ten seconds. Reload after a network failure to check if a write completed before resubmitting it. Unsent drafts are memory-only. Session storage holds per-tab version IDs, thread selection and position. Revoked sessions cannot reload room data.
- A failed staged upload is removed when possible. A hard crash may leave a staging file or unreferenced binary. After a clean stop and verified backup, inspect stale `.upload-*` entries. Preserve other binaries with the database. If media is missing, restore a matched snapshot. Never guess file identities from upload names.
- The hosted Review panel refreshes decision rows as room updates arrive. During reconnects its last received decisions may be out of date. Each export checks the selected cut and current identity in a fresh room snapshot. If the check fails or takes longer than ten seconds, the browser skips the download. Retry after reconnecting. A successful report represents the snapshot at export time.
- CSV uses quoted UTF-8 fields, millisecond offsets and a leading apostrophe for formula-like values. Import as text and treat exported comments as untrusted. Markdown and CSV are handoff reports. Neither can reconstruct the database.

## Back up, restore and clear

1. Stop with Ctrl+C or SIGTERM, wait for exit and confirm no process still uses the directory.
2. Copy the entire directory, including `create.key`, `reviews.db` and `media/`, as one snapshot. Preserve ownership and restrictive permissions. Keep saved owner links separately in a secure store.
3. Restore the snapshot to a **new, empty** private directory and use the same binary version and host architecture. Open it with `-data` pointing there. For a local restore drill, use an isolated port and a separate browser profile. Check multiple cuts, seeking and replies. Verify invitation state before reconnecting a team. Restoring an older database can reactivate previously revoked invitations.
4. To clear an installation, stop it, confirm the exact configured path and archive anything still needed. Remove only that instance’s entire data directory. Restarting creates empty storage with a new creation key. Handle old backups, exports, browser data and links under your retention policy. Deleting a file does not guarantee secure erasure.

The static demo has separate browser storage. **Local demo → Reset demo** resets its IndexedDB room and imported blobs. To remove the offline shell too, clear that site’s data and unregister its service worker in your browser. Origin-wide removal may affect other projects on the same host. Never use confidential footage on a shared Pages origin.
