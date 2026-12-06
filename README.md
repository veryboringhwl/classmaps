# classmaps

Spotify class name maps consumed by the Spicetify app. Each supported Spotify
version lives in `<version>/classmap.json`; `index.json` lists every map with
its SHA-256 digest and points `latest` at the newest version.

## Adding a classmap

1. Drop the map at `<major>.<minor>.<patch>/classmap.json`.
2. Run `bun run sync`.

The script validates every map, computes the digests, sorts the versions, and
rewrites `index.json`. If `index.json` already matches, it changes nothing.

```sh
bun run sync          # rebuild index.json
bun run sync --check  # verify index.json without writing (exits non-zero when stale)
bun run check         # typecheck scripts/sync.ts
```
