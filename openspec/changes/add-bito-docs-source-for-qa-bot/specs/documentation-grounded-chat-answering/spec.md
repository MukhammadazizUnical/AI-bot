## ADDED Requirements

### Requirement: Answer generation must be grounded in retrieved docs

The system SHALL generate answers using retrieved documentation context and SHALL avoid claims not supported by that context.

#### Scenario: Retrieved context is relevant

- **WHEN** the retrieval step returns relevant documentation chunks for a user question
- **THEN** the generated answer is based on those chunks

#### Scenario: Retrieved context is not sufficient

- **WHEN** retrieval returns no sufficiently relevant context
- **THEN** the system does not produce a speculative answer and triggers fallback behavior

### Requirement: Response language follows user preference

The system SHALL produce answers in the language selected by the user during onboarding.

#### Scenario: Russian preference user asks question

- **WHEN** a user with Russian language preference sends a question
- **THEN** the answer is returned in Russian

#### Scenario: Kazakh preference user asks question

- **WHEN** a user with Kazakh language preference sends a question
- **THEN** the answer is returned in Kazakh

### Requirement: Fail safely on model or retrieval errors

The system SHALL handle retrieval/model errors with a localized safe response and SHALL not expose internal exception details to the user.

#### Scenario: Model call fails

- **WHEN** Gemini response generation returns an error or timeout
- **THEN** the bot sends a localized temporary-failure response and records telemetry

#### Scenario: Retrieval service fails

- **WHEN** retrieval execution fails unexpectedly
- **THEN** the bot sends a localized fallback response and routes to escalation flow
