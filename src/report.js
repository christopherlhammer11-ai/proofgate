const STATUS_ICON = {
  confirmed: "✅",
  claimed: "🗣️",
  inferred: "🧭",
  unverified: "⚠️"
};

function cleanText(value) {
  return String(value).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

function escapeHtml(value) {
  return cleanText(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeMarkdown(value) {
  return escapeHtml(value).replace(/[\\`*_[\]|]/g, (character) => `&#${character.codePointAt(0)};`);
}

function code(value) {
  return `<code>${escapeHtml(value)}</code>`;
}

export function renderMarkdown(result) {
  const lines = [
    `# ProofGate report: ${escapeMarkdown(result.project)}`,
    "",
    `Generated: ${escapeMarkdown(result.generatedAt)}`,
    "",
    `**Gate: ${result.passed ? "PASS" : "FAIL"}** — ${result.counts.confirmed} confirmed, ${result.counts.claimed} claimed, ${result.counts.inferred} inferred, ${result.counts.unverified} unverified.`,
    "",
    "| Status | Claim | Mode | Evidence |",
    "| --- | --- | --- | --- |"
  ];

  for (const claim of result.claims) {
    const evidence = claim.evidence.length
      ? claim.evidence.map((item) => `${escapeMarkdown(item.path)}${item.sha256 ? ` (sha256: ${item.sha256.slice(0, 12)}…)` : " (not hashed)"}`).join("<br>")
      : "None";
    lines.push(`| ${STATUS_ICON[claim.status]} ${claim.status} | ${escapeMarkdown(claim.statement)} | ${claim.mode} | ${evidence} |`);
  }

  lines.push("", "## Findings", "");
  for (const claim of result.claims) {
    lines.push(`### ${STATUS_ICON[claim.status]} ${escapeMarkdown(claim.id)}: ${claim.status}`, "", escapeMarkdown(claim.statement), "");
    if (claim.evidence.length === 0) {
      lines.push("- No evidence supplied.", "");
      continue;
    }
    for (const item of claim.evidence) {
      const detail = item.sha256
        ? `${item.bytes} bytes; SHA-256 ${code(item.sha256)}`
        : item.exists ? `${item.bytes} bytes; not hashed` : "file not found";
      lines.push(`- ${code(item.path)}: ${detail}`);
      if (item.missingTerms.length) lines.push(`  - Missing: ${item.missingTerms.map(escapeMarkdown).join(", ")}`);
      if (item.forbiddenTerms.length) lines.push(`  - Forbidden text found: ${item.forbiddenTerms.map(escapeMarkdown).join(", ")}`);
      for (const error of item.errors) lines.push(`  - Error: ${escapeMarkdown(error)}`);
      if (item.note) lines.push(`  - Note: ${escapeMarkdown(item.note)}`);
    }
    lines.push("");
  }

  lines.push(
    "---",
    "",
    `Manifest: ${code(result.sourceManifest)} · SHA-256 ${code(result.manifestSha256)} · evidence limit ${result.maxEvidenceBytes} bytes per file.`,
    "",
    "ProofGate verifies file presence and explicit text checks. It does not establish legal truth, source authenticity, semantic entailment, or real-world performance.",
    ""
  );
  return lines.join("\n");
}
