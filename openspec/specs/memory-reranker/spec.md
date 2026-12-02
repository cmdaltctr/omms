# memory-reranker Specification

## Purpose

Defines the opt-in second stage of memory search. When the user turns it on, an external reranker server reorders the best candidates by relevance. The stage is off by default, never blocks search when the server fails, and sends memory text only to the server the user chose.

## Requirements

### Requirement: The reranker is opt-in and off by default

OMMS SHALL read these settings from the global `~/.config/omms/omms.jsonc`:

| Setting             | Default | Accepted values                                       |
| ------------------- | ------- | ----------------------------------------------------- |
| `rerankerEnabled`   | false   | Boolean                                               |
| `rerankerApiUrl`    | unset   | An `http://` or `https://` URL                        |
| `rerankerModel`     | unset   | A non-empty string                                    |
| `rerankerApiKey`    | unset   | An `env://NAME` or `file://path` secret reference     |
| `rerankerTimeoutMs` | 4000    | Integers from 500 to 30000 inclusive, in milliseconds |

A project file SHALL NOT set or override any of these five settings, because they decide where memory text is sent. The reranker SHALL run only when `rerankerEnabled` is true and both `rerankerApiUrl` and `rerankerModel` are set. An invalid value SHALL fail validation with the setting name and its accepted values, and SHALL NOT include the value in the message.

#### Scenario: Fresh install

- **WHEN** no reranker setting is present
- **THEN** memory search SHALL behave exactly as it did before this change
- **AND** OMMS SHALL make no call to any reranker server

#### Scenario: Switch on without a server

- **WHEN** `rerankerEnabled` is true and `rerankerApiUrl` is unset
- **THEN** OMMS SHALL treat the reranker as off
- **AND** it SHALL log one metadata record with the code `reranker_not_configured`

#### Scenario: A project tries to set the URL

- **WHEN** a project file at `<project>/.opencode/omms.jsonc` sets `rerankerApiUrl`
- **THEN** OMMS SHALL ignore that value
- **AND** the global value SHALL stay in force

#### Scenario: A plain-text key

- **WHEN** the file sets `rerankerApiKey` to a value that is not an `env://` or `file://` reference
- **THEN** validation SHALL refuse it

### Requirement: Memory search can reorder candidates with a reranker

When the reranker is on, a memory search SHALL:

1. Score memories as it does today and take the 50 best by that score, with no similarity threshold applied.
2. Send the query and the text of those candidates to `<rerankerApiUrl>/rerank` as a JSON `POST` with `model`, `query`, `documents`, and `top_n` equal to the number of documents. Each document SHALL be cut to 4,000 characters.
3. Order the candidates by the returned `relevance_score`, highest first, with ties broken by memory id.
4. Return the first `maxMemories` of them.

The search SHALL send the key as a bearer token when `rerankerApiKey` is set. The same steps SHALL apply to prompt retrieval and to manual memory search, because both use the shared search. Session-memory lists SHALL NOT change.

#### Scenario: Reranker lifts a memory above the threshold

- **WHEN** the reranker is on and the best candidate scores 0.42 on similarity with a reranker score of 0.9
- **THEN** that memory SHALL be returned even though 0.42 is below `similarityThreshold`

#### Scenario: Result count

- **WHEN** `maxMemories` is 6 and the reranker returns scores for 50 candidates
- **THEN** search SHALL return the 6 with the highest reranker scores

#### Scenario: Every host

- **WHEN** the reranker is on
- **THEN** OpenCode V2, Pi, and Claude Code SHALL each use it for prompt retrieval
- **AND** no host SHALL need its own setting

### Requirement: A reranker failure never blocks search

OMMS SHALL give the reranker call `rerankerTimeoutMs` milliseconds (default 4000). If the server is unreachable, the call exceeds that time, the HTTP status is not a success, or the reply is invalid, search SHALL return the result it would return with the reranker off, using `similarityThreshold`. A reply is valid only when it has one entry for each document, each `index` is an integer inside the document range and appears once, and each `relevance_score` is a finite number. Partial reranking SHALL NOT be used.

Each failure SHALL log one metadata record with a code and the elapsed time. It SHALL NOT log the query, any document text, or the key. Error messages SHALL redact the key.

#### Scenario: Server down

- **WHEN** the reranker is on and the server refuses the connection
- **THEN** search SHALL return the threshold result
- **AND** the log SHALL hold `reranker_unreachable` and no memory text

#### Scenario: Slow server

- **WHEN** the timeout is the default 4000 and the server takes 5 seconds to answer
- **THEN** search SHALL return the threshold result after about 4 seconds

#### Scenario: Longer timeout

- **WHEN** `rerankerTimeoutMs` is 6000 and the server answers in 3 seconds
- **THEN** search SHALL use the reranked order

#### Scenario: Invalid timeout

- **WHEN** the file sets `rerankerTimeoutMs` to 499, 30001, 2000.5, `null`, or a string
- **THEN** validation SHALL refuse it with the setting name and accepted range

#### Scenario: Short reply

- **WHEN** the server returns scores for 49 of 50 documents
- **THEN** search SHALL return the threshold result
- **AND** the log SHALL hold `reranker_invalid_reply`

### Requirement: The reranker sends memory text only to the chosen server

OMMS SHALL send the query and candidate memory text only to `rerankerApiUrl`. It SHALL NOT bundle, download, or start a reranker model or server. The documentation SHALL state that the prompt and candidate memories leave the process, SHALL recommend a server on the same machine, and SHALL show how to run one.

#### Scenario: Reading the log

- **WHEN** the reranker is on and a search completes
- **THEN** the log SHALL hold at most the candidate count, the elapsed time, and a code
- **AND** it SHALL NOT hold the query or any memory text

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
