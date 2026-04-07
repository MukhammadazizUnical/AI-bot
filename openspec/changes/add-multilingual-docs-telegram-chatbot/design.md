## Context

The service will add a Telegram bot interface that answers user questions from project documentation using Gemini. Users must choose one of four languages at `/start` (Uzbek, Russian, English, Kazakh), then ask free-form questions in chat. The system should answer from documentation context only and escalate to support when confidence is low or no relevant context is found.

Constraints include secure token handling via environment variables, low-latency response generation, and robust fallback behavior for unsupported or ambiguous questions.

## Goals / Non-Goals

**Goals:**

- Provide multilingual onboarding and persistent per-user language preference.
- Provide documentation-grounded answers with citations/context validation.
- Detect low-confidence/unanswerable questions and hand off to support.
- Make behavior observable through structured logs and failure metrics.

**Non-Goals:**

- Building a full CRM/helpdesk system.
- Supporting voice messages, images, or file ingestion in this change.
- Replacing existing human support processes.

## Decisions

1. Telegram interaction model

- Decision: use command and message handlers with a compact state machine (`new_user`, `language_selected`, `active_qa`).
- Rationale: keeps flow explicit and easy to test.
- Alternative considered: stateless prompt-only flow; rejected because language persistence and escalation state become brittle.

2. Language handling

- Decision: store language code per Telegram user ID and localize all system prompts/messages via translation map.
- Rationale: deterministic user experience and reusable localization surface.
- Alternative considered: infer language each message via model; rejected due to inconsistency and extra cost.

3. Documentation-grounded answering

- Decision: retrieval-first pipeline (query -> document chunks -> answer generation) with strict instruction to answer only from retrieved context.
- Rationale: reduces hallucinations and aligns output to docs.
- Alternative considered: direct LLM-only answering; rejected because it can produce unsupported answers.

4. Escalation strategy

- Decision: use confidence gate (retrieval score + generation self-check) to classify answerability. If below threshold, reply with localized support-handoff text and create support notification payload.
- Rationale: provides safe fallback while preserving UX.
- Alternative considered: always answer with disclaimer; rejected because it still risks wrong guidance.

5. Configuration and secrets

- Decision: load `TELEGRAM_BOT_TOKEN` and `GEMINI_API_KEY` from environment; fail fast on startup if missing.
- Rationale: secure and operationally clear deployment behavior.
- Alternative considered: runtime lazy validation; rejected due to delayed failures.

## Risks / Trade-offs

- [Risk] Poor retrieval quality from incomplete docs -> Mitigation: chunking strategy, periodic re-index, and "no answer" fallback.
- [Risk] Incorrect escalation threshold causes over/under-escalation -> Mitigation: tune thresholds with logs and sampled review.
- [Risk] Language localization gaps -> Mitigation: centralized message catalog and test coverage for all 4 languages.
- [Risk] API outages (Telegram/Gemini) -> Mitigation: retries with backoff, timeout limits, and user-friendly failure message.

## Migration Plan

1. Add environment variables and startup validation.
2. Introduce language onboarding and session persistence.
3. Integrate retrieval + Gemini generation with grounded prompts.
4. Add confidence gating and support handoff notification.
5. Roll out behind feature flag or limited bot audience.
6. Monitor answer rate, escalation rate, and error metrics.

Rollback:

- Disable the bot feature flag or stop bot polling/webhook handler.
- Revert to support-only response mode if retrieval quality is not acceptable.

## Open Questions

- Where should escalations be delivered (Telegram support group, webhook, email, or ticketing system)?
- What confidence threshold should be used initially for handoff?
- Should answers include explicit source citations in user-visible messages?
