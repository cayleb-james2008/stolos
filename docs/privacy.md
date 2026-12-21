# Local data and privacy

- State, session logs, receipts, prompt images and undo snapshots live under
  `~/.local/share/fleet-ide/` and nowhere else. A corrupt `state.json` is moved aside, never
  overwritten. An unreadable existing `state.json` stops startup and is left untouched; a failed
  save keeps the state dirty and retries with bounded backoff.
- The server binds to `127.0.0.1`, always requires a loopback `Host`, rejects an `Origin` header
  when present if it is not loopback, and requires `Content-Type: application/json` for
  mutations. No remote assets are served.
- File reads, writes, previews, search and snapshots are confined to the workspace, and symlink
  escapes are rejected. Non-regular files such as FIFOs are rejected before any read, and writes
  replace the target through a same-directory temp file and atomic rename so a failed write
  leaves the original bytes intact. Secret files (dotenv files, key stores, credential files)
  are never read, listed, previewed, searched or snapshotted.
- No credentials are stored here. `fx` keeps its own login.

The security policy and private reporting steps are in [SECURITY.md](../SECURITY.md).
