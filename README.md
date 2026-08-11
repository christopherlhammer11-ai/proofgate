# ProofGate

**Evidence before assertion.** ProofGate is a zero-dependency Node.js CLI that checks project claims against local source files, records SHA-256 hashes, and produces auditable Markdown and JSON reports. Reports retain the manifest filename and hash without leaking its absolute local path.

It keeps four states separate:

- **confirmed** — every source exists and every explicit text check passes
- **claimed** — a source says it, or a file is attached without machine checks
- **inferred** — the sources pass, but the conclusion is still an interpretation
- **unverified** — evidence is missing or a required check fails

ProofGate fails CI when any claim is unverified. It never silently upgrades an attached document into proof.

## Why this exists

AI-generated reports, diligence packages, release notes, and portfolio pages often flatten “someone said this” into “this is true.” ProofGate adds a small, inspectable gate between source material and a publishable claim.

It is useful for:

- release and deployment claims
- AI-generated research reports
- diligence and compliance workpapers
- portfolio case studies
- asset and inventory records

## Five-minute demo

```bash
git clone https://github.com/christopherlhammer11-ai/proofgate.git
cd proofgate
npm ci
npm run check
npm run audit:example
```

The included example intentionally fails one claim:

```text
FAIL Acme Intake 1.4.0
1 confirmed | 1 claimed | 0 inferred | 1 unverified
Reports: .../examples/output
```

Open `examples/output/report.md` to see the evidence table, full hashes, and failed checks. The audit command exits with code `2`, so the same manifest can gate CI.

## Manifest format

```json
{
  "$schema": "./proofgate.schema.json",
  "project": "Acme Intake 1.4.0",
  "claims": [
    {
      "id": "structured-errors",
      "statement": "The API returns structured validation errors.",
      "mode": "verify",
      "evidence": [
        {
          "path": "evidence/release-notes.txt",
          "requireAll": ["intake API", "structured validation errors"],
          "requireAny": ["release 1.4.0", "version 1.4.0"],
          "note": "Release note explicitly states the behavior."
        }
      ]
    }
  ]
}
```

Evidence paths are resolved relative to the manifest. Checks are case-insensitive literal matches:

- `requireAll`: every term must occur
- `requireAny`: at least one term must occur
- both may be combined

The included [`proofgate.schema.json`](proofgate.schema.json) provides autocomplete and inline validation in editors that support JSON Schema. The runtime also validates required fields, allowed modes, value types, and duplicate claim IDs.

Modes express what a passing source can establish:

| Mode | Passing result | Use it when |
| --- | --- | --- |
| `verify` | `confirmed` | The checked text directly supports the statement |
| `attribution` | `claimed` | A source or person reports something you have not independently verified |
| `inference` | `inferred` | The conclusion is reasoned from sources rather than explicitly stated |

## CLI

```text
proofgate audit <manifest.json> [--out <directory>] [--allow-unverified]
```

Exit codes:

- `0`: gate passed, or `--allow-unverified` was supplied
- `1`: invalid input or runtime error
- `2`: one or more claims are unverified

`--allow-unverified` is useful for generating a report during investigation without making the shell step fail.

## Design boundaries

ProofGate verifies file presence, hashes, and literal text checks. It does **not** establish legal truth, source authenticity, current real-world state, or system performance. Binary files are hashed but should not use text checks. Never place secrets or sensitive source files in a public repository.

## Development

```bash
npm ci
npm run check
```

The test suite uses Node's built-in test runner and temporary fixtures. The project has no runtime or development dependencies.

## Roadmap

- pluggable PDF and CSV extractors
- signed report attestations
- GitHub Check annotations

## License

MIT
