## ADDED Requirements

### Requirement: The threshold default follows the model and its text format

When no config file sets `similarityThreshold`, the default SHALL be the measured value for the active model and its resolved text format. With no value for that pair, it SHALL be the measured value for the same model with `none`, and 0.6 when that is not measured either. This rule SHALL replace the model-only default in the memory limits table. The table SHALL keep `qwen3-embedding:0.6b` and its aliases with `none` at 0.5.

#### Scenario: The measured model with no format

- **WHEN** a config does not set `similarityThreshold`, the embedding model is `qwen3-embedding:0.6b`, and the text format in use is `none`
- **THEN** search SHALL use 0.5

#### Scenario: The default model with no format

- **WHEN** a config does not set `similarityThreshold`, the embedding model is `Xenova/nomic-embed-text-v1`, and the text format in use is `none`
- **THEN** search SHALL use 0.6

#### Scenario: A format with no measurement, measured model

- **WHEN** a config does not set `similarityThreshold`, the embedding model is `qwen3-embedding:0.6b`, the text format in use is `qwen3-instruct`, and the table holds no value for that pair
- **THEN** search SHALL use 0.5, the measured value for that model with `none`

#### Scenario: A format with no measurement, unmeasured model

- **WHEN** a config does not set `similarityThreshold`, the embedding model is `Xenova/nomic-embed-text-v1`, the text format in use is `nomic`, and the table holds no value for that pair
- **THEN** search SHALL use 0.6

#### Scenario: A value in the file

- **WHEN** a config sets `similarityThreshold` to 0.55 and the text format changes
- **THEN** search SHALL keep using 0.55
- **AND** OMMS SHALL NOT rewrite the file

### Requirement: A threshold value ships only with its measurement

A pair of model and text format SHALL be added to the threshold table only together with the experiment that measured it, named beside the value in the code and in the configuration guide. A value SHALL NOT be added for a pair whose measurement did not pass its pre-set pick rule.

#### Scenario: Adding a measured pair

- **WHEN** an experiment measures `Xenova/nomic-embed-text-v1` with `nomic` and its pick rule passes
- **THEN** the table row for that pair SHALL name that experiment
- **AND** the configuration guide SHALL state the value and the experiment

#### Scenario: A failed measurement

- **WHEN** the pick rule fails for a pair
- **THEN** the table SHALL NOT gain a row for that pair
