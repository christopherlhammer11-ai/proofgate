import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(repoRoot, "src", "cli.js");
const tempDirs = [];

after(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], { cwd: repoRoot });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function cliFixture(term = "present") {
  const dir = await mkdtemp(join(tmpdir(), "proofgate cli with spaces-"));
  tempDirs.push(dir);
  await mkdir(join(dir, "evidence"));
  await writeFile(join(dir, "evidence", "notes.txt"), "present text");
  const manifestPath = join(dir, "manifest.json");
  await writeFile(manifestPath, JSON.stringify({
    schemaVersion: 1,
    project: "CLI fixture",
    claims: [{
      id: "fixture",
      statement: "Fixture statement",
      mode: "verify",
      evidence: [{ path: "evidence/notes.txt", requireAll: [term] }]
    }]
  }));
  return { dir, manifestPath };
}

test("help exits successfully", async () => {
  const result = await runCli(["--help"]);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /evidence before assertion/);
});

test("executes through an npm-style symlink", async () => {
  const dir = await mkdtemp(join(tmpdir(), "proofgate-bin-"));
  tempDirs.push(dir);
  const linkedCli = join(dir, "proofgate");
  await symlink(cliPath, linkedCli);
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [linkedCli, "--help"], { cwd: repoRoot });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /proofgate audit/);
});

test("audit writes both reports and exits zero when the gate passes", async () => {
  const { dir, manifestPath } = await cliFixture();
  const output = join(dir, "output with spaces");
  const result = await runCli(["audit", manifestPath, "--out", output]);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /PASS CLI fixture/);
  assert.match(await readFile(join(output, "report.md"), "utf8"), /Gate: PASS/);
  assert.equal(JSON.parse(await readFile(join(output, "report.json"), "utf8")).sourceManifest, "manifest.json");
});

test("unverified evidence exits two unless explicitly allowed", async () => {
  const { dir, manifestPath } = await cliFixture("absent");
  const failed = await runCli(["audit", manifestPath, "--out", join(dir, "failed")]);
  const allowed = await runCli(["audit", manifestPath, "--out", join(dir, "allowed"), "--allow-unverified"]);
  assert.equal(failed.code, 2);
  assert.equal(allowed.code, 0);
  assert.match(failed.stdout, /FAIL CLI fixture/);
});

test("invalid input and options exit one", async () => {
  const { dir } = await cliFixture();
  const malformed = join(dir, "malformed.json");
  await writeFile(malformed, "{");
  const invalidJson = await runCli(["audit", malformed]);
  const invalidLimit = await runCli(["audit", malformed, "--max-bytes", "0"]);
  const unknownOption = await runCli(["audit", malformed, "--unknown"]);
  assert.equal(invalidJson.code, 1);
  assert.match(invalidJson.stderr, /Invalid manifest: invalid JSON/);
  assert.equal(invalidLimit.code, 1);
  assert.match(invalidLimit.stderr, /positive integer/);
  assert.equal(unknownOption.code, 1);
  assert.match(unknownOption.stderr, /unknown option/);
});
