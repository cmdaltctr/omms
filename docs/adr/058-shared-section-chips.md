# ADR-058: One shared `SectionChips` component for page sections

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** OMMS owner

## Context

The Settings page already organises its cards behind a horizontal row of chip buttons (`Button variant="chip" size="sm"`) with `aria-pressed` inside a `role="group"`, driven by the URL hash, with every section mounted and unselected sections marked `hidden`. The Skills page previously rendered all seven blocks in one long scroll with a floating table of contents that overlapped page content at 1280 px and 390 px. The owner asked for the Skills page to use the same chip row pattern as Settings below the Activity charts.

## Decision

1. Extract the chip row from `web/src/lib/components/settings/SettingsView.tsx` into one shared component, `web/src/lib/components/SectionChips.tsx`.
2. Extract the hash-to-section lookup into a neutral pure helper, `selectedSection(path, sections, fallback?)` in `web/src/lib/page-sections.ts`, which `selectedSettingsSection` delegates to.
3. Both Settings and Skills render `SectionChips` with `aria-pressed` toggle buttons inside a `role="group"`, wrap onto multiple rows on narrow viewports, update the URL hash with a history entry (`navigate(route#id, false, { reveal: false })`), and keep every section mounted while hiding unselected sections with `hidden`.
4. The Skills list page removes its floating `PageToc`. Sections hold their state (found ideas, drafts, bulk selections and paging) across chip switches.

## Consequences

### Positive

- Settings and Skills share identical visuals, keyboard behaviour, hash navigation and RTL mirroring from one owner file.
- Unsaved drafts, found skill ideas, selections and pagination survive switching between sections.
- Removing the floating table of contents on the Skills list page eliminates content overlap at desktop and mobile widths.

### Negative

- Hidden sections remain mounted in the DOM, keeping their lightweight component state in memory while the page is open.

### Neutral

- The Skill detail view keeps its own `PageToc`, unchanged.
- `#skills-section-activity` is not a chip; navigating to it scrolls to the Activity band while keeping the previously selected chip active.

## Alternatives Considered

| Option                                        | Rejected Because                                                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Radix Tabs (`role="tablist"`)**             | Introduces a second visual style and arrow-key focus model that differs from the Settings page, whereas the owner asked Skills to match Settings. |
| **Duplicate chip markup in `SkillsView.tsx`** | Splits visual and accessibility maintenance across two pages, risking drift between Settings and Skills.                                          |
| **Unmount unselected sections**               | Drops in-progress found ideas, pending proposal selections, paging positions and unsaved Recording drafts on every switch.                        |

## References

- `openspec/changes/skills-page-charts-and-tabs/design.md` (decisions 7, 8, 10)
- `web/src/lib/components/SectionChips.tsx`
- `web/src/lib/page-sections.ts`
- `web/src/lib/components/settings/SettingsView.tsx`
- `web/src/lib/components/skills/SkillsView.tsx`
