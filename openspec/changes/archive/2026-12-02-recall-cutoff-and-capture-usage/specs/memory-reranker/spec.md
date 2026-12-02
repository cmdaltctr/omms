## ADDED Requirements

### Requirement: The reranker score cutoff is an optional global setting

OMMS SHALL read an optional setting `rerankerMinScore` from the global `~/.config/omms/omms.jsonc`. It SHALL accept any finite number and SHALL be unset by default. A project file SHALL NOT set or override it. An invalid value SHALL fail validation with the setting name and its accepted values, and SHALL NOT include the value in the message.

#### Scenario: A project tries to set the cutoff

- **WHEN** a project file at `<project>/.opencode/omms.jsonc` sets `rerankerMinScore`
- **THEN** OMMS SHALL ignore that value

#### Scenario: An invalid cutoff

- **WHEN** the global file sets `rerankerMinScore` to `"high"`
- **THEN** validation SHALL refuse it and name `rerankerMinScore`

### Requirement: Reranked search can drop candidates below a score cutoff

When `rerankerMinScore` is set and the reranker returns scores, a memory search SHALL drop every candidate whose reranker score is below `rerankerMinScore` before it takes the first `maxMemories`. The search MAY then return no memories. The cutoff SHALL apply to every search that uses the reranker, on every host, and SHALL NOT need a host setting.

#### Scenario: No cutoff set

- **WHEN** `rerankerMinScore` is unset and the reranker is on
- **THEN** search SHALL return the same results as before this change

#### Scenario: Weak matches only

- **WHEN** `rerankerMinScore` is 0.3 and every candidate's reranker score is below 0.3
- **THEN** prompt recall SHALL inject no memories for that prompt

#### Scenario: Some candidates pass

- **WHEN** `rerankerMinScore` is 0.3, `maxMemories` is 6, and 4 candidates score 0.3 or more
- **THEN** search SHALL return those 4 in reranker order

### Requirement: The cutoff never applies to the fallback result

When the reranker fails, search SHALL return the similarity-threshold result exactly as it does without a cutoff. `rerankerMinScore` SHALL NOT be compared with similarity scores.

#### Scenario: Reranker server down with a cutoff set

- **WHEN** `rerankerMinScore` is 0.3 and the reranker server cannot be reached
- **THEN** search SHALL return the candidates at or above `similarityThreshold`, up to `maxMemories`

### Requirement: Dropped candidates are logged as counts only

When the cutoff drops at least one candidate, OMMS SHALL write one metadata record with the number of candidates scored, the number kept, and the cutoff value. It SHALL NOT log the query, memory text, or individual scores.

#### Scenario: Reading the log after a cutoff

- **WHEN** the cutoff drops 12 of 15 scored candidates
- **THEN** the log SHALL hold one record with 15 scored, 3 kept, and the cutoff value
- **AND** it SHALL NOT hold the query or any memory text

### Requirement: OMMS can suggest a cutoff for the chosen reranker

OMMS SHALL offer a cutoff suggestion that sends a fixed calibration set to the chosen reranker server and model. The set SHALL hold at least 6 queries about coding-project memory. Each query SHALL have one matching document and at least 3 non-matching documents, at least one of them a same-topic near miss. The set SHALL contain no user memory or prompt text.

#### Scenario: What the server receives

- **WHEN** OMMS runs the cutoff suggestion
- **THEN** the server SHALL receive only the fixed calibration queries and documents

### Requirement: The cutoff suggestion is computed from the reranker's own scores

From the returned scores, OMMS SHALL report the lowest matching score, the highest non-matching score, and a suggested cutoff halfway between them, rounded to 2 decimal places. When the lowest matching score is not above the highest non-matching score, OMMS SHALL report that this reranker does not separate the samples and SHALL suggest no value.

#### Scenario: A reranker that separates the samples

- **WHEN** the lowest matching score is 0.62 and the highest non-matching score is 0.18
- **THEN** OMMS SHALL suggest 0.40
- **AND** it SHALL show both scores

#### Scenario: A reranker on a different scale

- **WHEN** the lowest matching score is 4.1 and the highest non-matching score is -2.3
- **THEN** OMMS SHALL suggest 0.90

#### Scenario: Scores that overlap

- **WHEN** the lowest matching score is 0.30 and the highest non-matching score is 0.41
- **THEN** OMMS SHALL suggest no value
- **AND** it SHALL say that the cutoff is best left empty for this reranker

#### Scenario: Server failure

- **WHEN** the reranker server cannot be reached during the suggestion
- **THEN** OMMS SHALL report the failure in plain words and SHALL change no setting

### Requirement: An agent can run the cutoff suggestion from the command line

The command `om-memory-system reranker suggest-cutoff` SHALL run the cutoff suggestion against the saved global reranker settings and SHALL print the two scores and the suggested value. With `--save`, it SHALL write the suggested value to `rerankerMinScore` in the global config. It SHALL change no setting without `--save`, and SHALL never save when no value is suggested. It SHALL exit with a non-zero code when the reranker is not configured or the server fails.

#### Scenario: An agent sets up the cutoff

- **WHEN** an agent runs `om-memory-system reranker suggest-cutoff --save` and the suggestion is 0.40
- **THEN** the global file SHALL contain `"rerankerMinScore": 0.4`
- **AND** the command SHALL print the scores and the saved value

#### Scenario: No reranker configured

- **WHEN** the command runs with no reranker URL or model saved
- **THEN** it SHALL exit with a non-zero code and a message naming the missing setting
