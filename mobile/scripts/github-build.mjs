#!/usr/bin/env node
// Usage: github-build.mjs ios|android
// Triggers the "Build iOS (unsigned IPA)" or "Build Android (APK)" GitHub
// Actions workflow, waits for it to finish, and downloads the resulting
// unsigned .ipa or .apk into mobile/builds/. The APK is debug-signed and
// installs directly on any Android device.
// Requires the `gh` CLI to be installed and authenticated.

import { spawnSync } from "node:child_process";
import { mkdirSync, existsSync, readdirSync, unlinkSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const mobileDir = resolve(__dirname, "..");
const repoRoot = resolve(mobileDir, "..");
const outDir = resolve(mobileDir, "builds");
const BUILDS = {
  ios: { workflow: "build-ios-unsigned.yml", artifact: "lift-unsigned-ipa", ext: ".ipa" },
  android: { workflow: "build-android-apk.yml", artifact: "lift-apk", ext: ".apk" },
};
const build = BUILDS[process.argv[2]];
if (!build) { console.error("usage: github-build.mjs ios|android"); process.exit(1); }
const { workflow: WORKFLOW, artifact: ARTIFACT, ext: EXT } = build;

function gh(args, opts = {}) {
  const r = spawnSync("gh", args, { cwd: repoRoot, encoding: "utf8", shell: process.platform === "win32", ...opts });
  if (r.status !== 0) {
    process.stderr.write(r.stderr || r.stdout || "");
    throw new Error(`gh ${args.join(" ")} exited ${r.status}`);
  }
  return r.stdout;
}

function ensureGh() {
  try { gh(["--version"]); } catch {
    console.error("gh CLI not found. Install: https://cli.github.com/");
    process.exit(1);
  }
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  ensureGh();

  const before = JSON.parse(gh(["run", "list", "--workflow", WORKFLOW, "--limit", "1", "--json", "databaseId"]));
  const beforeId = before[0]?.databaseId ?? 0;

  console.log("triggering workflow...");
  gh(["workflow", "run", WORKFLOW]);

  let runId = 0;
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    const list = JSON.parse(gh(["run", "list", "--workflow", WORKFLOW, "--limit", "1", "--json", "databaseId,status"]));
    if (list[0] && list[0].databaseId !== beforeId) { runId = list[0].databaseId; break; }
  }
  if (!runId) { console.error("couldn't find the newly triggered run"); process.exit(1); }
  console.log(`run id: ${runId}`);

  console.log("waiting for completion (this can take 10-20 min)...");
  const watch = spawnSync("gh", ["run", "watch", String(runId), "--exit-status"], { cwd: repoRoot, stdio: "inherit", shell: process.platform === "win32" });
  // Stop here, so a failed build never clears the last good .ipa or .apk.
  if (watch.status !== 0) { console.error(`build failed or could not be watched: gh run view ${runId} --log-failed`); process.exit(1); }

  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(outDir)) {
    if (f.endsWith(EXT)) unlinkSync(resolve(outDir, f));
  }
  console.log("downloading artifact...");
  gh(["run", "download", String(runId), "--name", ARTIFACT, "--dir", outDir], { stdio: "inherit" });

  const files = readdirSync(outDir).filter((f) => f.endsWith(EXT)).map((f) => resolve(outDir, f));
  console.log("done. files:");
  files.forEach((p) => console.log("  " + p));
}

main().catch((err) => { console.error(err.message || err); process.exit(1); });
