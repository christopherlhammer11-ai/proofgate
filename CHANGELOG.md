# Changelog

## 0.2.0

- Publish under the verified npm scope `@craigai/proofgate`.
- Reject blank checks, unknown fields, invalid notes, and unsupported schema versions.
- Confine evidence paths and symlinks to the manifest directory.
- Stream evidence hashing and text matching with a configurable size limit.
- Add forbidden-term checks and safer classification of unchecked inference sources.
- Escape manifest-controlled Markdown report content.
- Add CLI integration coverage, a passing demo, and a sanitized readiness case study.
- Prepare a scoped npm package name without publishing it.

## 0.1.0

- Initial evidence auditing CLI with four claim states, SHA-256 provenance, Markdown and JSON reports, tests, and CI.
