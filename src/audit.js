import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, resolve } from "node:path";

const MODES = new Set(["verify", "attribution", "inference"]);

export class ManifestError extends Error {
  constructor(message) {
    super(message);
    this.name = "ManifestError";
  }
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ManifestError(`${label} must be a non-empty string`);
  }
}

export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new ManifestError("manifest must be a JSON object");
  }

  requireString(manifest.project, "project");
  if (!Array.isArray(manifest.claims) || manifest.claims.length === 0) {
    throw new ManifestError("claims must be a non-empty array");
  }

  const ids = new Set();
  manifest.claims.forEach((claim, index) => {
    const label = `claims[${index}]`;
    requireString(claim?.id, `${label}.id`);
    requireString(claim?.statement, `${label}.statement`);
    if (ids.has(claim.id)) throw new ManifestError(`duplicate claim id: ${claim.id}`);
    ids.add(claim.id);

    if (!MODES.has(claim.mode)) {
      throw new ManifestError(`${label}.mode must be verify, attribution, or inference`);
    }
    if (!Array.isArray(claim.evidence)) {
      throw new ManifestError(`${label}.evidence must be an array`);
    }

    claim.evidence.forEach((item, evidenceIndex) => {
      const evidenceLabel = `${label}.evidence[${evidenceIndex}]`;
      requireString(item?.path, `${evidenceLabel}.path`);
      for (const key of ["requireAll", "requireAny"]) {
        if (item[key] !== undefined && (!Array.isArray(item[key]) || item[key].some((v) => typeof v !== "string"))) {
          throw new ManifestError(`${evidenceLabel}.${key} must be an array of strings`);
        }
      }
    });
  });
}

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

function inspectContent(content, evidence) {
  const normalized = content.toLocaleLowerCase();
  const requireAll = evidence.requireAll ?? [];
  const requireAny = evidence.requireAny ?? [];
  const missingAll = requireAll.filter((term) => !normalized.includes(term.toLocaleLowerCase()));
  const anyMatched = requireAny.length === 0 || requireAny.some((term) => normalized.includes(term.toLocaleLowerCase()));

  return {
    hasChecks: requireAll.length > 0 || requireAny.length > 0,
    passed: missingAll.length === 0 && anyMatched,
    missingTerms: [
      ...missingAll,
      ...(anyMatched ? [] : [`one of: ${requireAny.join(" | ")}`])
    ]
  };
}

async function inspectEvidence(evidence, manifestDir) {
  const absolutePath = resolve(manifestDir, evidence.path);
  try {
    const content = await readFile(absolutePath);
    const text = content.toString("utf8");
    return {
      path: evidence.path,
      note: evidence.note ?? "",
      exists: true,
      bytes: content.byteLength,
      sha256: sha256(content),
      ...inspectContent(text, evidence)
    };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return {
      path: evidence.path,
      note: evidence.note ?? "",
      exists: false,
      bytes: 0,
      sha256: null,
      hasChecks: Boolean(evidence.requireAll?.length || evidence.requireAny?.length),
      passed: false,
      missingTerms: ["file not found"]
    };
  }
}

function classify(mode, evidence) {
  if (evidence.length === 0 || evidence.some((item) => !item.exists || !item.passed)) {
    return "unverified";
  }
  if (mode === "inference") return "inferred";
  if (mode === "attribution") return "claimed";
  return evidence.every((item) => item.hasChecks) ? "confirmed" : "claimed";
}

export async function auditManifest(manifestPath) {
  const absoluteManifestPath = resolve(manifestPath);
  let manifest;
  let rawManifest;
  try {
    rawManifest = await readFile(absoluteManifestPath, "utf8");
    manifest = JSON.parse(rawManifest);
  } catch (error) {
    if (error instanceof SyntaxError) throw new ManifestError(`invalid JSON: ${error.message}`);
    throw error;
  }
  validateManifest(manifest);

  const manifestDir = dirname(absoluteManifestPath);
  const claims = [];
  for (const claim of manifest.claims) {
    const evidence = await Promise.all(claim.evidence.map((item) => inspectEvidence(item, manifestDir)));
    claims.push({
      id: claim.id,
      statement: claim.statement,
      mode: claim.mode,
      status: classify(claim.mode, evidence),
      evidence
    });
  }

  const counts = Object.fromEntries(["confirmed", "claimed", "inferred", "unverified"].map((status) => [status, 0]));
  for (const claim of claims) counts[claim.status] += 1;

  return {
    schemaVersion: 1,
    project: manifest.project,
    generatedAt: new Date().toISOString(),
    sourceManifest: basename(absoluteManifestPath),
    manifestSha256: sha256(rawManifest),
    counts,
    passed: counts.unverified === 0,
    claims
  };
}
