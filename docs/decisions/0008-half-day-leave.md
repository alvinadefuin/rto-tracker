# 0008 — Half-day leave and a 200-point day

**Date:** 2026-12-15
**Status:** accepted

## Context

Leave could only be recorded in whole days. A half-day of leave removes half a
day from the eligible base; at an odd target (35%) that is 17.5 percent-points,
breaking the rule that every requirement is an integer.

## Decision

- A `half_leave` day status weighs one half-day in the eligible base and never
  counts as office time. The other half is always WFH.
- The points unit becomes `POINTS_PER_DAY = 200`, so a half-day at any
  whole-percent target is a whole number of points. `formatDays` prints up to
  three decimals, exactly.

## Consequences

- Every verdict and rendered string at an even target is unchanged.
- At an odd target with a half-day, a figure can show a third decimal ("0.175").
- Half-day office, holiday or training remain unsupported; adding them would
  mean a weight per status per half, not a new unit.
- The enum value cannot be dropped, and Vercel's rollback reverts code but not
  schema. Once anyone has stored a `half_leave` row, rolling back below this
  deploy hands old code a status it does not know (no label, no icon, an
  undefined eligibility lookup). Roll forward instead.
