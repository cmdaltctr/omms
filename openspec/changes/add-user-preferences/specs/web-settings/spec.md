## ADDED Requirements

### Requirement: The Settings page controls user preferences

The Settings page SHALL show a User preferences card as its own always-visible top-level section (`settings-section-user-preferences`), visible regardless of profile count. It SHALL have a switch for `userPreferences`, number fields for `userPreferencesConfirmSessions` (2 to 10) and `userPreferencesTokenBudget` (100 to 2000), and a choice of `full` or `strip` for `userPreferencesGuard`. Each row SHALL explain its setting in plain words, and the card SHALL link to the Preferences view.

#### Scenario: Single-profile user sees the card

- **WHEN** the store holds fewer than two user profiles and the user opens the Settings page
- **THEN** the User preferences section SHALL still appear in the Settings navigation and render its card

#### Scenario: Change the budget

- **WHEN** the user sets the token budget to 600 and confirms the save
- **THEN** the global config SHALL hold `userPreferencesTokenBudget: 600`
- **AND** the next injection SHALL use a budget of 600 tokens

#### Scenario: A value out of range

- **WHEN** the user types 1 in the confirm-sessions field
- **THEN** the card SHALL refuse to save and SHALL name the accepted range

#### Scenario: Search finds the card

- **WHEN** the user searches the Settings page for "preferences"
- **THEN** the search SHALL list the User preferences card

### Requirement: The User preferences card saves through the safe config flow

The card SHALL save through the existing confirm-before-save dialog and the safe global config writer, with the same access checks as the other cards. It SHALL show the guard's known limits beside the guard choice. The card SHALL state that a project config can turn the feature off but never on.

#### Scenario: Save with confirmation

- **WHEN** the user turns `userPreferences` off and presses Save
- **THEN** the confirm dialog SHALL list the change before it is written

#### Scenario: The guard choice

- **WHEN** the user opens the guard choice
- **THEN** the card SHALL say that reversal cues are English only and that the guard was measured offline
