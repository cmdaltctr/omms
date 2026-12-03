# Spec Delta

## MODIFIED Requirements

### Requirement: The Ideas section explains itself

The **Ideas** section SHALL have its own heading and anchor (`skills-section-ideas`). It SHALL remain inside the existing six section chips without adding a seventh chip. It SHALL show **From profile workflows** (available whenever an active profile exists, even when recording is off) and **From recorded turns** (which says that recorded-turn ideas need recording on and links to the Recording section in place of **Find new skill ideas** when recording is off).

#### Scenario: Ideas with recording off

- **WHEN** recording is off and the reader selects the **Ideas** chip
- **THEN** the section SHALL explain that ideas need recorded turns and link to **Recording**

#### Scenario: Ideas with recording off and a validated workflow

- **WHEN** recording is off, the active profile holds a validated workflow, and the reader selects the **Ideas** chip
- **THEN** the **From profile workflows** subsection SHALL list the workflow with **Promote to loop skill**
- **AND** the **From recorded turns** subsection SHALL explain that ideas need recorded turns and link to **Recording**

## ADDED Requirements

### Requirement: Skills Ideas lists promotable profile workflows

The **From profile workflows** subsection in Skills -> Ideas SHALL load ranked workflows from `GET /api/skills/workflows` and render them with the shared paged list (default page size 5, sort menu, and footer). Each row SHALL show description, step count, frequency, confidence, readiness score, matched skills, status in words, and **Promote to loop skill** (or a waiting proposal link when one already exists).

#### Scenario: Promotable workflow listed in Ideas

- **WHEN** the active profile holds a validated workflow with 11 steps and frequency 484
- **THEN** **From profile workflows** SHALL show its description, step count, frequency, confidence, readiness score, and an enabled **Promote to loop skill** button

#### Scenario: Ineligible workflow shown on toggle

- **WHEN** the reader turns on **Show ineligible workflows** and a workflow has `pendingValidation` true
- **THEN** its row SHALL show **Pending validation** in words
- **AND** its **Promote to loop skill** button SHALL stay visible and disabled with a tooltip and accessible description stating why it is blocked

### Requirement: Profile workflow cards offer loop-skill promotion

Each workflow card in the **Workflows** section of the User profile page (`/user-profile#profile-workflows`) SHALL show a **Promote to loop skill** button. Eligible workflows SHALL open the shared promotion dialog preselected for that workflow. Ineligible workflows (`pendingValidation` true or fewer than three steps) SHALL keep the button visible and disabled with a tooltip and `aria-describedby` reason in words.

#### Scenario: Promote from the User profile page

- **WHEN** the reader selects **Promote to loop skill** on a validated workflow card in `/user-profile#profile-workflows`
- **THEN** the shared promotion dialog SHALL open with that workflow's preview, derived skill name, and watched folder picker

### Requirement: The promotion dialog previews and confirms before saving

Selecting **Promote to loop skill** from Skills -> Ideas or User profile SHALL open one shared dialog built from OMMS's shared UI primitives (`Dialog`, `Input`, `Select`, `Label`, `Button`). It SHALL load a preview from `POST /api/skills/workflows/preview`, display the 4-part contract checklist and a collapsible `SKILL.md` preview, and send nothing to `POST /api/skills/workflows/promote` until the user confirms.

#### Scenario: Cancel sends no promotion request

- **WHEN** the reader opens the promotion dialog and selects **Cancel**
- **THEN** no request SHALL be sent to `POST /api/skills/workflows/promote`

### Requirement: The promotion dialog defaults offline and discloses External API cost

The promotion dialog SHALL default to **Deterministic (offline, no model call)** and SHALL offer **Refine with External API** as an explicit choice. When the reader selects **Refine with External API**, the dialog SHALL disclose that workflow details will be sent to the configured External API model and may incur cost before confirmation.

#### Scenario: External API mode discloses cost

- **WHEN** the reader selects **Refine with External API** in the promotion dialog
- **THEN** the dialog SHALL state that the workflow details will be sent to the configured External API model and may incur cost before the reader confirms

### Requirement: Successful promotion links directly into Pending proposals

After `POST /api/skills/workflows/promote` succeeds, the promotion dialog SHALL show the created proposal id and offer **Review in Pending proposals**. Selecting that action SHALL navigate to `/skills#skills-section-pending`, select the **Pending proposals** chip, and bring the new proposal card into view. All dialog strings SHALL exist in `en`, `zh` and `ar`, with logical RTL layout and no horizontal overflow at 390 px width.

#### Scenario: Offline promotion jumps to Pending proposals

- **WHEN** the reader confirms **Create pending proposal** in offline mode and selects **Review in Pending proposals**
- **THEN** the page SHALL open `/skills#skills-section-pending` with the **Pending proposals** chip pressed and the new proposal card focused

#### Scenario: Promotion dialog at 390 px and in Arabic

- **WHEN** the promotion dialog renders at 390 px width or in Arabic (`dir="rtl"`)
- **THEN** every control and preview block SHALL remain reachable without horizontal overflow
- **AND** all visible text and accessible labels SHALL come from the `en`, `zh` and `ar` translation tables
