import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep, win32 } from "node:path";
import { StringDecoder } from "node:string_decoder";

const MODES = new Set(["verify", "attribution", "inference"]);
const TOP_LEVEL_KEYS = new Set(["$schema", "schemaVersion", "project", "claims"]);
const CLAIM_KEYS = new Set(["id", "statement", "mode", "evidence"]);
const EVIDENCE_KEYS = new Set(["path", "requireAll", "requireAny", "forbidAny", "note"]);

export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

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

function rejectUnknownKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new ManifestError(`${label} contains unknown field: ${key}`);
  }
}

function validateTerms(value, label) {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.some((term) => typeof term !== "string" || term.trim() === "")) {
    throw new ManifestError(`${label} must be an array of non-empty strings`);
  }
}

export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new ManifestError("manifest must be a JSON object");
  }

  rejectUnknownKeys(manifest, TOP_LEVEL_KEYS, "manifest");
  if (manifest.$schema !== undefined) requireString(manifest.$schema, "$schema");
  if (manifest.schemaVersion !== 1) throw new ManifestError("schemaVersion must be 1");
  requireString(manifest.project, "project");
  if (!Array.isArray(manifest.claims) || manifest.claims.length === 0) {
    throw new ManifestError("claims must be a non-empty array");
  }

  const ids = new Set();
  manifest.claims.forEach((claim, index) => {
    const label = `claims[${index}]`;
    if (!claim || typeof claim !== "object" || Array.isArray(claim)) {
      throw new ManifestError(`${label} must be an object`);
    }
    rejectUnknownKeys(claim, CLAIM_KEYS, label);
    requireString(claim.id, `${label}.id`);
    requireString(claim.statement, `${label}.statement`);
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
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new ManifestError(`${evidenceLabel} must be an object`);
      }
      rejectUnknownKeys(item, EVIDENCE_KEYS, evidenceLabel);
      requireString(item.path, `${evidenceLabel}.path`);
      validateTerms(item.requireAll, `${evidenceLabel}.requireAll`);
      validateTerms(item.requireAny, `${evidenceLabel}.requireAny`);
      validateTerms(item.forbidAny, `${evidenceLabel}.forbidAny`);
      if (item.note !== undefined && typeof item.note !== "string") {
        throw new ManifestError(`${evidenceLabel}.note must be a string`);
      }
    });
  });
}

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

function isOutsideRoot(root, target) {
  const pathFromRoot = relative(root, target);
  return pathFromRoot === ".." || pathFromRoot.startsWith(`..${sep}`) || isAbsolute(pathFromRoot);
}

function validateEvidencePath(evidencePath, manifestRoot) {
  if (evidencePath.includes("\0") || isAbsolute(evidencePath) || win32.isAbsolute(evidencePath)) {
    throw new ManifestError(`evidence path must stay inside the manifest directory: ${evidencePath}`);
  }
  const candidate = resolve(manifestRoot, evidencePath);
  if (isOutsideRoot(manifestRoot, candidate)) {
    throw new ManifestError(`evidence path must stay inside the manifest directory: ${evidencePath}`);
  }
  return candidate;
}

function emptyEvidenceResult(evidence, overrides) {
  return {
    path: evidence.path,
    note: evidence.note ?? "",
    exists: false,
    bytes: 0,
    sha256: null,
    hasChecks: Boolean(evidence.requireAll?.length || evidence.requireAny?.length || evidence.forbidAny?.length),
    passed: false,
    missingTerms: [],
    forbiddenTerms: [],
    errors: [],
    ...overrides
  };
}

async function scanEvidenceFile(absolutePath, evidence, maxBytes) {
  const fileInfo = await stat(absolutePath);
  if (!fileInfo.isFile()) {
    return emptyEvidenceResult(evidence, {
      exists: true,
      errors: ["evidence path is not a regular file"]
    });
  }
  if (fileInfo.size > maxBytes) {
    return emptyEvidenceResult(evidence, {
      exists: true,
      bytes: fileInfo.size,
      errors: [`file exceeds ${maxBytes} byte limit`]
    });
  }

  const requireAll = evidence.requireAll ?? [];
  const requireAny = evidence.requireAny ?? [];
  const forbidAny = evidence.forbidAny ?? [];
  const allTerms = [...requireAll, ...requireAny, ...forbidAny].map((term) => term.toLocaleLowerCase());
  const requiredAllMatches = requireAll.map(() => false);
  const requiredAnyMatches = requireAny.map(() => false);
  const forbiddenMatches = forbidAny.map(() => false);
  const hasChecks = allTerms.length > 0;
  const maxTermLength = Math.max(1, ...allTerms.map((term) => term.length));
  const carryLength = maxTermLength - 1;
  const decoder = hasChecks ? new StringDecoder("utf8") : null;
  const hash = createHash("sha256");
  let carry = "";
  let bytes = 0;

  function inspectWindow(window) {
    requireAll.forEach((term, index) => {
      if (!requiredAllMatches[index] && window.includes(term.toLocaleLowerCase())) requiredAllMatches[index] = true;
    });
    requireAny.forEach((term, index) => {
      if (!requiredAnyMatches[index] && window.includes(term.toLocaleLowerCase())) requiredAnyMatches[index] = true;
    });
    forbidAny.forEach((term, index) => {
      if (!forbiddenMatches[index] && window.includes(term.toLocaleLowerCase())) forbiddenMatches[index] = true;
    });
  }

  for await (const chunk of createReadStream(absolutePath)) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) {
      return emptyEvidenceResult(evidence, {
        exists: true,
        bytes,
        errors: [`file exceeded ${maxBytes} byte limit while reading`]
      });
    }
    hash.update(chunk);
    if (decoder) {
      const window = `${carry}${decoder.write(chunk).toLocaleLowerCase()}`;
      inspectWindow(window);
      carry = carryLength > 0 ? window.slice(-carryLength) : "";
    }
  }
  if (decoder) inspectWindow(`${carry}${decoder.end().toLocaleLowerCase()}`);

  const missingTerms = requireAll.filter((_, index) => !requiredAllMatches[index]);
  if (requireAny.length > 0 && !requiredAnyMatches.some(Boolean)) {
    missingTerms.push(`one of: ${requireAny.join(" | ")}`);
  }
  const forbiddenTerms = forbidAny.filter((_, index) => forbiddenMatches[index]);

  return emptyEvidenceResult(evidence, {
    exists: true,
    bytes,
    sha256: hash.digest("hex"),
    hasChecks,
    passed: missingTerms.length === 0 && forbiddenTerms.length === 0,
    missingTerms,
    forbiddenTerms
  });
}

async function inspectEvidence(evidence, manifestRoot, maxBytes) {
  const candidate = validateEvidencePath(evidence.path, manifestRoot);
  try {
    const resolvedPath = await realpath(candidate);
    if (isOutsideRoot(manifestRoot, resolvedPath)) {
      throw new ManifestError(`evidence symlink must stay inside the manifest directory: ${evidence.path}`);
    }
    return await scanEvidenceFile(resolvedPath, evidence, maxBytes);
  } catch (error) {
    if (error.code === "ENOENT") {
      return emptyEvidenceResult(evidence, { errors: ["file not found"] });
    }
    throw error;
  }
}

function classify(mode, evidence) {
  if (evidence.length === 0 || evidence.some((item) => !item.exists || !item.passed)) {
    return "unverified";
  }
  if (mode === "attribution") return "claimed";
  if (evidence.some((item) => !item.hasChecks)) return "claimed";
  if (mode === "inference") return "inferred";
  return "confirmed";
}

export async function auditManifest(manifestPath, options = {}) {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new ManifestError("maxBytes must be a positive integer");
  }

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

  const manifestRoot = await realpath(dirname(absoluteManifestPath));
  const claims = [];
  for (const claim of manifest.claims) {
    const evidence = await Promise.all(claim.evidence.map((item) => inspectEvidence(item, manifestRoot, maxBytes)));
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
    maxEvidenceBytes: maxBytes,
    counts,
    passed: counts.unverified === 0,
    claims
  };
}
