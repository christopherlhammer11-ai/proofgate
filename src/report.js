const STATUS_ICON = {
  confirmed: "✅",
  claimed: "🗣️",
  inferred: "🧭",
  unverified: "⚠️"
};

function escapeCell(value) {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}

export function renderMarkdown(result) {
  const lines = [
    `# ProofGate report: ${result.project}`,
    "",
    `Generated: ${result.generatedAt}`,
    "",
    `**Gate: ${result.passed ? "PASS" : "FAIL"}** — ${result.counts.confirmed} confirmed, ${result.counts.claimed} claimed, ${result.counts.inferred} inferred, ${result.counts.unverified} unverified.`,
    "",
    "| Status | Claim | Mode | Evidence |",
    "| --- | --- | --- | --- |"
  ];

  for (const claim of result.claims) {
    const evidence = claim.evidence.length
      ? claim.evidence.map((item) => `${item.path}${item.sha256 ? ` (sha256: ${item.sha256.slice(0, 12)}…)` : " (missing)"}`).join("<br>")
      : "None";
    lines.push(`| ${STATUS_ICON[claim.status]} ${claim.status} | ${escapeCell(claim.statement)} | ${claim.mode} | ${escapeCell(evidence)} |`);
  }

  lines.push("", "## Findings", "");
  for (const claim of result.claims) {
    lines.push(`### ${STATUS_ICON[claim.status]} ${claim.id}: ${claim.status}`, "", claim.statement, "");
    if (claim.evidence.length === 0) {
      lines.push("- No evidence supplied.", "");
      continue;
    }
    for (const item of claim.evidence) {
      const detail = item.exists
        ? `${item.bytes} bytes; SHA-256 \`${item.sha256}\``
        : "file not found";
      lines.push(`- \`${item.path}\`: ${detail}`);
      if (item.missingTerms.length) lines.push(`  - Missing: ${item.missingTerms.join(", ")}`);
      if (item.note) lines.push(`  - Note: ${item.note}`);
    }
    lines.push("");
  }

  lines.push("---", "", "ProofGate verifies file presence and explicit text checks. It does not establish legal truth, source authenticity, or real-world performance.", "");
  return lines.join("\n");
}
