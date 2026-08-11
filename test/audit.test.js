import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditManifest, ManifestError, validateManifest } from "../src/audit.js";
import { renderMarkdown } from "../src/report.js";

async function fixture(claims, evidence = "Alpha shipped. 17 tests passed.") {
  const dir = await mkdtemp(join(tmpdir(), "proofgate-"));
  await mkdir(join(dir, "evidence"));
  await writeFile(join(dir, "evidence", "notes.txt"), evidence);
  const manifestPath = join(dir, "manifest.json");
  await writeFile(manifestPath, JSON.stringify({ project: "Test project", claims }));
  return manifestPath;
}

test("confirms a verify claim only when explicit checks pass", async () => {
  const manifestPath = await fixture([{
    id: "alpha",
    statement: "Alpha shipped",
    mode: "verify",
    evidence: [{ path: "evidence/notes.txt", requireAll: ["alpha", "shipped"] }]
  }]);
  const result = await auditManifest(manifestPath);
  assert.equal(result.claims[0].status, "confirmed");
  assert.equal(result.passed, true);
  assert.match(result.claims[0].evidence[0].sha256, /^[a-f0-9]{64}$/);
});

test("keeps attribution and inference distinct from confirmation", async () => {
  const base = { path: "evidence/notes.txt", requireAll: ["17 tests"] };
  const manifestPath = await fixture([
    { id: "reported", statement: "Team reports 17 tests", mode: "attribution", evidence: [base] },
    { id: "likely", statement: "Release is likely stable", mode: "inference", evidence: [base] }
  ]);
  const result = await auditManifest(manifestPath);
  assert.deepEqual(result.claims.map((claim) => claim.status), ["claimed", "inferred"]);
});

test("fails the gate when evidence is missing or a check fails", async () => {
  const manifestPath = await fixture([
    { id: "missing", statement: "Missing file", mode: "verify", evidence: [{ path: "evidence/nope.txt", requireAll: ["x"] }] },
    { id: "mismatch", statement: "Unmatched text", mode: "verify", evidence: [{ path: "evidence/notes.txt", requireAny: ["beta", "gamma"] }] }
  ]);
  const result = await auditManifest(manifestPath);
  assert.equal(result.counts.unverified, 2);
  assert.equal(result.passed, false);
  assert.deepEqual(result.claims[1].evidence[0].missingTerms, ["one of: beta | gamma"]);
});

test("an attached file without checks remains claimed", async () => {
  const manifestPath = await fixture([{
    id: "attachment",
    statement: "A source is attached",
    mode: "verify",
    evidence: [{ path: "evidence/notes.txt" }]
  }]);
  const result = await auditManifest(manifestPath);
  assert.equal(result.claims[0].status, "claimed");
});

test("rejects duplicate claim ids", () => {
  const claim = { id: "same", statement: "A claim", mode: "verify", evidence: [] };
  assert.throws(() => validateManifest({ project: "x", claims: [claim, claim] }), ManifestError);
});

test("renders a readable markdown report with the limitation", async () => {
  const manifestPath = await fixture([{
    id: "alpha",
    statement: "Alpha shipped",
    mode: "verify",
    evidence: [{ path: "evidence/notes.txt", requireAll: ["alpha"] }]
  }]);
  const markdown = renderMarkdown(await auditManifest(manifestPath));
  assert.match(markdown, /Gate: PASS/);
  assert.match(markdown, /does not establish legal truth/);
});
