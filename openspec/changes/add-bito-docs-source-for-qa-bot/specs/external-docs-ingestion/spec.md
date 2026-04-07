## ADDED Requirements

### Requirement: Ingest documentation from configured Git repository

The system SHALL ingest documentation content from a configured Git repository URL and SHALL support the bito-docs repository as the initial source.

#### Scenario: Initial ingestion succeeds

- **WHEN** ingestion is triggered with a valid repository URL
- **THEN** the system fetches repository content and stores parsed documentation records for indexing

#### Scenario: Repository is unreachable

- **WHEN** ingestion is triggered and the repository cannot be reached
- **THEN** the system records the failure and keeps the previous index active

### Requirement: Build searchable documentation index

The system SHALL transform ingested docs into searchable chunks and SHALL maintain an index usable by question-answering retrieval.

#### Scenario: Chunk generation and index write

- **WHEN** new documentation content is ingested
- **THEN** the system creates document chunks and updates the retrieval index metadata

#### Scenario: Index refresh preserves service continuity

- **WHEN** index refresh is in progress
- **THEN** question answering continues using the last successful index until the new index is ready

### Requirement: Track ingestion health and freshness

The system SHALL expose ingestion status with last successful sync time and failure reason when applicable.

#### Scenario: Successful sync metadata

- **WHEN** ingestion completes successfully
- **THEN** the system stores the sync timestamp and source revision details

#### Scenario: Failed sync metadata

- **WHEN** ingestion fails
- **THEN** the system stores error details that can be used for operations and debugging
