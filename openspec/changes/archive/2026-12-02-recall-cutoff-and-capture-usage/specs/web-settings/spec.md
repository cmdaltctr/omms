## MODIFIED Requirements

### Requirement: The Memory page configures the opt-in reranker

The Memory page SHALL show a **Reranker** card below Memory limits. The card SHALL contain a switch labelled **Use a reranker**, off by default, and five fields: **Server URL** (`rerankerApiUrl`), **Model** (`rerankerModel`), **Key** (`rerankerApiKey`, optional, entered through the shared key-entry control), **Timeout** (`rerankerTimeoutMs`, in milliseconds, default 4000, from 500 to 30000), and **Minimum score** (`rerankerMinScore`, optional). The card SHALL say what the reranker does, that it sends the prompt and candidate memory text to the server URL, and that a server on the same machine is recommended. When the URL host is not a loopback address, the card SHALL show a visible notice that memory text leaves this machine.

The switch SHALL NOT be savable as on while the URL or model is blank. The card SHALL offer **Test**, **Save**, and **Cancel**. Test SHALL use the values in the form and report success or a failure in plain words, never prompt or memory text. Save SHALL use the existing Settings authentication, origin, JSON request, validation, conflict, and legacy-file rules, and SHALL change only the six reranker keys in the global config. The card SHALL say that a project file cannot change these settings.

#### Scenario: Reading the default state

- **WHEN** the user opens the Reranker card with no saved reranker settings
- **THEN** the switch SHALL be off
- **AND** the URL, model, key, and minimum score fields SHALL be empty
- **AND** the card SHALL state that search is unchanged while the switch is off

#### Scenario: Turning it on without a server

- **WHEN** the user turns the switch on and leaves the URL blank
- **THEN** the card SHALL show a validation message
- **AND** Save SHALL be disabled

#### Scenario: Testing a server

- **WHEN** the user enters a URL and model and selects Test
- **THEN** the card SHALL send two sample documents to the server
- **AND** it SHALL show success only when the reply orders them correctly
- **AND** it SHALL show a plain sentence for the failure otherwise

#### Scenario: Remote server notice

- **WHEN** the user enters `https://rerank.example.com/v1`
- **THEN** the card SHALL show that memory text leaves this machine

#### Scenario: A key typed in plain text

- **WHEN** the user chooses Key file or Environment variable and enters a value that is not a valid name or path
- **THEN** the card SHALL refuse it and Save SHALL be disabled

#### Scenario: Timeout outside the range

- **WHEN** the user enters 100, 40000, 2500.5, or a blank value for **Timeout**
- **THEN** the field SHALL show a validation message
- **AND** Save SHALL be disabled

#### Scenario: Raising the timeout

- **WHEN** the user enters 6000 for **Timeout** and saves
- **THEN** the global file SHALL contain `"rerankerTimeoutMs": 6000`

#### Scenario: Setting a minimum score

- **WHEN** the user enters 0.3 for **Minimum score** and saves
- **THEN** the global file SHALL contain `"rerankerMinScore": 0.3`
- **AND** the card SHALL say that recall may then inject no memories for a prompt

#### Scenario: Clearing the minimum score

- **WHEN** the user clears **Minimum score** and saves
- **THEN** the global file SHALL no longer contain `rerankerMinScore`

#### Scenario: Suggesting a minimum score

- **WHEN** the user has entered a URL and model and selects **Suggest**
- **THEN** the card SHALL run the cutoff suggestion with the values in the form
- **AND** it SHALL show the lowest matching score, the highest non-matching score, and the suggested value
- **AND** a **Use this value** button SHALL fill **Minimum score** without saving

#### Scenario: No value can be suggested

- **WHEN** the suggestion reports that the reranker does not separate the samples
- **THEN** the card SHALL say so and SHALL offer no **Use this value** button

#### Scenario: A minimum score that is not a number

- **WHEN** the user enters `high` for **Minimum score**
- **THEN** the field SHALL show a validation message
- **AND** Save SHALL be disabled

## ADDED Requirements

### Requirement: Capture diagnostics show token totals

The capture diagnostics section SHALL show, for the chosen time range and host, a table of capture token totals by host and model: input, output, cache read, and cache write tokens, and how many attempts reported usage out of the total. It SHALL show tokens only, with no price. When no attempt in the range reported usage, it SHALL say that the capture model reported no token usage.

#### Scenario: Reading token totals

- **WHEN** the user opens capture diagnostics with the last 7 days selected and Pi attempts reported usage
- **THEN** the section SHALL show Pi's model with its token totals
- **AND** it SHALL show how many of its attempts reported usage

#### Scenario: No usage reported

- **WHEN** no attempt in the range reported usage
- **THEN** the section SHALL say that the capture model reported no token usage
