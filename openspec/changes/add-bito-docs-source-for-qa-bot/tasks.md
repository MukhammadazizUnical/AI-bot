## 1. Setup and Configuration

- [x] 1.1 Add configuration for `TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY`, docs repository URL, and ingestion schedule options
- [x] 1.2 Implement startup validation with clear fail-fast errors when required env vars are missing
- [x] 1.3 Add structured logging and metrics scaffolding for ingestion, retrieval, answering, and escalation events

## 2. External Docs Ingestion and Indexing

- [x] 2.1 Implement repository fetch/refresh from `https://github.com/boburasrorov-dot/bito-docs.git`
- [x] 2.2 Implement parser/chunker pipeline for markdown/docs content from the repository
- [x] 2.3 Implement searchable index build/update with atomic swap from old index to new index
- [x] 2.4 Persist ingestion metadata (last success time, source revision, last error)

## 3. Telegram Onboarding and Language Persistence

- [x] 3.1 Implement `/start` handler that presents Uzbek, Russian, English, and Kazakh options
- [x] 3.2 Implement validation for unsupported language input and reprompt behavior
- [x] 3.3 Implement persistence of per-user language selection and conversation state
- [x] 3.4 Implement localized prompt asking users what question they want to ask after language selection

## 4. Grounded Answering Flow

- [x] 4.1 Implement retrieval service to select top relevant docs chunks for incoming user question
- [x] 4.2 Implement Gemini prompt policy to answer only from retrieved context
- [x] 4.3 Implement localized answer rendering in user's selected language
- [x] 4.4 Implement safe error handling for retrieval/model failures with localized fallback responses

## 5. Escalation and Support Handoff

- [x] 5.1 Implement confidence/relevance gate to detect unanswerable or low-confidence questions
- [x] 5.2 Implement localized support-handoff message: redirected to support and they answer soon
- [x] 5.3 Implement support payload creation (telegram user ID, language, question, timestamp, confidence context)
- [x] 5.4 Integrate payload delivery to configurable support destination (chat/webhook)

## 6. Verification and Documentation

- [x] 6.1 Add unit tests for language selection, persistence, and localization mapping
- [x] 6.2 Add unit tests for ingestion metadata, retrieval behavior, and confidence gate decisions
- [x] 6.3 Add integration/e2e tests for complete user flow: `/start` -> language select -> grounded answer -> escalation
- [x] 6.4 Document deployment and operations steps for docs sync, env config, and fallback behavior
