## ADDED Requirements

### Requirement: User language selection on start

The system SHALL present language choices when a user starts the bot and SHALL require a valid language selection before entering Q&A mode.

#### Scenario: Start command shows language options

- **WHEN** a user sends `/start`
- **THEN** the bot displays exactly four options: Uzbek, Russian, English, and Kazakh

#### Scenario: Unsupported selection is rejected

- **WHEN** a user sends a language value outside the supported four options
- **THEN** the bot asks the user to choose one of the supported language options

### Requirement: Persist and reuse language preference

The system SHALL persist each user's selected language and SHALL localize onboarding and follow-up prompts using that language.

#### Scenario: Language selection is stored

- **WHEN** a user selects a supported language
- **THEN** the bot stores the language preference bound to the user's Telegram ID

#### Scenario: Subsequent prompts use selected language

- **WHEN** a returning user sends any message after selecting a language
- **THEN** the bot responds with system prompts in the stored language

### Requirement: Transition to question prompt after onboarding

The system SHALL send a localized prompt asking what question the user wants to ask after language is selected.

#### Scenario: Post-selection prompt is sent

- **WHEN** a user selects one of the four supported languages
- **THEN** the bot sends a localized message equivalent to "What question do you want to ask?"
