#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditManifest, DEFAULT_MAX_BYTES, ManifestError } from "./audit.js";
import { renderMarkdown } from "./report.js";

const HELP = `ProofGate — evidence before assertion

Usage:
  proofgate audit <manifest.json> [--out <directory>] [--max-bytes <number>] [--allow-unverified]
  proofgate help

Exit codes:
  0  Gate passed (or --allow-unverified was supplied)
  1  Invalid input or runtime error
  2  One or more claims are unverified`;

function parseArgs(argv) {
  const [command, manifestPath, ...rest] = argv;
  if (command === "help" || command === "--help" || command === "-h" || !command) return { command: "help" };
  if (command !== "audit" || !manifestPath) throw new ManifestError("expected: proofgate audit <manifest.json>");

  let outDir = "proofgate-output";
  let maxBytes = DEFAULT_MAX_BYTES;
  let allowUnverified = false;
  for (let index = 0; index < rest.length; index += 1) {
    if (rest[index] === "--allow-unverified") {
      allowUnverified = true;
    } else if (rest[index] === "--out" && rest[index + 1]) {
      outDir = rest[index + 1];
      index += 1;
    } else if (rest[index] === "--max-bytes" && rest[index + 1]) {
      maxBytes = Number(rest[index + 1]);
      if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
        throw new ManifestError("--max-bytes must be a positive integer");
      }
      index += 1;
    } else {
      throw new ManifestError(`unknown option: ${rest[index]}`);
    }
  }
  return { command, manifestPath, outDir, maxBytes, allowUnverified };
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const args = parseArgs(argv);
    if (args.command === "help") {
      console.log(HELP);
      return 0;
    }

    const result = await auditManifest(args.manifestPath, { maxBytes: args.maxBytes });
    const outDir = resolve(args.outDir);
    await mkdir(outDir, { recursive: true });
    await Promise.all([
      writeFile(resolve(outDir, "report.json"), `${JSON.stringify(result, null, 2)}\n`),
      writeFile(resolve(outDir, "report.md"), renderMarkdown(result))
    ]);

    console.log(`${result.passed ? "PASS" : "FAIL"} ${result.project}`);
    console.log(`${result.counts.confirmed} confirmed | ${result.counts.claimed} claimed | ${result.counts.inferred} inferred | ${result.counts.unverified} unverified`);
    console.log(`Reports: ${outDir}`);
    return result.passed || args.allowUnverified ? 0 : 2;
  } catch (error) {
    const prefix = error instanceof ManifestError ? "Invalid manifest" : "ProofGate error";
    console.error(`${prefix}: ${error.message}`);
    return 1;
  }
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  process.exitCode = await main();
}
