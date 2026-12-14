## ADDED Requirements

### Requirement: Each known model family has a query format and a document format

OMMS SHALL embed text in a text format chosen for the model. A text format SHALL have a name, a query prefix and a document prefix for stored text. OMMS SHALL know at least `none` (no prefixes), `nomic` and `qwen3-instruct`, and SHALL keep a table that maps the names of each known model family to its format.

#### Scenario: The `none` format

- **WHEN** the format in use is `none`
- **THEN** OMMS SHALL embed queries and stored text with no prefix

#### Scenario: Nomic with its format

- **WHEN** the format in use for `Xenova/nomic-embed-text-v1` is `nomic` and a memory is stored
- **THEN** OMMS SHALL embed `search_document: ` followed by the memory text
- **AND** a later search SHALL embed `search_query: ` followed by the query

#### Scenario: Qwen3 with its format

- **WHEN** the format in use for `qwen3-embedding:0.6b` is `qwen3-instruct`
- **THEN** a search query SHALL be embedded after the instruction line and the `Query:` label
- **AND** a stored memory SHALL be embedded with no prefix

### Requirement: Every embedding uses the prefix for its task

Every embedding of memory text, tag text and profile text SHALL use the document prefix of the format in use. Every embedding of a search query SHALL use the query prefix. A text that already starts with the prefix SHALL NOT get it twice. A format SHALL apply only to the model it was resolved for.

#### Scenario: Nomic prefixes never reach another family

- **WHEN** the model is `qwen3-embedding:0.6b` and the user has set no override for it
- **THEN** OMMS SHALL NOT add `search_query: ` or `search_document: ` to any text

#### Scenario: A text that already has the prefix

- **WHEN** the format in use is `nomic` and a query already starts with `search_query: `
- **THEN** OMMS SHALL embed the query unchanged

### Requirement: A model format is applied automatically only when it has been measured

A table entry SHALL be marked automatic or opt-in. The format in use for a model SHALL be the user's override for that model when one is set; otherwise the table entry's format when the entry is automatic; otherwise `none`. An entry SHALL be marked automatic only when the threshold table holds a measured value for that model and format. A model that is not in the table SHALL use `none`, which embeds text exactly as earlier versions did.

#### Scenario: An opt-in entry and no override

- **WHEN** the `nomic` entry is opt-in and the user has set no override for `Xenova/nomic-embed-text-v1`
- **THEN** OMMS SHALL embed with `none`, as earlier versions did

#### Scenario: An unknown model

- **WHEN** the model is `my-local-embedder`, which is not in the table, and no override is set
- **THEN** OMMS SHALL embed with `none`

#### Scenario: An automatic entry without a measurement

- **WHEN** a code change marks an entry automatic and the threshold table has no measured value for that model and format
- **THEN** the test suite SHALL fail

### Requirement: The user can override the text format for one model

The global config SHALL accept `embeddingTextFormats`, a map from a model name to a built-in format name or to an object with a `query` prefix and a `document` prefix. The model name SHALL match without regard to case. An override SHALL apply only while that model is the embedder.

#### Scenario: A custom format for one model

- **WHEN** the global file maps `my-local-embedder` to `{ "query": "query: ", "document": "passage: " }` and that model is the embedder
- **THEN** OMMS SHALL embed queries after `query: ` and stored text after `passage: `

#### Scenario: The override does not follow a model change

- **WHEN** the global file maps `Xenova/nomic-embed-text-v1` to `nomic` and the user switches the embedder to `qwen3-embedding:0.6b`
- **THEN** OMMS SHALL NOT use `nomic` for `qwen3-embedding:0.6b`

### Requirement: The text format override is global-only and validated

`embeddingTextFormats` SHALL be global-only: a project file that sets it SHALL be ignored with a log line. The general settings save SHALL refuse it; only the Embedding card and a hand edit SHALL change it. An unknown format name or a value of the wrong shape SHALL fail validation with the setting's name and the accepted values.

#### Scenario: A project file sets the map

- **WHEN** a project file sets `embeddingTextFormats`
- **THEN** OMMS SHALL ignore it, log that the setting is global-only, and use the global value

#### Scenario: An unknown format name

- **WHEN** the global file maps a model to `nomic-v9`
- **THEN** validation SHALL refuse the value and name `embeddingTextFormats` and the accepted format names

### Requirement: The old prefix switch keeps stored vectors valid

`embeddingUseTaskPrefixes` SHALL be deprecated and global-only. A global value of `true` SHALL act as the override `nomic` for the configured model, and OMMS SHALL record a config notice that names `embeddingTextFormats`. A global value of `false` SHALL act as the override `none`. An `embeddingTextFormats` entry for the configured model SHALL win over the old switch. A project file that sets `embeddingUseTaskPrefixes` SHALL be ignored with the global-only log line.

#### Scenario: The switch was on before the upgrade

- **WHEN** the global file has `"embeddingUseTaskPrefixes": true` and the model is `qwen3-embedding:0.6b`
- **THEN** OMMS SHALL keep embedding with the Nomic prefixes, as before the upgrade
- **AND** OMMS SHALL show a config notice that names `embeddingTextFormats`

#### Scenario: A project file turned the switch on

- **WHEN** a project file sets `"embeddingUseTaskPrefixes": true` and the global file does not set it
- **THEN** OMMS SHALL ignore the project value and log that the setting is global-only

### Requirement: The text format is the same on every host

OpenCode V2, Pi, Claude Code and Antigravity SHALL embed with the same resolved text format, because they share one embedding service and one store. A change of the format setting SHALL reach every host at its next embed without a restart, as a change of the model does.

#### Scenario: Two hosts on one store

- **WHEN** the global file maps `Xenova/nomic-embed-text-v1` to `nomic` and both Pi and Claude Code capture into the same store
- **THEN** both SHALL store vectors with the `search_document: ` prefix

### Requirement: A store with no recorded format is read by the old switch

A memory shard or profile store from an earlier version records no text format. OMMS SHALL read it as `nomic` when the global `embeddingUseTaskPrefixes` is `true`, and `none` otherwise. On writable active-space stores whose model and size match, OMMS SHALL record that inferred format as a best-effort write so an upgrade forces no re-embed and locks do not fail detection.

#### Scenario: Upgrade with no recorded format

- **WHEN** a shard from an earlier version records the configured model and size and no format, and the global file does not set `embeddingUseTaskPrefixes`
- **THEN** OMMS SHALL read it as format `none`, SHALL NOT report a re-embed, and SHALL record `none` for the shard

#### Scenario: Upgrade with the old switch on

- **WHEN** a shard from an earlier version records no format and the global file has `"embeddingUseTaskPrefixes": true`
- **THEN** OMMS SHALL read it as format `nomic`

#### Scenario: Store is locked during passive detection

- **WHEN** the staleness check reads a legacy shard while a migration is running or the store is locked
- **THEN** OMMS SHALL skip writing the inferred format marker and SHALL NOT fail the detection call

### Requirement: Profile vectors record their embedder

The profile store SHALL record the embedding model, vector size and document format that made its profile item vectors. It SHALL record the new values only after all its items have new vectors.

#### Scenario: A new profile store

- **WHEN** OMMS writes the first profile item vector into a new profile store
- **THEN** the store SHALL record the model, the vector size and the document format in use

### Requirement: The re-embed also makes profile vectors again

A re-embed SHALL make every profile item vector again from the item's description with the document prefix of the format in use, after the memory shards. A profile store whose model, size or format differs from the configured embedder SHALL be re-embedded even when every memory shard is up to date. Profile change history SHALL keep the vectors it was saved with.

#### Scenario: Profile vectors follow the change

- **WHEN** the user applies the format `nomic` for the built-in model and the re-embed completes
- **THEN** every profile item's vectors SHALL be made again from its description with the `search_document: ` prefix
- **AND** the profile store SHALL record format `nomic`

#### Scenario: The profile step fails

- **WHEN** the embedder fails while profile vectors are being made again
- **THEN** the profile store SHALL keep its old record, and profiles not yet done SHALL keep their old vectors
- **AND** a retry SHALL find the profile store out of date again

#### Scenario: Only the profile store is out of date

- **WHEN** every memory shard matches the configured embedder and document format, and only the profile store records another model or format
- **THEN** the staleness check SHALL report that a migration is needed
- **AND** running a re-embed SHALL update the profile store without requiring any stale memory shard
- **AND** running a fresh start SHALL clear the stale profile state so the staleness check clears afterwards

## MODIFIED Requirements

### Requirement: Stored vectors must match the embedder model and size

OMMS SHALL treat a project's stored vectors as out of date when their recorded model name, vector size or document format differs from the configured embedder and its resolved format. A change of the query prefix alone SHALL NOT make stored vectors out of date. It SHALL report such projects as needing a re-embed. The same check SHALL cover the profile store.

#### Scenario: Same size, different model

- **WHEN** vectors were made by `qwen3-embedding:0.6b` at 1024 dimensions and the embedder becomes another 1024-dimension model
- **THEN** OMMS SHALL report that a re-embed is needed

#### Scenario: Same model, different document format

- **WHEN** a shard records `Xenova/nomic-embed-text-v1`, 768 dimensions and format `none`, and the user sets the override `nomic` for that model
- **THEN** OMMS SHALL report that a re-embed is needed

#### Scenario: Query format change only

- **WHEN** a shard records `qwen3-embedding:0.6b` with format `none` and the user sets the override `qwen3-instruct` for that model
- **THEN** OMMS SHALL NOT report a re-embed, because the document prefix of both formats is empty

#### Scenario: A profile store made by another model

- **WHEN** the profile store records `qwen3-embedding:0.6b` and the embedder becomes `Xenova/nomic-embed-text-v1`
- **THEN** OMMS SHALL report that the profile vectors need a re-embed

#### Scenario: A project override of the model

- **WHEN** a project file sets `embeddingModel` to another model and that project writes into its project shard
- **THEN** the shard SHALL record that model and that model's resolved format
- **AND** the global check SHALL report the shard as needing a re-embed, as it does for any model difference

### Requirement: A saved embedder change re-embeds every memory

Applying a new embedder or a new document format SHALL save it to the global config and start one re-embed of every stored memory from its saved text. Only one re-embed SHALL run at a time. Progress SHALL be readable while it runs. When a re-embed fails, projects already done SHALL keep their new vectors, and a retry SHALL re-embed only the projects still out of date. Captures that arrive during the run SHALL be embedded with the new embedder and format.

#### Scenario: Applying a change

- **WHEN** the user applies a tested embedder and confirms
- **THEN** the global config SHALL hold the new embedder
- **AND** a re-embed SHALL start and report progress until it completes

#### Scenario: The server stops midway

- **WHEN** the embedding server stops after some projects are done
- **THEN** the run SHALL end as failed with the reason
- **AND** a retry SHALL re-embed only the projects still out of date

#### Scenario: Applying a new document format

- **WHEN** the user applies the format `nomic` for the built-in model and confirms
- **THEN** the global file SHALL map the model to `nomic`
- **AND** a re-embed SHALL start for every shard that records another document format
