## ADDED Requirements

### Requirement: A linked space with another text format is skipped

A memory search SHALL skip a linked space, with a re-embed warning naming it, when its document text format differs from the current resolved format. A space with no recorded format SHALL be read as `nomic` when global `embeddingUseTaskPrefixes` is `true`, and `none` otherwise, without writing a format marker to that linked space. This check SHALL run with the model and dimension checks.

#### Scenario: Linked space with another text format

- **WHEN** a linked space records `Xenova/nomic-embed-text-v1`, 768 dimensions and format `none`, and the current settings resolve that model to `nomic`
- **THEN** the search SHALL skip it and SHALL warn that it needs a re-embed

#### Scenario: Linked space with no recorded format

- **WHEN** a linked space records the current model and dimensions and no format, the global file does not set `embeddingUseTaskPrefixes`, and the current format is `none`
- **THEN** the search SHALL read it
- **AND** OMMS SHALL NOT write a format marker to the linked space's shard files
