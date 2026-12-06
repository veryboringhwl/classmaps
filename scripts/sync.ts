import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

interface Version {
  major: number;
  minor: number;
  patch: number;
}

interface Entry extends Version {
  version: string;
  sha256: string;
}

interface IndexEntry {
  version: string;
  sha256: string;
}

interface IndexFile {
  latest: string;
  versions: IndexEntry[];
}

const ROOT = join(import.meta.dirname, "..");
const INDEX_PATH = join(ROOT, "index.json");
const VERSION_DIR = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const VERSION_LIKE = /^\d+\.\d+/;

const args = new Set(process.argv.slice(2));

if (args.has("--help") || args.has("-h")) {
  console.log(`usage: bun run sync [--check]

Reads every <major>.<minor>.<patch>/classmap.json in this repository, validates
it, computes its SHA-256 digest, and rewrites index.json. With --check nothing
is written; the script exits non-zero when index.json is out of date.`);
  process.exit(0);
}

for (const arg of args) {
  if (arg !== "--check") fail(`unknown argument: ${arg}`);
}

const checkOnly = args.has("--check");

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function display(path: string): string {
  return relative(ROOT, path).split(sep).join("/");
}

function parseVersion(name: string): Version | null {
  const match = VERSION_DIR.exec(name);
  if (match === null) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every(Number.isSafeInteger)) {
    fail(`${name}: version component exceeds Number.MAX_SAFE_INTEGER`);
  }
  return { major, minor, patch };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isIndexEntry(value: unknown): value is IndexEntry {
  return (
    isRecord(value) &&
    typeof value["version"] === "string" &&
    typeof value["sha256"] === "string"
  );
}

function isIndexFile(value: unknown): value is IndexFile {
  return (
    isRecord(value) &&
    typeof value["latest"] === "string" &&
    Array.isArray(value["versions"]) &&
    value["versions"].every(isIndexEntry)
  );
}

function decode(body: Uint8Array, label: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    fail(`${label} is not valid UTF-8`);
  }
}

function parseJson(body: string, label: string): unknown {
  try {
    return JSON.parse(body);
  } catch (error) {
    fail(`${label} is not valid JSON: ${errorMessage(error)}`);
  }
}

const entries: Entry[] = [];

for (const dirent of readdirSync(ROOT, { withFileTypes: true })) {
  if (!dirent.isDirectory()) continue;

  const parsed = parseVersion(dirent.name);
  if (parsed === null) {
    if (VERSION_LIKE.test(dirent.name)) {
      fail(`"${dirent.name}" is not a plain <major>.<minor>.<patch> version directory`);
    }
    continue;
  }

  const mapPath = join(ROOT, dirent.name, "classmap.json");
  if (!existsSync(mapPath)) {
    if (readdirSync(join(ROOT, dirent.name)).length === 0) {
      console.warn(`warning: skipping empty version directory ${dirent.name}/`);
      continue;
    }
    fail(`${dirent.name}/ exists but has no classmap.json`);
  }
  if (!statSync(mapPath).isFile()) fail(`${display(mapPath)} is not a file`);

  const raw = readFileSync(mapPath);
  if (raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
    fail(`${display(mapPath)} starts with a UTF-8 byte order mark; save it without a BOM`);
  }

  const label = display(mapPath);
  const root = parseJson(decode(raw, label), label);
  if (!isRecord(root)) fail(`${label}: classmap root must be an object`);

  entries.push({
    ...parsed,
    version: dirent.name,
    sha256: createHash("sha256").update(raw).digest("hex")
  });
}

if (entries.length === 0) fail("no <version>/classmap.json directories found");

entries.sort((left, right) => {
  return left.major - right.major || left.minor - right.minor || left.patch - right.patch;
});

const latest = entries.at(-1)?.version;
if (latest === undefined) fail("no <version>/classmap.json directories found");

const index: IndexFile = {
  latest,
  versions: entries.map(({ version, sha256 }) => ({ version, sha256 }))
};
const serialized = JSON.stringify(index, null, 2) + "\n";
const current = existsSync(INDEX_PATH) ? readFileSync(INDEX_PATH, "utf8") : null;

const width = Math.max(...entries.map((entry) => entry.version.length));
for (const entry of entries) {
  console.log(`${entry.version.padEnd(width)}  ${entry.sha256}`);
}

if (checkOnly) {
  if (current !== serialized) {
    reportDrift(current, index);
    fail("index.json is out of date; run `bun run sync`");
  }
  console.log(`index.json is up to date (latest ${latest})`);
} else if (current === serialized) {
  console.log(`index.json is already up to date (latest ${latest})`);
} else {
  writeFileSync(INDEX_PATH, serialized, "utf8");
  console.log(`wrote index.json (latest ${latest})`);
}

function reportDrift(currentJson: string | null, next: IndexFile): void {
  if (currentJson === null) {
    console.error("  index.json does not exist");
    return;
  }

  let previous: unknown;
  try {
    previous = JSON.parse(currentJson);
  } catch {
    console.error("  index.json is not valid JSON");
    return;
  }

  if (!isIndexFile(previous)) {
    console.error("  index.json has an invalid shape");
    return;
  }

  const before = new Map<string, string>(
    previous.versions.map((entry): [string, string] => [entry.version, entry.sha256])
  );
  let listed = false;

  for (const entry of next.versions) {
    const sha = before.get(entry.version);
    if (sha === undefined) {
      console.error(`  + ${entry.version} ${entry.sha256}`);
      listed = true;
    } else if (sha !== entry.sha256) {
      console.error(`  ~ ${entry.version} ${sha} -> ${entry.sha256}`);
      listed = true;
    }
    before.delete(entry.version);
  }

  for (const [version, sha] of before) {
    console.error(`  - ${version} ${sha}`);
    listed = true;
  }

  if (previous.latest !== next.latest) {
    console.error(`  latest: ${previous.latest} -> ${next.latest}`);
    listed = true;
  }

  if (!listed) console.error("  index.json formatting differs");
}
