# Half-day Leave Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a weekday be marked as half-day leave, which removes 0.5 days from the eligible base and never counts as office time.

**Architecture:** First change the internal points unit from 100 to 200 per day (`POINTS_PER_DAY`), a pure refactor that changes no verdict or rendered string. Then add a `half_leave` status whose eligibility weight is one half-day, with an additive enum migration, a palette mark and an icon. The spec is `docs/superpowers/specs/2026-12-15-half-day-leave-design.md`.

**Tech Stack:** Next.js App Router, Drizzle ORM + Neon Postgres, Vitest (node environment), Tailwind v4.

**Branch:** `feat/half-day-leave` (already created; the spec is committed on it).

---

## File map

| File | Change |
|---|---|
| `src/lib/rto.ts` | `POINTS_PER_DAY`; `formatDays`, `computeMonthStats`, `monthMeter`, `computeFyStats`, `priorBalancePoints`, `fyFillPercent`, `dayCount` use it; `DayStatus` gains `half_leave`; `ELIGIBLE_HALVES` + `eligibleHalves()` replace `ELIGIBLE_BY_STATUS` |
| `src/lib/rto.test.ts` | point literals doubled (Task 1); new half-leave cases (Task 2) |
| `src/db/schema.ts` | enum value `half_leave` |
| `drizzle/0003_*.sql`, `drizzle/meta/*` | generated migration |
| `src/app/actions.ts` | `STATUSES` allowlist |
| `src/components/status-icons.tsx` | `MARK_TEXT` and `PATHS` entries (half palm) |
| `src/components/mark-palette.tsx` | `MARKS`, `MARK_LABEL`, `MARK_ACTIVE` entries |
| `src/components/calendar.tsx` | `STATUS_LABEL`; week badge sums halves; holiday footnote note |
| `CLAUDE.md`, `docs/architecture.md`, `docs/decisions/0008-half-day-leave.md`, spec | documentation |

Commands used throughout:

- Tests: `npx vitest run src/lib/rto.test.ts`
- Typecheck: `npx tsc --noEmit`
- Lint: `make lint`

---

### Task 1: Change the points unit to 200 per day (no behaviour change)

**Why first:** a half-day at an odd target (0.5 × 35%) produces 17.5 points at the current unit. Doubling the unit keeps every requirement an integer. This task changes **no** rendered string and **no** verdict. The string assertions already in the suite (`formatDays(...)`, `fyVerdict(...)`, `fyCarryNote(...)`) are the safety net: they must pass **unchanged**.

**Files:**
- Modify: `src/lib/rto.ts`
- Modify: `src/lib/rto.test.ts`

- [ ] **Step 1: Add the constant and export it.** In `src/lib/rto.ts`, directly below `export const DEFAULT_RTO_PERCENT = 40;`:

```ts
/**
 * Points in one office day. A point is a half-percent of a day so that a
 * half-day at any whole-percent target is still a whole number of points:
 * one eligible half-day at p% is p points, one eligible full day is 2p, and
 * one office day is 200. Every literal "one day" in the arithmetic is this
 * constant; a bare 100 in this file means "whole percent", never "one day".
 */
export const POINTS_PER_DAY = 200;
```

- [ ] **Step 2: Rewrite `formatDays`.** Replace the whole function and its doc comment with:

```ts
/**
 * Points as a readable day count: 1040 → "5.2", 1600 → "8", 858 → "4.29",
 * 35 → "0.175".
 *
 * Takes points rather than a fractional day deliberately. Points are integers
 * and a day is POINTS_PER_DAY (200) of them, so the fraction is a whole number
 * of thousandths (`rem × 5`), never a float. At an even target the output has
 * at most two decimals, as before; an odd target with a half-day can need a
 * third ("0.175"), which is printed exactly rather than rounded so a non-zero
 * remainder can never render as "0".
 *
 * `points` is a non-negative integer; shortfalls are clamped at zero before
 * they reach here. Negative or fractional input produces a malformed string
 * rather than throwing.
 */
export function formatDays(points: number): string {
  const whole = Math.trunc(points / POINTS_PER_DAY);
  const thousandths = (points % POINTS_PER_DAY) * (1000 / POINTS_PER_DAY);
  if (thousandths === 0) return String(whole);
  return `${whole}.${String(thousandths).padStart(3, "0").replace(/0+$/, "")}`;
}
```

- [ ] **Step 3: `computeMonthStats`.** The day-counting loop stays as it is for now (Task 2 changes it). Change only the two point lines:

```ts
  const requiredPoints = eligibleDays * targetPercent * (POINTS_PER_DAY / 100);
  const remainingPoints = Math.max(
    0,
    requiredPoints - officeDays * POINTS_PER_DAY
  );
```

In the `MonthStats` doc comments at the top of the file, change "A point is a hundredth of an office day, so 13 eligible at 40% is 520 points — 5.2 days" to "A point is 1/200 of an office day (`POINTS_PER_DAY`), so 13 eligible at 40% is 1040 points — 5.2 days". Also change `max(0, requiredPoints − officeDays × 100)` to `max(0, requiredPoints − officeDays × POINTS_PER_DAY)`.

- [ ] **Step 4: `monthMeter`.** `partialSlot` stays a **percent of one ring** (0..99.5) because `stats.tsx` puts it straight into a `conic-gradient` as `%`. Replace the function body with:

```ts
  const { requiredPoints, officeDays } = stats;
  const slots = Math.ceil(requiredPoints / POINTS_PER_DAY);
  const stillNeeded = Math.ceil(
    Math.max(0, requiredPoints - priorBalance) / POINTS_PER_DAY
  );
  return {
    slots,
    partialSlot: ((requiredPoints % POINTS_PER_DAY) * 100) / POINTS_PER_DAY,
    filled: Math.min(officeDays, slots),
    extra: Math.max(0, officeDays - slots),
    covered: Math.max(0, slots - stillNeeded),
  };
```

In `MonthMeter`, change the `partialSlot` comment to `// percent of one ring, 0..99.5 — the last ring's worth; 0 when the requirement is whole`. In `monthMeter`'s doc comment, change `formatDays(officeDays * 100 − requiredPoints)` to `formatDays(officeDays * POINTS_PER_DAY − requiredPoints)` and `floor(priorBalancePoints / 100)` to `floor(priorBalancePoints / POINTS_PER_DAY)`.

- [ ] **Step 5: `computeFyStats` and `priorBalancePoints`.**

```ts
  const balancePoints =
    cumulativeOffice * POINTS_PER_DAY - cumulativeRequiredPoints;
```

```ts
export function priorBalancePoints(fy: FyStats, month: MonthStats): number {
  return (
    fy.balancePoints -
    (month.officeDays * POINTS_PER_DAY - month.requiredPoints)
  );
}
```

In the `FyStats` and `priorBalancePoints` doc comments, replace each `× 100` that multiplies an office-day count with `× POINTS_PER_DAY`, and `ceil(P / 100)` with `ceil(P / POINTS_PER_DAY)`.

- [ ] **Step 6: `fyFillPercent`.**

```ts
export function fyFillPercent(fy: FyStats): number {
  if (fy.cumulativeRequiredPoints === 0) return 100;
  return Math.min(
    100,
    Math.floor(
      (fy.cumulativeOffice * POINTS_PER_DAY * 100) /
        fy.cumulativeRequiredPoints
    )
  );
}
```

In its doc comment, change "`× 100 × 100` rather than `× 10000`" to "`× POINTS_PER_DAY × 100`" and "at most ~2.6e6" to "at most ~5.2e6".

- [ ] **Step 7: `dayCount`.**

```ts
const dayCount = (points: number, one: string, many: string) =>
  `${formatDays(points)} ${points === POINTS_PER_DAY ? one : many}`;
```

Update its comment: `` `200` → "1 day", `40` → "0.2 days", `500` → "2.5 days" ``, and "keyed off exactly 100 points" becomes "keyed off exactly POINTS_PER_DAY points". In `fyVerdict`, change the comment "balancePoints equals cumulativeOffice × 100 when nothing is required" to use `× POINTS_PER_DAY`.

- [ ] **Step 8: Confirm nothing in `rto.ts` still means "one day" by `100`.**

Run: `grep -n "100" src/lib/rto.ts`
Expected: the only remaining hits are whole-percent uses: `percent: number; // whole percent, 0..100`, `POINTS_PER_DAY / 100` in `computeMonthStats`, `achievedPercent`'s `* 100`, `1000 / POINTS_PER_DAY`, `monthMeter`'s `* 100`, `fyFillPercent`'s `100` clamp, `* 100` and doc text, and the `isValidDateKey` leap-year comment. Fix anything else.

- [ ] **Step 9: Run the tests and watch them fail.**

Run: `npx vitest run src/lib/rto.test.ts`
Expected: many FAILs. Fixtures and expectations still use the old unit (for example `expected 1760 to be 880`).

- [ ] **Step 10: Double every point literal in `src/lib/rto.test.ts`.**

The rule: **every number that is a quantity of points doubles; nothing else changes.** Day counts, percents, `officeDays`, `eligibleDays`, `cumulativeOffice`, `achievedPercent`, `partialSlot`, `slots`, `filled`, `extra`, `covered`, dates and **every expected string** stay exactly as they are.

Points live in these places. Work through each one:

1. Fields named `requiredPoints`, `remainingPoints`, `weightedEligible`, `cumulativeRequiredPoints`, `balancePoints` and `remainingNeededPoints`, whether in fixtures (`stats({...})`, `baseline({...})`, `month()`, `partDayMonth()`, `MonthsAggregate` literals) or in `toBe(...)` expectations. Examples:
   - `weightedEligible: 1720` → `3440`
   - `balancePoints: -200` → `-400`
   - `requiredPoints: 520, remainingPoints: 20` → `1040, 40`
   - `expect(s.remainingPoints).toBe(20); // 520 − 500` → `toBe(40); // 1040 − 1000`
2. Products written as `eligible * percent`, for example `expect(s.requiredPoints).toBe(22 * 40)` → `toBe(22 * 40 * 2)`, and `weightedEligible: (21 + 22) * 40` → `(21 + 22) * 40 * 2`.
3. Office-day-to-points conversions written as `* 100`, for example `remainingPoints: remainingDays * 100` in `month()` → `remainingDays * POINTS_PER_DAY`, `monthlySum * 100` → `monthlySum * POINTS_PER_DAY`, and `Math.ceil(weightedEligible / 100)` → `Math.ceil(weightedEligible / POINTS_PER_DAY)`. Add `POINTS_PER_DAY` to the import list at the top.
4. Point arguments passed directly to functions: every `formatDays(<number>)` in `describe("formatDays")`, and the `priorBalance` argument of `monthMeter(stats, priorBalance)` and any `priorBalancePoints` expectation. Examples: `formatDays(520)` → `formatDays(1040)`, `formatDays(429)` → `formatDays(858)`, `formatDays(1005)` → `formatDays(2010)`. The expected strings ("5.2", "4.29", "10.05") stay the same.
5. Loops over point values, for example `for (const weightedEligible of [10400, 10440, 10499])` → `[20800, 20880, 20998]`.
6. Comments that state a point value next to a number you changed (`// 520 − 500`). Update them so they agree.

To find every site:

```bash
grep -nE "Points|weightedEligible|formatDays\([0-9]|\* 100|/ 100|monthMeter\(" src/lib/rto.test.ts
```

Go through every hit. Lines that only call `formatDays(s.requiredPoints)` and compare with a string need no change.

- [ ] **Step 11: Add a regression test for the third decimal place.** In `describe("formatDays")`, after the last `it`:

```ts
  it("prints a half-percent fraction exactly, to three places", () => {
    expect(formatDays(35)).toBe("0.175"); // one half-day at 35%
    expect(formatDays(235)).toBe("1.175");
    expect(formatDays(1)).toBe("0.005"); // never rounds a remainder to "0"
  });
```

- [ ] **Step 12: Run the tests and confirm they all pass.**

Run: `npx vitest run src/lib/rto.test.ts`
Expected: all PASS, with the same test count as before plus one.

Then confirm no expected string moved:

```bash
diff \
  <(git diff -U0 src/lib/rto.test.ts | grep '^-' | grep -oE 'toBe\("[^"]*"\)' | sort) \
  <(git diff -U0 src/lib/rto.test.ts | grep '^+' | grep -oE 'toBe\("[^"]*"\)' | sort)
```

Lines in `describe("formatDays")` change because their argument doubles, so they appear on both sides. The expected output is exactly three added lines and nothing removed:

```
> toBe("0.005")
> toBe("0.175")
> toBe("1.175")
```

Any other difference means a point value was missed or doubled twice. Find it and fix it. Do not edit the string.

- [ ] **Step 13: Typecheck, lint and commit.**

Run: `npx tsc --noEmit && make lint`
Expected: no errors.

```bash
git add src/lib/rto.ts src/lib/rto.test.ts
git commit -m "refactor: count requirement points at 200 per day"
```

---

### Task 2: `half_leave` in the arithmetic

**Files:**
- Modify: `src/lib/rto.ts`
- Test: `src/lib/rto.test.ts`

- [ ] **Step 1: Write the failing tests.** Add `eligibleHalves` to the import list in `src/lib/rto.test.ts`, then append:

```ts
// Jan 2026 has 22 weekdays; Tue 6 Jan is a clear weekday.
describe("half-day leave", () => {
  const none: WfhMandate[] = [];

  it("weighs half an eligible day", () => {
    expect(eligibleHalves("2026-01-06", {}, none)).toBe(2);
    expect(eligibleHalves("2026-01-06", { "2026-01-06": "office" }, none)).toBe(2);
    expect(
      eligibleHalves("2026-01-06", { "2026-01-06": "half_leave" }, none)
    ).toBe(1);
    expect(eligibleHalves("2026-01-06", { "2026-01-06": "leave" }, none)).toBe(0);
  });

  it("is still eligible, because half of it is", () => {
    expect(isEligible("2026-01-06", { "2026-01-06": "half_leave" }, none)).toBe(
      true
    );
  });

  it("removes 0.5 eligible days and 0.2 required days at 40%", () => {
    const s = computeMonthStats(2026, 1, { "2026-01-06": "half_leave" });
    expect(s.eligibleDays).toBe(21.5);
    expect(s.requiredPoints).toBe(43 * 40); // 43 half-days × 40
    expect(formatDays(s.requiredPoints)).toBe("8.6"); // 8.8 − 0.2
  });

  it("keeps the requirement a whole number of points at an odd target", () => {
    const s = computeMonthStats(2026, 1, { "2026-01-06": "half_leave" }, 35);
    expect(Number.isInteger(s.requiredPoints)).toBe(true);
    expect(s.requiredPoints).toBe(43 * 35);
    expect(formatDays(s.requiredPoints)).toBe("7.525"); // 21.5 × 35%
  });

  it("never counts as office time", () => {
    const s = computeMonthStats(2026, 1, { "2026-01-06": "half_leave" });
    expect(s.officeDays).toBe(0);
  });

  it("counts half a day in that week's eligible total", () => {
    const s = computeMonthStats(2026, 1, { "2026-01-06": "half_leave" });
    const week = s.weeks.find((w) => w.start === "2026-01-05")!;
    expect(week.eligibleDays).toBe(4.5);
  });

  it("contributes nothing inside a mandate", () => {
    const mandate: WfhMandate[] = [{ startDate: "2026-01-06", endDate: "2026-01-06" }];
    expect(
      eligibleHalves("2026-01-06", { "2026-01-06": "half_leave" }, mandate)
    ).toBe(0);
    const s = computeMonthStats(
      2026,
      1,
      { "2026-01-06": "half_leave" },
      40,
      mandate
    );
    expect(s.eligibleDays).toBe(21);
    expect(s.mandatedDays).toBe(1);
  });

  it("sums exactly across months in the financial year", () => {
    const entries: Entries = {
      "2026-08-04": "half_leave",
      "2026-09-08": "half_leave",
    };
    const agg = aggregateMonths(["2026-08", "2026-09"], entries, [], []);
    // Aug 2026 has 21 weekdays, Sep 2026 has 22: (42 − 1 + 44 − 1) half-days × 40
    expect(agg.weightedEligible).toBe(84 * 40);
    expect(formatDays(agg.weightedEligible)).toBe("16.8");
  });
});
```

Extend the existing `describe("applyMark")` fixtures to include the new status. Change its `statuses` and `marks` arrays to:

```ts
  const statuses: (DayStatus | null)[] = [
    null,
    "office",
    "leave",
    "half_leave",
    "holiday",
    "training",
  ];
  const marks: DayStatus[] = ["office", "leave", "half_leave", "holiday", "training"];
```

In `describe("tapHint")`, add one assertion to "names the status a tap would write". The hint names the status in words, not by its identifier:

```ts
    expect(tapHint("leave", "half_leave")).toBe("Tap to mark half-day leave.");
```

- [ ] **Step 2: Run the tests and watch them fail.**

Run: `npx vitest run src/lib/rto.test.ts -t "half-day leave|applyMark|tapHint"`
Expected: FAIL, because `eligibleHalves` is not exported and `half_leave` is not a `DayStatus`.

- [ ] **Step 3: Implement.** In `src/lib/rto.ts`:

Change the type on line 1:

```ts
export type DayStatus = "office" | "leave" | "half_leave" | "holiday" | "training";
```

Replace `ELIGIBLE_BY_STATUS` and `isEligible` (and their doc comments) with:

```ts
/**
 * How many half-days of a weekday each status leaves in the eligible base. A
 * total Record rather than a list of exclusions: a new `DayStatus` fails to
 * compile here, where an array would accept it and silently treat it as
 * eligible. Half-days, so the weight is a small integer and the requirement
 * stays a whole number of points (see POINTS_PER_DAY).
 */
const ELIGIBLE_HALVES: Record<DayStatus, 0 | 1 | 2> = {
  office: 2,
  leave: 0,
  half_leave: 1,
  holiday: 0,
  training: 0,
};

/**
 * Half-days of a **weekday** that count toward the requirement: 2, 1 or 0.
 * Callers filter weekends first. A mandate wins over any recorded status — the
 * exclusion is a property of the mandate, not of what the user tapped. An
 * unrecorded weekday is WFH, and counts in full.
 *
 * This is the single definition of the eligible-day rule; computeMonthStats,
 * isEligible and the calendar's per-week badge all defer to it.
 */
export function eligibleHalves(
  date: string,
  entries: Entries,
  mandates: WfhMandate[]
): 0 | 1 | 2 {
  if (isMandated(date, mandates)) return 0;
  const status = entries[date];
  return status === undefined ? 2 : ELIGIBLE_HALVES[status];
}

/**
 * True when any part of a weekday counts toward the requirement. A half-leave
 * day is eligible: half of it is still owed.
 */
export function isEligible(
  date: string,
  entries: Entries,
  mandates: WfhMandate[]
): boolean {
  return eligibleHalves(date, entries, mandates) > 0;
}
```

In `tapHint`, name the status in words. Add above `tapHint`:

```ts
/** A status as a tap hint names it. */
const STATUS_WORDS: Record<DayStatus, string> = {
  office: "office",
  leave: "leave",
  half_leave: "half-day leave",
  holiday: "holiday",
  training: "training",
};
```

and change its last line to:

```ts
  return `Tap to mark ${STATUS_WORDS[next]}.`;
```

In `computeMonthStats`, count half-days. Replace the `let eligibleDays = 0;` declaration and the loop body's counting part:

```ts
  let eligibleHalfDays = 0;
  let officeDays = 0;
  const weeks: WeekStats[] = [];
  let current: WeekStats | null = null;

  for (const date of weekdays) {
    // A new Mon–Fri chunk starts on Monday or at the month's first weekday
    if (current === null || dayOfWeek(date) === 1) {
      current = { start: date, end: date, eligibleDays: 0, officeDays: 0 };
      weeks.push(current);
    }
    current.end = date;

    const halves = eligibleHalves(date, entries, mandates);
    if (halves === 0) continue;

    eligibleHalfDays += halves;
    // Halves are exact in binary floating point, so this display field never
    // drifts; no verdict is computed from it.
    current.eligibleDays += halves / 2;
    if (entries[date] === "office") {
      officeDays++;
      current.officeDays++;
    }
  }

  const eligibleDays = eligibleHalfDays / 2;
```

and change the requirement line to use half-days. A half-day at p% is p points:

```ts
  const requiredPoints =
    eligibleHalfDays * targetPercent * (POINTS_PER_DAY / 200);
```

`POINTS_PER_DAY / 200` is 1. It is written out so the line still reads correctly if the unit ever changes. Update the `MonthStats.eligibleDays` comment to:

```ts
  eligibleDays: number; // weekdays − mandated − holidays − leaves − training − ½ per half-leave; may be x.5
```

- [ ] **Step 4: Run the tests and confirm they pass.**

Run: `npx vitest run src/lib/rto.test.ts`
Expected: all PASS, including every Task 1 test, unchanged.

- [ ] **Step 5: Commit.** `tsc` will fail in the component `Record<DayStatus | Mark, …>` maps until Task 3. That is expected, and vitest does not typecheck.

```bash
git add src/lib/rto.ts src/lib/rto.test.ts
git commit -m "feat: weigh half-day leave as half an eligible day"
```

---

### Task 3: Schema, migration, server action and palette

**Files:**
- Modify: `src/db/schema.ts`
- Create: `drizzle/0003_<generated>.sql` and the updated `drizzle/meta/_journal.json` / snapshot
- Modify: `src/app/actions.ts`
- Modify: `src/components/status-icons.tsx`
- Modify: `src/components/mark-palette.tsx`
- Modify: `src/components/calendar.tsx`

- [ ] **Step 1: Schema.** In `src/db/schema.ts`, append the value **at the end** of the enum, so the migration is a plain `ADD VALUE` with no `BEFORE`:

```ts
export const dayStatusEnum = pgEnum("day_status", [
  "office",
  "leave",
  "holiday",
  "training",
  "half_leave",
]);
```

- [ ] **Step 2: Generate the migration and read it.**

Run: `npm run db:generate`
Then: `cat drizzle/0003_*.sql`
Expected: exactly one statement, equivalent to

```sql
ALTER TYPE "public"."day_status" ADD VALUE 'half_leave';
```

If it contains anything else (a `DROP`, a type recreate, other tables), stop and investigate. Do not apply it.

- [ ] **Step 3: Apply the migration to the dev branch.**

Run: `npm run db:migrate`
Expected: it reports that the migration was applied, with no errors. Locally, `DATABASE_URL` is the dev branch; production applies it on deploy.

- [ ] **Step 4: Server allowlist.** In `src/app/actions.ts`:

```ts
const STATUSES: DayStatus[] = [
  "office",
  "leave",
  "half_leave",
  "holiday",
  "training",
];
```

- [ ] **Step 5: Icon.** In `src/components/status-icons.tsx`, add to `MARK_TEXT` after `leave`:

```ts
  half_leave: "text-leave",
```

Add to `PATHS` after the `leave` entry. This is the same palm clipped to its left half, with a dashed rule marking the cut:

```tsx
  half_leave: (
    <>
      {/* The leave palm, cut down the middle: half a day of leave. */}
      <defs>
        <clipPath id="half-leave-clip">
          <rect x="0" y="0" width="12.5" height="24" />
        </clipPath>
      </defs>
      <g clipPath="url(#half-leave-clip)">
        <path
          className="icon-tint"
          d="M13 9C10 6.5 6 6.8 3.5 10.5 6.5 8.8 9.8 8.6 13 9zM13 9c2.7-2.3 6-2 8.5 1.5-2.8-1.6-5.7-1.8-8.5-1.5zM13 9c-1-3-3.8-5-7-5 3 .9 5.3 2.7 7 5zM13 9c1-3 3.5-4.8 6.5-4.5-2.8 1-4.9 2.4-6.5 4.5z"
        />
        <circle className="icon-tint" cx="12.2" cy="10.5" r=".8" />
        <path d="M10 21c1.6-3.6 2.7-7.4 3-12" />
        <path d="M6 21h9" />
      </g>
      <path d="M12.5 3v18" strokeDasharray="1.5 2" />
    </>
  ),
```

The `clipPath` id repeats wherever the icon appears. That is harmless here because every instance defines the same rectangle.

- [ ] **Step 6: Palette.** In `src/components/mark-palette.tsx`:

```ts
const MARKS: Mark[] = ["office", "leave", "half_leave", "holiday", "training", "erase"];
```

Add to `MARK_LABEL` after `leave`:

```ts
  half_leave: "½ Leave",
```

Add to `MARK_ACTIVE` after `leave`:

```ts
  half_leave: "border-leave bg-leave/10",
```

- [ ] **Step 7: Calendar label.** In `src/components/calendar.tsx`, add to `STATUS_LABEL` after `leave`:

```ts
  half_leave: "Half-day leave",
```

- [ ] **Step 8: Typecheck, lint and test.**

Run: `npx tsc --noEmit && make lint && make test`
Expected: no type errors (every `Record<DayStatus…>` and `Record<Mark…>` now has an entry), no lint errors, all tests pass.

- [ ] **Step 9: Commit.**

```bash
git add src/db/schema.ts drizzle src/app/actions.ts src/components/status-icons.tsx src/components/mark-palette.tsx src/components/calendar.tsx
git commit -m "feat: half-day leave status, migration and palette mark"
```

---

### Task 4: Week badge and holiday footnote

The badge currently counts eligible weekdays with `isEligible(...).length`, which would count a half-leave day as a whole one. The footnote would label a half-leave holiday "(not marked)". Both read from `eligibleHalves` instead.

**Files:**
- Modify: `src/components/calendar.tsx`

- [ ] **Step 1: Badge.** Add `eligibleHalves` to the `@/lib/rto` import. Replace the badge's `eligible` computation:

```ts
          const eligible =
            weekdays.reduce(
              (n, d) => n + eligibleHalves(d, entries, mandates),
              0
            ) / 2;
```

The `office` count below it stays as it is. It renders as `{office}/{eligible}`, for example "2/4.5".

- [ ] **Step 2: Footnote.** In the `monthHolidays` mapping, replace the final `note:` expression:

```ts
        note:
          entries[date] === "office"
            ? "(you marked office)"
            : entries[date] === "half_leave"
              ? "(you marked half-day leave)"
              : "(not marked)",
```

Update the comment above `monthHolidays` that names `ELIGIBLE_BY_STATUS` so it names `eligibleHalves` instead.

- [ ] **Step 3: Typecheck, lint and test.**

Run: `npx tsc --noEmit && make lint && make test`
Expected: clean, with all tests passing.

- [ ] **Step 4: Commit.**

```bash
git add src/components/calendar.tsx
git commit -m "feat: week badge and holiday note count half-day leave"
```

---

### Task 5: Documentation

**Files:**
- Modify: `CLAUDE.md`
- Modify: `docs/architecture.md`
- Create: `docs/decisions/0008-half-day-leave.md`
- Modify: `docs/superpowers/specs/2026-12-15-half-day-leave-design.md`

- [ ] **Step 1: `CLAUDE.md`.**
  - In the "Absence of a row" paragraph, change the enum list to `office | leave | half_leave | holiday | training`.
  - In the "Eligible days" paragraph, replace the sentence about `880 points` with: "Eligible days = weekdays − mandated − holidays − leaves − training − ½ per half-day leave. Required = eligible half-days × `targetPercent`, in **integer points at `POINTS_PER_DAY` = 200 to the day**, held un-rounded: 22 eligible at 40% is 1760 points, i.e. 8.8 days, not 9. A point is a half-percent of a day so a half-day at an odd target is still whole."
  - Add one paragraph after the mandate paragraph: "**Half-day leave is a status, not a fraction.** `half_leave` weighs one half-day in `ELIGIBLE_HALVES`; `eligibleHalves()` is the single eligibility rule and `isEligible` is `eligibleHalves > 0`. The other half is always WFH: a half-leave day never counts as office time. `MonthStats.eligibleDays` may be `x.5`, which is exact in floating point and never compared."
  - Wherever `ELIGIBLE_BY_STATUS` is named, rename it to `ELIGIBLE_HALVES`.

- [ ] **Step 2: `docs/architecture.md`.** On lines 48–49 and 57, apply the same unit change (1040 points for 13 eligible at 40%) and mention half-day leave in the eligible-days definition.

- [ ] **Step 3: ADR.** Create `docs/decisions/0008-half-day-leave.md`:

```markdown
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
```

- [ ] **Step 4: Spec.** In `docs/superpowers/specs/2026-12-15-half-day-leave-design.md`, set `**Status:** implemented`. Correct the sentence claiming the week badge keeps `isEligible`. Replace "`isEligible` stays, defined as `eligibleHalves(...) > 0`, so the week badge and the holiday footnote keep their meaning: a half-leave day is still partly eligible." with "`isEligible` stays, defined as `eligibleHalves(...) > 0`. The week badge sums `eligibleHalves` instead, so a half-leave day counts as 0.5, and the holiday footnote labels a half-leave holiday '(you marked half-day leave)'."

- [ ] **Step 5: Commit.**

```bash
git add CLAUDE.md docs/architecture.md docs/decisions/0008-half-day-leave.md docs/superpowers/specs/2026-12-15-half-day-leave-design.md
git commit -m "docs: half-day leave and the 200-point day"
```

---

### Task 6: Browser check

The service worker on localhost:3000 can serve stale chunks. Unregister it (DevTools → Application → Service Workers) or use a fresh profile before judging anything.

- [ ] **Step 1:** `npm run dev`, sign in, and open a month with no mandates at the default 40%.
- [ ] **Step 2:** Select **½ Leave** in the palette and tap one clear weekday. Check:
  - the cell shows the half palm
  - the week badge reads `x/4.5`
  - the month line reads "… of 21.5 eligible working days" (for a 22-weekday month)
  - the requirement drops by 0.2 (8.8 → 8.6)
- [ ] **Step 3:** Tap the same day again with ½ Leave still selected. It clears and the figures return.
- [ ] **Step 4:** Mark the day ½ Leave, reload the page and confirm it persisted.
- [ ] **Step 5:** Mark a public holiday that is listed in the footnote as ½ Leave. The footnote reads "(you marked half-day leave)".
- [ ] **Step 6:** In settings, set a 35% period for that month. The requirement shows exactly three decimals where expected (for example "7.525") and the year's figures stay consistent.
- [ ] **Step 7:** Record the results in the spec under a "Browser check" heading, then commit:

```bash
git add docs/superpowers/specs/2026-12-15-half-day-leave-design.md
git commit -m "docs: tick the half-day leave browser check"
```
