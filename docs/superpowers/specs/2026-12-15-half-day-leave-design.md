# Half-day leave

**Date:** 2026-12-15
**Status:** implemented

## Why

Leave can only be recorded in whole days. A half-day of leave has to be entered
as either a full leave day, which understates the requirement, or as nothing,
which overstates it.

## Rule

A half-day of leave takes **0.5 days off the eligible base**. The other half is
always treated as WFH: a half-leave day never counts as office time, even if
the person was in the office for part of it. At 40%, one half-leave day lowers
the month's requirement by 0.2 days.

Mandates still win: a half-leave day inside a mandate is simply a mandated day,
contributing nothing to the eligible base.

## Approaches considered

1. **A new `half_leave` status (chosen).** One row, one status per weekday, as
   today. The total `Record<DayStatus, …>` maps make the compiler find every
   place that must handle it.
2. **A `fraction` column on `day_entries`.** More general, but it allows
   combinations nothing needs (half office, half holiday), and every reader
   would have to validate them.
3. **A separate half-day table.** A second place to look for what a day was,
   which breaks "a tap rewrites the row".

## Design

### Data and server

- Migration: `ALTER TYPE day_status ADD VALUE 'half_leave'`, generated with
  `npm run db:generate` and committed with the schema change. It is purely
  additive, so it ships in one deploy under the expand-then-contract rule.
- `DayStatus` gains `"half_leave"`; so do `STATUSES` in `src/app/actions.ts`
  and `MARKS` in `src/components/mark-palette.tsx`.
- `setDayStatus` is otherwise unchanged: weekends are rejected, a status
  upserts, `null` deletes.

### Arithmetic (`src/lib/rto.ts`)

**Eligibility becomes a weight in half-days.**

```ts
const ELIGIBLE_HALVES: Record<DayStatus, 0 | 1 | 2> = {
  office: 2,
  leave: 0,
  half_leave: 1,
  holiday: 0,
  training: 0,
};
```

An unrecorded weekday (WFH) weighs 2; a mandated day weighs 0 regardless of
status. A new `eligibleHalves(date, entries, mandates)` returns the weight and
is the single definition of the rule. `isEligible` stays, defined as
`eligibleHalves(...) > 0`. The week badge sums `eligibleHalves` instead, so a half-leave day counts as 0.5, and the holiday footnote labels a half-leave holiday "(you marked half-day leave)".

**The points unit doubles.** `POINTS_PER_DAY = 200` replaces every literal
`100` that means "one day" (`formatDays`, `computeMonthStats`, `monthMeter`,
`computeFyStats`, `fyFillPercent`, the counted-noun helper and their comments).
Literal `100`s that mean "whole percent" (`achievedPercent`, `fyFillPercent`'s
output scale) stay.

- `requiredPoints = halves × targetPercent`, where `halves` is the month's
  summed weight. With whole-percent targets this is always an integer.
- Each office day contributes `POINTS_PER_DAY`.
- `remainingPoints === 0` remains the target-met test.
- `aggregateMonths` sums the same per-month `requiredPoints`, so
  `weightedEligible` and the FY baseline change unit with no further logic.

`MonthStats.eligibleDays` and `WeekStats.eligibleDays` become `halves / 2` and
may be `x.5`. Halves are exact in binary floating point, and no verdict is
computed from these fields; they are display and `achievedPercent` input only.
`achievedPercent` itself is computed in integers over half-days.

**`formatDays` divides by 200 and prints exactly.** At an even target the
output is unchanged (880 points at the old unit, 1760 at the new, both "8.8").
At an odd target a half-day can need a third decimal place — 0.5 × 35% is
"0.175". It is printed exactly, never rounded, so a non-zero remainder never
renders as "0".

### Interface

- A **½ Leave** palette mark, between Leave and Holiday. Its icon is the
  coconut palm cut vertically in half, in the `leave` colour token, drawn as
  inline SVG like the other marks.
- A half-leave cell shows that icon; its label and aria text read
  "Half-day leave". The palette button's accessible name is "Half-day leave",
  and the half icon is drawn without a clip path. Tapping it again under the same mark clears it, as with
  every mark (`applyMark` needs no change beyond the type).
- Stats copy needs no change; "21.5 eligible days" reads correctly.

### Tests (`src/lib/rto.test.ts`)

- A half-leave day lowers `eligibleDays` by 0.5 and `requiredPoints` by
  `0.5 × percent` in days (0.2 days at 40%).
- At an odd target (35%), `requiredPoints` is an integer and
  `formatDays` prints "0.175" for a single half-day.
- A half-leave day inside a mandate contributes nothing.
- A half-leave day never adds to `officeDays`.
- FY stats sum correctly across months that contain half-days.
- `applyMark` and `tapHint` handle `half_leave`.
- Existing tests are updated only for the unit change; no expected verdict or
  rendered string should change.

## Out of scope

- Half-day office, holiday or training.
- Choosing what the other half of a half-leave day was.
- Changing the year's or month's verdict logic beyond the unit.

## Browser check

Verified on localhost by the user on 2026-12-15: marking, clearing and persisting
half-day leave work as designed.
