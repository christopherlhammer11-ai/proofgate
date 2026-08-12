import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { auditManifest, ManifestError, validateManifest } from "../src/audit.js";
import { renderMarkdown } from "../src/report.js";

const tempDirs = [];

after(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

function manifest(claims, extra = {}) {
  return { schemaVersion: 1, project: "Test project", claims, ...extra };
}

async function fixture(claims, evidence = "Alpha shipped. 17 tests passed.") {
  const dir = await mkdtemp(join(tmpdir(), "proofgate-"));
  tempDirs.push(dir);
  await mkdir(join(dir, "evidence"));
  await writeFile(join(dir, "evidence", "notes.txt"), evidence);
  const manifestPath = join(dir, "manifest.json");
  await writeFile(manifestPath, JSON.stringify(manifest(claims)));
  return { dir, manifestPath };
}

test("confirms a verify claim only when explicit checks pass", async () => {
  const { manifestPath } = await fixture([{
    id: "alpha",
    statement: "Alpha shipped",
    mode: "verify",
    evidence: [{ path: "evidence/notes.txt", requireAll: ["alpha", "shipped"] }]
  }]);
  const result = await auditManifest(manifestPath);
  assert.equal(result.claims[0].status, "confirmed");
  assert.equal(result.passed, true);
  assert.match(result.claims[0].evidence[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(result.sourceManifest, "manifest.json");
});

test("keeps attribution and checked inference distinct from confirmation", async () => {
  const base = { path: "evidence/notes.txt", requireAll: ["17 tests"] };
  const { manifestPath } = await fixture([
    { id: "reported", statement: "Team reports 17 tests", mode: "attribution", evidence: [base] },
    { id: "likely", statement: "Release is likely stable", mode: "inference", evidence: [base] }
  ]);
  const result = await auditManifest(manifestPath);
  assert.deepEqual(result.claims.map((claim) => claim.status), ["claimed", "inferred"]);
});

test("an inference with an unchecked attachment remains claimed", async () => {
  const { manifestPath } = await fixture([{
    id: "likely",
    statement: "Release is likely stable",
    mode: "inference",
    evidence: [{ path: "evidence/notes.txt" }]
  }]);
  const result = await auditManifest(manifestPath);
  assert.equal(result.claims[0].status, "claimed");
});

test("fails the gate for missing, unmatched, and forbidden evidence", async () => {
  const { manifestPath } = await fixture([
    { id: "missing", statement: "Missing file", mode: "verify", evidence: [{ path: "evidence/nope.txt", requireAll: ["x"] }] },
    { id: "mismatch", statement: "Unmatched text", mode: "verify", evidence: [{ path: "evidence/notes.txt", requireAny: ["beta", "gamma"] }] },
    { id: "forbidden", statement: "No failures", mode: "verify", evidence: [{ path: "evidence/notes.txt", requireAll: ["tests"], forbidAny: ["Alpha"] }] }
  ]);
  const result = await auditManifest(manifestPath);
  assert.equal(result.counts.unverified, 3);
  assert.equal(result.passed, false);
  assert.deepEqual(result.claims[0].evidence[0].errors, ["file not found"]);
  assert.deepEqual(result.claims[1].evidence[0].missingTerms, ["one of: beta | gamma"]);
  assert.deepEqual(result.claims[2].evidence[0].forbiddenTerms, ["Alpha"]);
});

test("an attached file without checks remains claimed", async () => {
  const { manifestPath } = await fixture([{
    id: "attachment",
    statement: "A source is attached",
    mode: "verify",
    evidence: [{ path: "evidence/notes.txt" }]
  }]);
  const result = await auditManifest(manifestPath);
  assert.equal(result.claims[0].status, "claimed");
});

test("rejects invalid structures that the JSON Schema rejects", () => {
  const validClaim = { id: "same", statement: "A claim", mode: "verify", evidence: [] };
  assert.throws(() => validateManifest({ project: "x", claims: [validClaim] }), /schemaVersion must be 1/);
  assert.throws(() => validateManifest(manifest([validClaim, validClaim])), /duplicate claim id/);
  assert.throws(() => validateManifest(manifest([{ ...validClaim, extra: true }])), /unknown field/);
  assert.throws(() => validateManifest(manifest([{ ...validClaim, evidence: [{ path: "x", requireAll: [""] }] }])), /non-empty strings/);
  assert.throws(() => validateManifest(manifest([{ ...validClaim, evidence: [{ path: "x", note: { unsafe: true } }] }])), /note must be a string/);
});

test("rejects lexical path traversal", async () => {
  const { manifestPath } = await fixture([{
    id: "outside",
    statement: "Outside file",
    mode: "verify",
    evidence: [{ path: "../outside.txt", requireAll: ["secret"] }]
  }]);
  await assert.rejects(() => auditManifest(manifestPath), ManifestError);
});

test("rejects symlinks that resolve outside the manifest directory", async () => {
  const { dir, manifestPath } = await fixture([{
    id: "outside-link",
    statement: "Outside symlink",
    mode: "verify",
    evidence: [{ path: "evidence/link.txt", requireAll: ["secret"] }]
  }]);
  const outsideDir = await mkdtemp(join(tmpdir(), "proofgate-outside-"));
  tempDirs.push(outsideDir);
  const outsideFile = join(outsideDir, "secret.txt");
  await writeFile(outsideFile, "secret");
  await symlink(outsideFile, join(dir, "evidence", "link.txt"));
  await assert.rejects(() => auditManifest(manifestPath), /symlink must stay inside/);
});

test("enforces the evidence size limit before reading", async () => {
  const { manifestPath } = await fixture([{
    id: "large",
    statement: "Large evidence",
    mode: "verify",
    evidence: [{ path: "evidence/notes.txt", requireAll: ["Alpha"] }]
  }]);
  const result = await auditManifest(manifestPath, { maxBytes: 4 });
  assert.equal(result.claims[0].status, "unverified");
  assert.equal(result.claims[0].evidence[0].sha256, null);
  assert.deepEqual(result.claims[0].evidence[0].errors, ["file exceeds 4 byte limit"]);
});

test("finds text split across stream chunks", async () => {
  const splitEvidence = `${"a".repeat(65_534)}needle-across-boundary`;
  const { manifestPath } = await fixture([{
    id: "stream",
    statement: "Streaming match",
    mode: "verify",
    evidence: [{ path: "evidence/notes.txt", requireAll: ["needle-across-boundary"] }]
  }], splitEvidence);
  const result = await auditManifest(manifestPath);
  assert.equal(result.claims[0].status, "confirmed");
});

test("renders safe Markdown and reports evidence failures", async () => {
  const result = {
    schemaVersion: 1,
    project: "safe\n\n# injected",
    generatedAt: "2026-08-11T00:00:00.000Z",
    sourceManifest: "manifest`name.json",
    manifestSha256: "a".repeat(64),
    maxEvidenceBytes: 10,
    counts: { confirmed: 0, claimed: 0, inferred: 0, unverified: 1 },
    passed: false,
    claims: [{
      id: "id\n## injected",
      statement: "<script>alert(1)</script>",
      mode: "verify",
      status: "unverified",
      evidence: [{
        path: "evidence/`bad`.txt",
        note: "note\n# injected",
        exists: true,
        bytes: 3,
        sha256: null,
        hasChecks: true,
        passed: false,
        missingTerms: ["required"],
        forbiddenTerms: ["blocked"],
        errors: ["not hashed"]
      }]
    }]
  };
  const markdown = renderMarkdown(result);
  assert.doesNotMatch(markdown, /\n# injected/);
  assert.doesNotMatch(markdown, /<script>/);
  assert.match(markdown, /Forbidden text found/);
  assert.match(markdown, /semantic entailment/);
  assert.match(markdown, /<code>evidence\/`bad`\.txt<\/code>/);
  await readFile(new URL("../proofgate.schema.json", import.meta.url), "utf8");
});

test("keeps the committed case-study report synchronized", async () => {
  const manifestPath = fileURLToPath(new URL("../examples/case-study/manifest.json", import.meta.url));
  const expectedPath = new URL("../examples/case-study/example-report.md", import.meta.url);
  const rendered = renderMarkdown(await auditManifest(manifestPath));
  const expected = await readFile(expectedPath, "utf8");
  const normalizeGeneratedAt = (value) => value.replace(/^Generated: .+$/m, "Generated: <dynamic>").trim();
  assert.equal(normalizeGeneratedAt(rendered), normalizeGeneratedAt(expected));
});
