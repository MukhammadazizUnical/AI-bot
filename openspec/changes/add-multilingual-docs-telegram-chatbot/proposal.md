## Why

The project needs a production-ready Telegram bot that can answer user questions from internal documentation in multiple languages. This is needed now to reduce manual support load while still providing a clear fallback path to human support when the bot cannot help.

## What Changes

- Build a Telegram bot that uses the BotFather token and Gemini API key from environment variables.
- Add a multilingual onboarding flow where `/start` presents four language options: Uzbek, Russian, English, and Kazakh.
- Persist each user's selected language and use it for all subsequent prompts and responses.
- Implement documentation-grounded Q&A so answers are generated only from indexed project docs/context.
- Add confidence and relevance checks; if the bot cannot answer, send a support-handoff message and notify support channel/workflow.
- Add observability and error handling for message processing, retrieval failures, and model/API failures.

## Capabilities

### New Capabilities

- `telegram-multilingual-onboarding`: Present language choices at start, persist selection, and localize prompts and responses.
- `documentation-grounded-qa`: Retrieve relevant documentation context and answer user questions with grounded responses.
- `support-escalation-handoff`: Detect unanswerable questions and redirect users to support with asynchronous follow-up messaging.

### Modified Capabilities

- None.

## Impact

- Affected code: bot bootstrap, Telegram update handlers, conversation/session state, retrieval + prompting layer, and support notification integration.
- APIs/integrations: Telegram Bot API and Gemini API; optional support destination integration (e.g., support chat/channel/webhook).
- Dependencies: bot framework and retrieval/indexing dependencies may be added.
- Operations: requires environment variable setup for bot token and Gemini key; requires documentation source and refresh strategy.
