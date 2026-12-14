## MODIFIED Requirements

### Requirement: A copy keeps the source unchanged

A copy SHALL add the selected memories to the target with their text, tags, type, creation and update times, pin state, metadata, project tag and display fields (display name, user name, user email, project path, project name and git repository URL) unchanged. A copy SHALL NOT change the source. The copy SHALL reuse the stored vectors when both spaces use the same embedding model, dimensions and text format, and SHALL embed again otherwise.

#### Scenario: Copy keeps the fields

- **WHEN** the user copies a pinned memory created on 2026-10-05
- **THEN** the target SHALL hold that memory, pinned, with the creation time 2026-10-05
- **AND** the source SHALL still hold it

#### Scenario: Copy keeps the display fields

- **WHEN** the user copies or moves a memory that has a project name, project path and git repository URL
- **THEN** the target memory SHALL hold the same display name, user name, user email, project path, project name and git repository URL

#### Scenario: Copy fails part-way

- **WHEN** a write to the target fails
- **THEN** OMMS SHALL leave no partial batch in the target and SHALL report the failure

#### Scenario: Copy between spaces with different text formats

- **WHEN** the source space records `Xenova/nomic-embed-text-v1` at 768 dimensions with format `none` and the target records the same model and size with format `nomic`
- **THEN** the copy SHALL embed each memory again with the target's format
- **AND** it SHALL NOT reuse the source vectors

#### Scenario: A space with no recorded format

- **WHEN** a space records no text format
- **THEN** the copy SHALL read its format by the rule for a linked space with no recorded format
