## 1. Bot Foundation and Configuration

- [ ] 1.1 Add bot module/bootstrap wiring and validate `TELEGRAM_BOT_TOKEN` + `GEMINI_API_KEY` at startup
- [ ] 1.2 Define bot config schema and environment loading with fail-fast error messages
- [ ] 1.3 Add structured logging and basic telemetry hooks for inbound messages and failure events

## 2. Multilingual Onboarding Flow

- [ ] 2.1 Implement `/start` handler that shows exactly four language options (Uzbek, Russian, English, Kazakh)
- [ ] 2.2 Implement user language preference persistence keyed by Telegram user ID
- [ ] 2.3 Implement localization catalog for onboarding, prompt, fallback, and escalation messages in all four languages
- [ ] 2.4 Implement post-selection prompt asking the localized equivalent of "What question do you want to ask?"

## 3. Documentation Retrieval and Answering

- [ ] 3.1 Build retrieval pipeline for documentation chunks (ingest/index/query) used by bot question handling
- [ ] 3.2 Implement grounded prompt construction so answers are generated only from retrieved documentation context
- [ ] 3.3 Implement answer generation service with language-aware output based on saved user preference
- [ ] 3.4 Implement graceful handling for retrieval/model failures with localized temporary-error response

## 4. Escalation and Support Handoff

- [ ] 4.1 Implement confidence/relevance gate to classify answerable vs unanswerable user questions
- [ ] 4.2 Implement localized support-handoff response when bot cannot confidently answer
- [ ] 4.3 Implement support notification payload creation (user ID, language, timestamp, question)
- [ ] 4.4 Integrate support notification delivery target (support chat/channel/webhook) behind configuration

## 5. Verification and Quality

- [ ] 5.1 Add unit tests for language selection, language persistence, and localized prompts
- [ ] 5.2 Add unit tests for retrieval success/failure, confidence gating, and escalation decision logic
- [ ] 5.3 Add integration/e2e tests for full flow: `/start` -> language selection -> answer -> escalation fallback
- [ ] 5.4 Update runbook/README with env variables, startup instructions, and support-handoff behavior
