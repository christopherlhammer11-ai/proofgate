# Security policy

## Supported versions

ProofGate is pre-1.0 software. Security fixes are applied to the latest release on the default branch.

## Trust model

ProofGate treats manifests and evidence files as untrusted input. Evidence paths are confined to the manifest directory, including after symlink resolution. Each evidence file is limited to 10 MiB by default; callers can set a different positive limit with `--max-bytes`.

Reports include source filenames, sizes, hashes, checks, and author-supplied notes. Do not place secrets or sensitive evidence in a public repository or publish generated reports without reviewing them.

ProofGate checks literal text and provenance. It does not authenticate a source, understand semantic entailment, or establish legal or real-world truth.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository. Do not open a public issue containing exploit details or sensitive evidence.
