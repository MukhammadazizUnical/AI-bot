## Why

The bot needs a reliable documentation source so responses are grounded in real product docs instead of general model knowledge. Integrating the public `bito-docs` repository now enables accurate multilingual support responses and reduces human support workload.

## What Changes

- Add a documentation ingestion flow that pulls content from `https://github.com/boburasrorov-dot/bito-docs.git`.
- Build indexing/retrieval so user questions are answered from ingested docs context.
- Add multilingual onboarding where `/start` shows Uzbek, Russian, English, and Kazakh.
- Persist selected language per user and localize prompt/answer messaging.
- Add fallback behavior: when answer confidence is insufficient, redirect user to support and confirm they will answer soon.
- Add operational controls for docs refresh, ingestion failures, and answer quality monitoring.

## Capabilities

### New Capabilities

- `external-docs-ingestion`: Fetch, parse, and index documentation from the bito-docs repository.
- `documentation-grounded-chat-answering`: Answer Telegram user questions using retrieved documentation context only.
- `multilingual-onboarding-and-fallback`: Handle 4-language onboarding and localized support-handoff when bot cannot answer.

### Modified Capabilities

- None.

## Impact

- Code areas: bot startup, Telegram handlers, persistence for language/user state, retrieval/index pipeline, and support escalation path.
- Integrations: GitHub-hosted docs repository, Telegram Bot API, Gemini API.
- Dependencies: git/content parser and retrieval/index tooling may be introduced.
- Operations: requires env vars for tokens/keys and a refresh strategy for docs updates.
