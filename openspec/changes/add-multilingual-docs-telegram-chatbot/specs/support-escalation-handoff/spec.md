## ADDED Requirements

### Requirement: Unanswerable question escalation

The system SHALL redirect users to support when it cannot confidently answer from documentation.

#### Scenario: Low confidence answerability

- **WHEN** retrieval relevance and/or answer confidence is below configured threshold
- **THEN** the bot sends a localized message that support will respond as soon as possible

#### Scenario: Explicit unsupported request

- **WHEN** a user asks for information outside available documentation scope
- **THEN** the bot sends the localized support-handoff message instead of fabricating an answer

### Requirement: Support notification payload

The system SHALL create a support notification payload containing user context and original question for follow-up.

#### Scenario: Escalation creates support payload

- **WHEN** the bot escalates a conversation
- **THEN** it records or sends a payload with user ID, selected language, timestamp, and user question

### Requirement: Consistent handoff messaging

The system SHALL use localized, consistent handoff phrasing that confirms redirection and expected follow-up.

#### Scenario: Handoff message content

- **WHEN** the bot cannot help and escalates
- **THEN** the user receives a language-appropriate message equivalent to "I am redirecting you to support; they will answer as soon as possible"
