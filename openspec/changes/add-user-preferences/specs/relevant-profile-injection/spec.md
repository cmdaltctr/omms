## ADDED Requirements

### Requirement: The profile block does not depend on a memory match

When `injectProfile` is on and the profile selection gives at least one item for a prompt, the prompt's retrieval section SHALL carry the `<user_profile>` block even when memory search returns no memory. The block's framing, its selection and its 25% share of the section SHALL stay as they are. A fully private prompt, or one with per-prompt retrieval off, SHALL still get no section.

#### Scenario: A new repository

- **WHEN** the user sends a prompt in a repository with no saved memories and the profile holds 4 preferences
- **THEN** the prompt's retrieval section SHALL hold the `<user_profile>` block and no memory

#### Scenario: An empty profile and no memory

- **WHEN** no memory matches the prompt and the profile selection gives no item
- **THEN** no retrieval section SHALL be added

#### Scenario: Profile injection off

- **WHEN** `injectProfile` is `false` and no memory matches the prompt
- **THEN** no retrieval section SHALL be added

#### Scenario: A failed search

- **WHEN** the memory search fails or the prompt cannot be embedded
- **THEN** the profile block SHALL use the existing order and the section SHALL hold no memory

### Requirement: A profile-only section draws no recall row

A retrieval section that holds the profile block and no memory SHALL draw no recall row on any host, whatever `visibleRecall` says. It SHALL still reach the model.

#### Scenario: Rows on, no memory

- **WHEN** `visibleRecall` is on and a prompt's section holds only the profile block
- **THEN** no `mode=search` row SHALL be drawn
- **AND** the model SHALL receive the section
