# Spec Delta

## ADDED Requirements

### Requirement: Pi registers its host profile model and respects auto-capture settings

At startup, the Pi extension SHALL call `registerHostProfileModel()` so shared dedup, conflict detection, description generation, and category cleanup can use Pi's model. When `autoCaptureEnabled` is `false`, Pi SHALL skip `recordPiPrompt` and `learnPiProfile`, and profile passes SHALL receive a shallow `{ ...CONFIG }` snapshot.

#### Scenario: Pi profile cleanup without an external API key

- **WHEN** Pi runs with no external API key and shared profile cleanup needs a host model
- **THEN** `getRegisteredHostProfileModel()` SHALL return Pi's registered host profile model instead of `null`

#### Scenario: Auto-capture disabled in Pi

- **WHEN** `autoCaptureEnabled` is `false` and a Pi turn settles
- **THEN** Pi SHALL NOT record prompts or run profile learning

### Requirement: Pi capture calls enforce timeouts and propagate retry status

Pi model capture calls SHALL enforce the same 90-second timeout as OpenCode, populate `httpStatus` and `retryAfterMs` on failures for retry backoff, report external backfill models as `${memoryProvider}/${memoryModel}`, and route default model resolution through `live-model-choice.ts`.

#### Scenario: Hanging Pi model call

- **WHEN** a Pi model capture call does not respond within 90 seconds
- **THEN** the call SHALL abort and release `captureState.running` with timeout diagnostics
