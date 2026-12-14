## ADDED Requirements

### Requirement: The Embedding card shows the text format

The Embedding card SHALL show a **Text format** row with the name of the format in use and where it comes from: the model table, the user's override, or the old prefix switch. When the old prefix switch is in use, the row SHALL say that it is deprecated and name `embeddingTextFormats`. Custom prefixes SHALL be shown as text and SHALL be changed only in the config file. The row SHALL be translated into English, Chinese and Arabic; format names and config identifiers SHALL stay literal.

#### Scenario: The default model with no override

- **WHEN** the embedder is `Xenova/nomic-embed-text-v1`, its table entry is opt-in, and no override is set
- **THEN** the row SHALL show `none` from the model table
- **AND** it SHALL say that the model's recommended format is `nomic`

#### Scenario: The old switch is on

- **WHEN** the global file has `"embeddingUseTaskPrefixes": true`
- **THEN** the row SHALL show `nomic` from the old prefix switch and say that the switch is deprecated

### Requirement: The Embedding card offers the recommended format as an opt-in

When the model's table format differs from the format in use, the unlocked Embedding card SHALL offer **Use the recommended format**. Choosing it SHALL set the candidate format, and **Apply** SHALL stay disabled until **Test** passes for that candidate and format. Applying SHALL merge the model's format into global `embeddingTextFormats` without dropping other models' entries, and SHALL start a re-embed only when stored vectors are out of date. Cancel SHALL discard the choice.

#### Scenario: Cancelling the choice

- **WHEN** the user chooses **Use the recommended format** and then presses **Cancel**
- **THEN** the global file SHALL NOT change

#### Scenario: Applying keeps other models' overrides

- **WHEN** the global file already maps `qwen3-embedding:0.6b` to `qwen3-instruct` and the user applies **Use the recommended format** for `Xenova/nomic-embed-text-v1`
- **THEN** the global file SHALL map both `qwen3-embedding:0.6b` to `qwen3-instruct` and `Xenova/nomic-embed-text-v1` to `nomic`

### Requirement: The format confirm dialog says what will change

The confirm dialog for a format change SHALL say that stored memories and profile vectors will be re-embedded, with the memory count, when the document format changes. It SHALL say that no re-embed is needed when only the query format changes. In both cases it SHALL say that search results and the similarity threshold default can change.

#### Scenario: Opting into the Nomic format

- **WHEN** the embedder is `Xenova/nomic-embed-text-v1` with format `none`, 3,530 memories are stored, and the user chooses **Use the recommended format**, tests, and presses **Apply**
- **THEN** the confirm dialog SHALL state that 3,530 memories and the profile vectors will be re-embedded
- **AND** on confirm the global file SHALL map `Xenova/nomic-embed-text-v1` to `nomic` and the card SHALL show re-embed progress

#### Scenario: Opting into the Qwen3 instruction

- **WHEN** the embedder is `qwen3-embedding:0.6b` with format `none` and the user applies **Use the recommended format**
- **THEN** the confirm dialog SHALL state that no re-embed is needed
- **AND** the global file SHALL map `qwen3-embedding:0.6b` to `qwen3-instruct`
- **AND** no re-embed SHALL start and the re-embed status SHALL stay idle

### Requirement: The threshold row names the text format

The `similarityThreshold` row of the Memory limits card SHALL show the default for the current embedder and its text format. When the threshold table holds no measured value for that pair, the row SHALL say that the default is not measured for this format and which value it uses instead.

#### Scenario: An unmeasured format

- **WHEN** the embedder is `qwen3-embedding:0.6b`, the format in use is `qwen3-instruct`, the table has no value for that pair, and the file has no `similarityThreshold`
- **THEN** the row SHALL show a default of 0.5
- **AND** it SHALL say that 0.5 was measured without a text format
