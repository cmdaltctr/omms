## ADDED Requirements

### Requirement: Capture attempts record the capture model's token usage

Each capture attempt record SHALL carry four token fields: `inputTokens`, `outputTokens`, `cacheReadTokens`, and `cacheWriteTokens`. Each SHALL hold the count the capture model reported for that attempt, summed over every model call the attempt made. A count the extraction path cannot observe SHALL be null. The fields SHALL be present in the log record and in the stored record. Records stored before this change SHALL keep null in all four fields.

#### Scenario: External API capture

- **WHEN** an external API capture call reports 1,200 input tokens and 180 output tokens
- **THEN** the attempt record SHALL hold `inputTokens` 1200 and `outputTokens` 180

#### Scenario: Claude Code and Antigravity

- **WHEN** a Claude Code or Antigravity turn is captured through the external API
- **THEN** its record SHALL carry the token fields the external API reported

#### Scenario: Pi host model

- **WHEN** a Pi capture uses the Pi host model and the reply reports usage
- **THEN** the attempt record SHALL hold the reported input, output, cache read, and cache write tokens

#### Scenario: Usage not reported

- **WHEN** the capture model's reply carries no usage
- **THEN** all four token fields SHALL be null
- **AND** the capture outcome SHALL be unchanged

#### Scenario: A failed call with no usage

- **WHEN** a capture call returns an HTTP error with no usage
- **THEN** the token fields SHALL be null and the failure reason SHALL still be recorded

### Requirement: Token usage never changes a capture

Reading or storing token usage SHALL NOT change a capture's outcome, retry behaviour, or the memory it saves. A malformed usage value SHALL be stored as null.

#### Scenario: A non-numeric usage value

- **WHEN** a reply reports `input_tokens` as a string
- **THEN** `inputTokens` SHALL be null
- **AND** the capture SHALL complete as it would without usage

### Requirement: The diagnostics report totals capture tokens

The stored capture attempt query SHALL return, for the chosen time range and host, the sum of each token field grouped by host, provider, and model, and the number of attempts that reported usage. Null values SHALL NOT count as zero in that number.

#### Scenario: Totals for one model

- **WHEN** 10 attempts used model `glm-5.3` in the last 7 days and 8 of them reported usage
- **THEN** the query SHALL return the token sums of those 8 attempts
- **AND** it SHALL report that 8 of 10 attempts reported usage
