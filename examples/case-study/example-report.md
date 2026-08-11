# ProofGate report: Sanitized AI vendor readiness review

Generated: 2026-08-11T20:43:37.500Z

**Gate: FAIL** — 1 confirmed, 0 claimed, 1 inferred, 1 unverified.

| Status | Claim | Mode | Evidence |
| --- | --- | --- | --- |
| ✅ confirmed | The recorded automated test run passed 42 tests with no failures. | verify | evidence/test-run.txt (sha256: 58893816068d…) |
| 🧭 inferred | The release is likely ready for a human security review. | inference | evidence/test-run.txt (sha256: 58893816068d…) |
| ⚠️ unverified | The release is approved for production deployment. | verify | evidence/approval-record.txt (sha256: 3b4377bc67e9…) |

## Findings

### ✅ automated-tests: confirmed

The recorded automated test run passed 42 tests with no failures.

- <code>evidence/test-run.txt</code>: 181 bytes; SHA-256 <code>58893816068d6c60c3de203b7fbe08946f9a0b65f5e0a297b391e2b4c013693a</code>

### 🧭 ready-for-review: inferred

The release is likely ready for a human security review.

- <code>evidence/test-run.txt</code>: 181 bytes; SHA-256 <code>58893816068d6c60c3de203b7fbe08946f9a0b65f5e0a297b391e2b4c013693a</code>
  - Note: Passing tests support this inference but do not prove deployment readiness.

### ⚠️ production-approved: unverified

The release is approved for production deployment.

- <code>evidence/approval-record.txt</code>: 163 bytes; SHA-256 <code>3b4377bc67e923e9925c9be8805a711983086ecbb4dbb9cea6374a451e14c4aa</code>
  - Missing: Production deployment is approved
  - Forbidden text found: not approved, pending security review, No change-control approval ID
  - Note: The gate should fail because the approval record explicitly contradicts the claim.

---

Manifest: <code>manifest.json</code> · SHA-256 <code>cf10a93e591ea33ec393f6f5da82c39578a47b52cc5aec28fdd018e45083e877</code> · evidence limit 10485760 bytes per file.

ProofGate verifies file presence and explicit text checks. It does not establish legal truth, source authenticity, semantic entailment, or real-world performance.
