# classmaps

Spotify class name maps consumed by the Spicetify app. Each supported Spotify
version lives in `<version>/classmap.json`. For remote consumers,
`index.json` lists every map with its SHA-256 digest and points `latest` at
the newest version.

## Adding a classmap

1. Drop the map at `<major>.<minor>.<patch>/classmap.json`.
2. Run `bun run sync`.

The script validates every map, computes the digests, sorts the versions, and
rewrites `index.json`. If `index.json` already matches, it changes nothing.

```sh
bun run sync          # rebuild index.json
bun run sync --check  # verify index.json without writing (exits non-zero when stale)
bun run check         # typecheck the scripts
```

## Local development

Link this checkout into the Spicetify directory:

```sh
bun run link
```

This creates `<Spicetify>/classmaps/local` as a junction/symlink to this
repository. The daemon scans that directory directly, so local mode does not
read `index.json`, verify a remote digest, or need an HTTP server.

Edit `<version>/classmap.json` and reload Spotify. The daemon reads the new
file on the next classmap refresh.

Verify the live capability:

```powershell
Invoke-RestMethod http://127.0.0.1:7967/client/classmap `
  -Headers @{ "x-spicetify-client" = "renderer" }
```

or in DevTools:

```js
__Internal.__health().entries.find((entry) => entry.id === "classmap")
```

The detail should be the exact version and digest. A mismatch between the
client version and the available directories is reported as degraded.

Use `bun run unlink` to remove the link and return the daemon to the remote
registry.

Run `bun run sync` only before committing or publishing. That is what
generates the remote `index.json`.
