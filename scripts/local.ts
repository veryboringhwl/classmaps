import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmdirSync, rmSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";

const action = process.argv[2];

if (action !== "link" && action !== "unlink") {
  console.error("usage: bun run scripts/local.ts <link|unlink>");
  process.exit(1);
}

const repo = resolve(import.meta.dirname, "..");
const spicetifyDir = resolveSpicetifyDir();
const classmapsDir = join(spicetifyDir, "classmaps");
const link = join(classmapsDir, "local");

if (action === "link") {
  mkdirSync(classmapsDir, { recursive: true });
  removeLink(link);
  symlinkSync(repo, link, process.platform === "win32" ? "junction" : "dir");
  console.log(`linked ${repo} -> ${link}`);
} else {
  removeLink(link);
  console.log(`removed ${link}`);
}

await refreshClassmap();

function resolveSpicetifyDir(): string {
  const command = process.platform === "win32" ? "spicetify.exe" : "spicetify";
  const result = spawnSync(command, ["config", "spicetify-dir"], { encoding: "utf8" });

  if (result.error || result.status !== 0) {
    const reason =
      result.error?.message ??
      `exit code ${String(result.status)}${result.signal ? ` (${result.signal})` : ""}`;
    throw new Error(
      `failed to resolve the Spicetify directory with ` +
        `\`${command} config spicetify-dir\`: ${reason}`
    );
  }

  const dir = result.stdout.trim();
  if (!dir) {
    throw new Error(`\`${command} config spicetify-dir\` returned an empty path`);
  }

  return dir;
}

function removeLink(path: string): void {
  if (!existsSync(path)) {
    return;
  }

  try {
    rmSync(path, { force: true });
  } catch {
    rmdirSync(path);
  }
}

async function refreshClassmap(): Promise<void> {
  try {
    const response = await fetch("http://localhost:7967/client/classmap", {
      headers: { "x-spicetify-client": "renderer" }
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const capability = (await response.json()) as {
      version: string;
      exact: boolean;
      degraded: boolean;
    };
    console.log(
      `classmap: ${capability.version} exact=${capability.exact} degraded=${capability.degraded}`
    );
  } catch (error) {
    console.warn(
      `could not refresh the daemon classmap (${String(error)}); reload Spotify after the daemon starts.`
    );
  }
}
