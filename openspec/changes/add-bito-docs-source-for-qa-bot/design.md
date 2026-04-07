## Context

The bot must answer users based on documentation from an external public repository (`bito-docs`) while keeping multilingual user experience in Telegram. Users begin with `/start`, choose one of four languages (Uzbek, Russian, English, Kazakh), ask free-form questions, and receive answers grounded in retrieved docs context.

The design must combine ingestion (Git repo content), retrieval-based generation (Gemini), language/session handling, and support handoff when confidence is low. The system depends on environment-managed credentials and should remain robust when source docs or external APIs fail.

## Goals / Non-Goals

**Goals:**

- Ingest and index content from the `bito-docs` GitHub repository.
- Answer user questions from retrieved documentation context only.
- Provide localized onboarding, prompts, answers, and fallback text in 4 languages.
- Redirect to support when the system cannot answer confidently.

**Non-Goals:**

- Building a generic crawler for arbitrary websites.
- Replacing support operations with automated ticket triage logic.
- Handling non-text inputs (audio/image/document uploads) in this change.

## Decisions

1. Documentation source integration

- Decision: implement repository ingestion from Git URL with scheduled/manual refresh.
- Rationale: deterministic, versioned source of truth and easier reproducibility.
- Alternative considered: scrape rendered docs pages; rejected due to unstable structure and higher parser brittleness.

2. Retrieval pipeline

- Decision: split docs into chunks, store embeddings/index, retrieve top-k context per question, then prompt Gemini with strict grounded instructions.
- Rationale: minimizes hallucinations and scales with documentation size.
- Alternative considered: full-document prompt injection; rejected due to context limits and noisy answers.

3. Session and localization

- Decision: persist per-user language and state (before selection vs active QA) and use a centralized i18n message map.
- Rationale: consistent UX and testable behavior across all languages.
- Alternative considered: language auto-detection per message; rejected for inconsistency and cost.

4. Fallback and escalation behavior

- Decision: apply confidence gate from retrieval relevance + answerability check; if below threshold, send localized handoff message and emit support payload.
- Rationale: safer than speculative answering and aligned with support expectation.
- Alternative considered: always answer with disclaimer; rejected because wrong answers still harm users.

5. Operational safety

- Decision: fail fast if required env vars are missing and add structured logs around ingestion, retrieval, generation, and escalation.
- Rationale: improves operability and speeds incident diagnosis.
- Alternative considered: silent defaults; rejected due to hidden runtime failures.

## Risks / Trade-offs

- [Risk] Upstream docs repo structure changes break parsing -> Mitigation: parser adapters with validation and ingestion alerts.
- [Risk] Stale index causes outdated answers -> Mitigation: scheduled re-ingestion and on-demand refresh command.
- [Risk] Confidence threshold too strict/loose -> Mitigation: telemetry-driven tuning with sampled transcript reviews.
- [Risk] Translation quality inconsistency across four languages -> Mitigation: centralized message catalog and language-specific tests.

## Migration Plan

1. Add env validation for Telegram token, Gemini key, and docs source config.
2. Implement docs ingestion and indexing pipeline for `bito-docs`.
3. Implement `/start` language picker and user-language persistence.
4. Implement retrieval-grounded answering in selected language.
5. Implement escalation payload and localized support handoff response.
6. Release gradually and monitor answer quality/escalation rates.

Rollback strategy:

- Disable bot answering and temporarily route all user questions to support.
- Revert to last known-good index snapshot if ingestion introduces bad data.

## Open Questions

- Should docs ingestion use git clone on disk or GitHub API file fetch for this deployment?
- Where should support payloads be delivered first (Telegram support chat vs webhook endpoint)?
- Should user-visible answers include explicit source links from the docs repository?
