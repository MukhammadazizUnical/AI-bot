## ADDED Requirements

### Requirement: Start flow must present four supported languages

The system SHALL present four language options on `/start`: Uzbek, Russian, English, and Kazakh.

#### Scenario: User starts bot

- **WHEN** a user sends `/start`
- **THEN** the bot responds with exactly four language options (Uzbek, Russian, English, Kazakh)

#### Scenario: Unsupported language selection

- **WHEN** a user sends a language value outside the supported four options
- **THEN** the bot asks the user to select one of the supported languages

### Requirement: Persist user language for future messages

The system SHALL store each user's language preference and SHALL use it for subsequent prompts and fallback messages.

#### Scenario: Language selection persisted

- **WHEN** a user chooses a supported language
- **THEN** the system stores that language against the user's Telegram identifier

#### Scenario: Returning user prompt localization

- **WHEN** a previously configured user sends a new message
- **THEN** bot system prompts are returned in the stored language

### Requirement: Redirect user to support when bot cannot help

The system SHALL provide localized support-handoff messaging when it cannot answer and SHALL inform the user that support will answer as soon as possible.

#### Scenario: Low-confidence answer path

- **WHEN** question answerability is below configured confidence threshold
- **THEN** bot sends localized message equivalent to "I redirect you to support; they answer as soon as possible"

#### Scenario: Out-of-scope question path

- **WHEN** user asks a question not covered by available documentation
- **THEN** bot sends localized support-handoff message instead of generating unsupported content
