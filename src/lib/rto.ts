export type DayStatus = "office" | "leave" | "half_leave" | "holiday" | "training";
export type Entries = Record<string, DayStatus>; // key: 'YYYY-MM-DD'

export interface WeekStats {
  start: string; // first weekday of the chunk (YYYY-MM-DD)
  end: string; // last weekday of the chunk
  eligibleDays: number;
  officeDays: number;
}

export interface MonthStats {
  eligibleDays: number; // weekdays − mandated − holidays − leaves − training − ½ per half-leave; may be x.5
  officeDays: number;
  /**
   * Eligible half-days × targetPercent × (POINTS_PER_DAY / 200), in integer points and deliberately
   * un-rounded. A point is 1/200 of an office day (`POINTS_PER_DAY`), so 13 eligible at 40%
   * is 1040 points — 5.2 days. Points rather than days because `5.2 - 5` is
   * `0.20000000000000018`, which makes a float unreliable at exactly the
   * boundary the target-met test exists to detect. `formatDays` is the only
   * way one of these becomes a rendered string.
   */
  requiredPoints: number;
  /**
   * max(0, requiredPoints − officeDays × POINTS_PER_DAY). Exact, so `=== 0` *is* the
   * target-met test. Neither the month nor the year rounds: the FY sums these
   * points as they are, and `formatDays` at the display edge is the only place
   * points become days.
   */
  remainingPoints: number;
  targetPercent: number; // whole percent required this month, e.g. 20
  achievedPercent: number; // whole percent achieved, 0 when eligibleDays === 0
  mandatedDays: number; // mandated weekdays in the month, excluded from eligible
  weeks: WeekStats[]; // Mon–Fri chunks; partial at month edges
}

/** Whole percent required when no configured period covers a month. */
export const DEFAULT_RTO_PERCENT = 40;

/**
 * Points in one office day. A point is a half-percent of a day so that a
 * half-day at any whole-percent target is still a whole number of points:
 * one eligible half-day at p% is p points, one eligible full day is 2p, and
 * one office day is 200. Every literal "one day" in the arithmetic is this
 * constant; a bare 100 in this file means "whole percent", never "one day".
 * formatDays relies on POINTS_PER_DAY dividing 1000.
 */
export const POINTS_PER_DAY = 200;

/**
 * Stand-in for "no end month". Same fixed width as a real YYYY-MM key, so
 * comparisons stay pure string compares and no Date is ever constructed.
 */
const OPEN_ENDED = "9999-12";

export interface TargetPeriod {
  startMonth: string; // YYYY-MM, inclusive
  endMonth: string | null; // YYYY-MM inclusive, or null when ongoing
  percent: number; // whole percent, 0..100
}

/** Whole percent in effect for `monthKey` (YYYY-MM). */
export function resolvePercent(
  monthKey: string,
  periods: TargetPeriod[]
): number {
  const hit = [...periods]
    .sort((a, b) => a.startMonth.localeCompare(b.startMonth))
    .find(
      (p) => monthKey >= p.startMonth && monthKey <= (p.endMonth ?? OPEN_ENDED)
    );
  return hit ? hit.percent : DEFAULT_RTO_PERCENT;
}

/** True when two periods share at least one month. */
export function periodsOverlap(a: TargetPeriod, b: TargetPeriod): boolean {
  return (
    a.startMonth <= (b.endMonth ?? OPEN_ENDED) &&
    b.startMonth <= (a.endMonth ?? OPEN_ENDED)
  );
}

// Defined here rather than beside the other string helpers below: the month-key
// builders above are its first callers, and define-before-use keeps the file
// readable top to bottom.
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Financial years start in August. Hardcoded rather than configurable: one
 * employer, one calendar. The maths below assumes a start month after January,
 * which August is.
 */
const FY_START_MONTH = 8;

/**
 * Financial year containing `monthKey`, named for the calendar year it **ends**
 * in — FY2027 runs Aug 2026 through Jul 2027.
 *
 * Takes a month key rather than reading the clock, deliberately: every caller
 * derives the year from the month on screen, which is what keeps server output
 * timezone-independent.
 */
export function financialYearOf(monthKey: string): number {
  const [year, month] = monthKey.split("-").map(Number);
  return month >= FY_START_MONTH ? year + 1 : year;
}

/** First and last month of `fy`, inclusive. */
export function financialYearBounds(fy: number): {
  startMonth: string;
  endMonth: string;
} {
  return {
    startMonth: `${fy - 1}-${pad(FY_START_MONTH)}`,
    endMonth: `${fy}-${pad(FY_START_MONTH - 1)}`,
  };
}

/**
 * `monthKey` shifted by `delta` months. Integer month math on a year*12 index —
 * no Date is constructed, so no timezone can intervene.
 */
export function shiftMonthKey(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const index = year * 12 + (month - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/**
 * Inclusive `YYYY-MM` walk from `start` to `end`; `[]` when `start > end`.
 * The bound is a string comparison, which is exact for fixed-width keys.
 */
export function monthsBetween(start: string, end: string): string[] {
  const months: string[] = [];
  for (let key = start; key <= end; key = shiftMonthKey(key, 1)) {
    months.push(key);
  }
  return months;
}

export interface WfhMandate {
  startDate: string; // YYYY-MM-DD, inclusive
  endDate: string | null; // YYYY-MM-DD inclusive, or null = until further notice
  reason?: string | null; // display only; every helper here ignores it
}

/**
 * Stand-in for "no end date". Same fixed width as a real YYYY-MM-DD key, so
 * comparisons stay pure string compares and no Date is ever constructed.
 * Day-granularity sibling of OPEN_ENDED above.
 */
const OPEN_ENDED_DATE = "9999-12-31";

/** True when `date` falls inside any mandate. */
export function isMandated(date: string, mandates: WfhMandate[]): boolean {
  return mandates.some(
    (m) => date >= m.startDate && date <= (m.endDate ?? OPEN_ENDED_DATE)
  );
}

/** True when two mandates share at least one day. */
export function mandatesOverlap(a: WfhMandate, b: WfhMandate): boolean {
  return (
    a.startDate <= (b.endDate ?? OPEN_ENDED_DATE) &&
    b.startDate <= (a.endDate ?? OPEN_ENDED_DATE)
  );
}

/**
 * True when `mandate` covers any day of `monthKey` (YYYY-MM). The `-31` upper
 * bound is the same trick the page queries use: against a fixed-width key, a
 * bound past the end of a short month is harmless, because no stored day can
 * fall between the real month end and the 31st.
 */
export function mandateTouchesMonth(
  mandate: WfhMandate,
  monthKey: string
): boolean {
  return (
    mandate.startDate <= `${monthKey}-31` &&
    `${monthKey}-01` <= (mandate.endDate ?? OPEN_ENDED_DATE)
  );
}

/**
 * Inclusive day-by-day walk from `start` to `end`. UTC component math only:
 * the Date is built from split integers, never parsed from the string.
 */
function* eachDate(start: string, end: string): Generator<string> {
  const [y, m, d] = start.split("-").map(Number);
  const cursor = new Date(Date.UTC(y, m - 1, d));
  for (;;) {
    const date = toDateString(
      cursor.getUTCFullYear(),
      cursor.getUTCMonth() + 1,
      cursor.getUTCDate()
    );
    if (date > end) return;
    yield date;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
}

/**
 * Weekdays a closed mandate covers, inclusive. `null` when open-ended —
 * returning null rather than a number forces callers to handle the unbounded
 * case instead of quietly rendering a wrong count.
 *
 * Walks the range rather than using a closed-form weekday formula: the longest
 * realistic span is a few thousand iterations, evaluated once per delete-dialog
 * render, and the walk is obviously correct where the formula is not.
 */
export function countWeekdaysInMandate(mandate: WfhMandate): number | null {
  if (mandate.endDate === null) return null;
  let count = 0;
  for (const date of eachDate(mandate.startDate, mandate.endDate)) {
    if (!isWeekend(date)) count++;
  }
  return count;
}

const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Months a closed period covers, inclusive. `null` when the period is ongoing —
 * returning null rather than a number forces callers to handle the unbounded
 * case instead of quietly rendering a wrong count.
 */
export function countMonthsInPeriod(period: TargetPeriod): number | null {
  if (period.endMonth === null) return null;
  const [sy, sm] = period.startMonth.split("-").map(Number);
  const [ey, em] = period.endMonth.split("-").map(Number);
  return ey * 12 + em - (sy * 12 + sm) + 1;
}

/** "2022-06" → "Jun 2022". */
export function formatMonth(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  return `${MONTH_ABBR[month - 1]} ${year}`;
}

/** "Jun 2022 – Dec 2023", or "Jun 2022 – ongoing" when open-ended. */
export function formatPeriodRange(period: TargetPeriod): string {
  const end =
    period.endMonth === null ? "ongoing" : formatMonth(period.endMonth);
  return `${formatMonth(period.startMonth)} – ${end}`;
}

/**
 * "FY2027 (Aug 2026 – Jul 2027)".
 *
 * The span is spelled out because "FY2027" alone is ambiguous to anyone who has
 * not internalised an August start. Both the holiday-import picker and that
 * action's out-of-range error use this, so the two cannot disagree.
 */
export function formatFinancialYear(fy: number): string {
  const { startMonth, endMonth } = financialYearBounds(fy);
  return `FY${fy} (${formatMonth(startMonth)} – ${formatMonth(endMonth)})`;
}

/** "2026-08-12" → "12 Aug 2026". */
export function formatDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} ${MONTH_ABBR[month - 1]} ${year}`;
}

/** "12 Aug 2026 – 20 Aug 2026", or "12 Aug 2026 – until further notice". */
export function formatMandateRange(mandate: WfhMandate): string {
  const end =
    mandate.endDate === null
      ? "until further notice"
      : formatDate(mandate.endDate);
  return `${formatDate(mandate.startDate)} – ${end}`;
}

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

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * True when `value` is a real calendar day in YYYY-MM-DD form. The regex alone
 * admits 2026-02-30, so the components are round-tripped through Date.UTC and
 * compared back — still UTC-only math, never a parse of the string itself.
 */
export function isValidDateKey(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Month key for either a `YYYY-MM` key or a `YYYY-MM-DD` day, or null when the
 * value is neither. Accepting both is what lets the settings form post whole
 * dates from a date picker while `rto_targets` keeps storing months.
 */
export function toMonthKey(value: string): string | null {
  if (MONTH_KEY_RE.test(value)) return value;
  if (isValidDateKey(value)) return value.slice(0, 7);
  return null;
}

function toDateString(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

// 0 = Sunday … 6 = Saturday. UTC math only — never parse date strings
// through the local timezone.
function dayOfWeek(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekend(date: string): boolean {
  const dow = dayOfWeek(date);
  return dow === 0 || dow === 6;
}

export function monthWeekdays(year: number, month: number): string[] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const result: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const date = toDateString(year, month, day);
    if (!isWeekend(date)) result.push(date);
  }
  return result;
}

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

/** A palette selection: a status to write, or `"erase"` to clear a day. */
export type Mark = DayStatus | "erase";

/**
 * What a tap on a weekday writes under the active palette mark. `null` means
 * WFH — delete the row. With no mark selected nothing changes; tapping a day
 * that already carries the mark clears it, so Erase is a convenience rather
 * than the only way back to WFH. Callers save nothing when the result equals
 * `current`.
 */
export function applyMark(
  current: DayStatus | null,
  mark: Mark | null
): DayStatus | null {
  if (mark === null) return current;
  if (mark === "erase" || mark === current) return null;
  return mark;
}

/** A status as a tap hint names it. */
const STATUS_WORDS: Record<DayStatus, string> = {
  office: "office",
  leave: "leave",
  half_leave: "half-day leave",
  holiday: "holiday",
  training: "training",
};

/** The closing sentence of a day cell's aria-label: what a tap will do. */
export function tapHint(current: DayStatus | null, mark: Mark | null): string {
  if (mark === null) return "Pick a mark first.";
  const next = applyMark(current, mark);
  if (next === current) return "Nothing to erase.";
  if (next === null) return "Tap to clear.";
  return `Tap to mark ${STATUS_WORDS[next]}.`;
}

export function computeMonthStats(
  year: number,
  month: number,
  entries: Entries,
  targetPercent: number = DEFAULT_RTO_PERCENT,
  mandates: WfhMandate[] = []
): MonthStats {
  const weekdays = monthWeekdays(year, month);

  // Counted in its own pass, deliberately: a mandated day that is also marked
  // leave is one mandated day, not one of each. Keeping this out of the loop
  // below means the two facts are order-independent, so there is no "which
  // check runs first" invariant left for a later edit to break.
  const mandatedDays = weekdays.filter((d) => isMandated(d, mandates)).length;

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

  // Points, un-rounded: the employer computes 13 × 40% as 5.2 days, not
  // 6. The financial year is where the fraction is finally settled, and it does
  // not round either — computeFyStats sums these points as they are, so a month
  // that leaves 0.2 unworked is 0.2 owed for the year, not a whole day.
  // A half-day at p% is p points; POINTS_PER_DAY / 200 is 1, written out to show
  // the unit. The unit is not freely tunable: it must keep a half-day at any whole
  // percent an integer (a multiple of 200) and divide 1000 for formatDays.
  const requiredPoints =
    eligibleHalfDays * targetPercent * (POINTS_PER_DAY / 200);
  const remainingPoints = Math.max(
    0,
    requiredPoints - officeDays * POINTS_PER_DAY
  );
  return {
    eligibleDays,
    officeDays,
    requiredPoints,
    remainingPoints,
    targetPercent,
    achievedPercent:
      // Office days and half-days are both integers: 2 halves per day × 100%.
      eligibleHalfDays === 0
        ? 0
        : Math.round((officeDays * 2 * 100) / eligibleHalfDays),
    mandatedDays,
    weeks,
  };
}

/** The five numbers the month's stamp-card meter is drawn from. */
export interface MonthMeter {
  slots: number; // whole rings; the requirement rounded up
  partialSlot: number; // percent of one ring, 0..99.5 — the last ring's worth; 0 when the requirement is whole
  filled: number; // rings stamped
  extra: number; // whole rings of surplus past the row
  covered: number; // rings at the row's right end the year's prior surplus settles
}

/**
 * Ring counts for a month's stamp card.
 *
 * Lives here rather than in the component that draws it because Vitest runs
 * without a DOM: arithmetic inside JSX cannot be asserted, so it would ship
 * untested — the same reason fyVerdict's copy is in this file.
 *
 * Slots are whole rings: a requirement of 5.2 needs six, the last worth 0.2.
 * Both come off `requiredPoints`, never the fractional sibling —
 * Array.from({ length: 5.2 }) silently yields five rings, and (5.2 % 1) * 100
 * is 20.000000000000018, which would go straight into the ring's gradient as a
 * rendered string.
 *
 * `extra` counts whole rings past the row, not the exact surplus. Since
 * `slots` rounds the requirement up, that can never overstate what the year
 * will grant: a month over-served by 1.8 days reports +1, and the year settles
 * the rest. Do not "fix" it into formatDays(officeDays * POINTS_PER_DAY − requiredPoints).
 *
 * `covered` is how many rings, counted from the right, a surplus banked in the
 * year's earlier months already settles: the row minus the whole stamps this
 * month still needs for the year to stay level. It is not
 * floor(priorBalancePoints / POINTS_PER_DAY) — that would leave a 0.8 surplus unable to
 * cover the 0.8 ring it exactly pays for. Computed this way, with a prior
 * balance ≥ 0, `filled + covered ≥ slots` holds exactly when the year owes
 * nothing, which is when MonthBlock's owedForYear greys "to go". The outer
 * max(0, …) is load-bearing: a prior deficit makes "still needed" exceed the
 * row. Covered rings are not stamps and never touch `filled` or `extra`.
 */
export function monthMeter(
  stats: MonthStats,
  priorBalance = 0
): MonthMeter {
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
}

/**
 * The caption clause naming the covered rings, or null when there are none.
 *
 * The ring row is aria-hidden on the premise that it carries nothing the text
 * does not; covered rings would break that without this. The clause stands in
 * for that row, so it counts the dashed rings shown: once stamps overrun the
 * covered block, those rings are drawn as stamps and leave the count. It counts
 * rings, not points, and "1 covered" reads the same as "2 covered", so only the
 * number varies. Copy lives here rather than in the component for the reason
 * fyVerdict's does: Vitest runs without a DOM.
 */
export function coveredNote(meter: MonthMeter): string | null {
  const shown = Math.min(meter.covered, meter.slots - meter.filled);
  if (shown <= 0) return null;
  return `${shown} covered by earlier months' surplus`;
}

export interface MonthsAggregate {
  officeDays: number;
  /**
   * Σ of each month's `requiredPoints` across the months, in points and
   * deliberately **un-rounded**. Nothing downstream rounds it either — ADR 0007
   * removed the year's single `ceil`, so these points reach `formatDays`
   * exactly as summed. Summing per-month round-ups instead would bill a
   * 260-weekday year at 40% about 110 days rather than the 104 it owes.
   */
  weightedEligible: number;
}

/**
 * Roll up whole months. Each month resolves its own percentage, so a rate
 * change part-way through the window is honoured.
 *
 * Goes through computeMonthStats even though the weeks array it builds is
 * thrown away: eleven months of throwaway arrays once per render is nothing,
 * and it keeps exactly one definition of an eligible day. A second, leaner
 * counting path is how the two drift apart.
 */
export function aggregateMonths(
  months: string[],
  entries: Entries,
  periods: TargetPeriod[],
  mandates: WfhMandate[]
): MonthsAggregate {
  let officeDays = 0;
  let weightedEligible = 0;
  for (const monthKey of months) {
    const [year, month] = monthKey.split("-").map(Number);
    const percent = resolvePercent(monthKey, periods);
    const stats = computeMonthStats(year, month, entries, percent, mandates);
    officeDays += stats.officeDays;
    weightedEligible += stats.requiredPoints;
  }
  return { officeDays, weightedEligible };
}

/**
 * First month to count for `monthKey`'s FY, or null when there is no record to
 * carry.
 *
 * `null` when nothing was ever recorded, and when the record starts after the
 * displayed month — in which case there is no history to carry and the
 * displayed month is empty too, `trackingStart` being the earliest row there
 * is. Otherwise the later of the two: browsing an FY that predates the app must
 * not report a hundred-day deficit for months that were never recorded.
 *
 * Pure fixed-width string comparison, so it lives here rather than in the page:
 * it is the subtlest rule in the feature and the only one a page could hide.
 */
export function fyWindowStart(
  monthKey: string,
  fyStartMonth: string,
  trackingStart: string | null
): string | null {
  if (trackingStart === null || trackingStart > monthKey) return null;
  return trackingStart > fyStartMonth ? trackingStart : fyStartMonth;
}

/**
 * What the months before the displayed one contribute. Only the two facts a
 * caller cannot derive: everything else about the year follows from the month
 * key, and holding derived copies here is how a baseline whose FY bounds
 * disagree with its month gets built.
 */
export interface FyBaseline {
  /**
   * First month counted for this FY — the FY's own start, or later when the
   * record began mid-year.
   */
  windowStartMonth: string;
  /** Months from windowStartMonth up to, but not including, the displayed month. */
  prior: MonthsAggregate;
}

export interface FyStats {
  fy: number;
  fyStartMonth: string;
  fyEndMonth: string;
  windowStartMonth: string;
  isPartialWindow: boolean; // windowStartMonth > fyStartMonth
  isFinalMonth: boolean; // monthKey === fyEndMonth
  /**
   * Whole office days stamped across the window — a tally of stamps, not
   * points. The only field here without a unit in its name, deliberately and
   * symmetrically with `MonthStats.officeDays` sitting beside `requiredPoints`:
   * a stamp count has no fraction to lose. It is the one quantity that has to
   * be scaled at the point it meets the others, which `computeFyStats` and
   * `fyFillPercent` each do exactly once.
   */
  cumulativeOffice: number;
  /**
   * Σ of each counted month's `requiredPoints`, in integer points and
   * **never rounded**. The year holds its requirement exactly as the month
   * does; `formatDays` at the display edge is the only place it becomes days.
   */
  cumulativeRequiredPoints: number;
  /**
   * cumulativeOffice × POINTS_PER_DAY − cumulativeRequiredPoints. Negative means days are
   * owed. Both operands are integers, so `=== 0` *is* the level test — the same
   * reason MonthStats holds points rather than a fractional day.
   */
  balancePoints: number;
  /**
   * max(0, −balancePoints). Its sign test is exactly what it was before the
   * year stopped rounding: for an integer day count,
   * `cumulativeOffice × POINTS_PER_DAY < P` iff `cumulativeOffice < ceil(P / POINTS_PER_DAY)`. So
   * every boolean keyed off "is the year owed" — `owedForYear` in stats.tsx
   * above all — kept its behaviour; only the magnitude reported got finer, and
   * the level/ahead split moved with it: a whole day stamped against a
   * fractional requirement now reads as a small surplus where it used to read
   * as exactly level.
   */
  remainingNeededPoints: number;
}

/**
 * Financial-year position through `monthKey`, inclusive.
 *
 * The year and its bounds are derived here from `monthKey` rather than taken
 * from the caller: they are a function of it, and a caller that passed both
 * could pass a July with another year's bounds and get isFinalMonth: false.
 *
 * Nothing here rounds. Prior months contribute un-rounded points, the
 * displayed month adds its own, and the total stays in points all the way to
 * the screen — so a month that left 0.2 unworked is reported as 0.2 owed for
 * the year rather than as a whole day (ADR 0007). Every field is derived from
 * month keys and integers, so nothing consults the clock and the client can
 * recompute this after each tap.
 */
export function computeFyStats(
  monthKey: string,
  baseline: FyBaseline,
  monthStats: MonthStats
): FyStats {
  const fy = financialYearOf(monthKey);
  const { startMonth: fyStartMonth, endMonth: fyEndMonth } =
    financialYearBounds(fy);

  const cumulativeOffice = baseline.prior.officeDays + monthStats.officeDays;
  const cumulativeRequiredPoints =
    baseline.prior.weightedEligible + monthStats.requiredPoints;
  const balancePoints =
    cumulativeOffice * POINTS_PER_DAY - cumulativeRequiredPoints;
  return {
    fy,
    fyStartMonth,
    fyEndMonth,
    windowStartMonth: baseline.windowStartMonth,
    isPartialWindow: baseline.windowStartMonth > fyStartMonth,
    isFinalMonth: monthKey === fyEndMonth,
    cumulativeOffice,
    cumulativeRequiredPoints,
    balancePoints,
    remainingNeededPoints: Math.max(0, -balancePoints),
  };
}

/**
 * The year's balance before the displayed month, in points: the
 * displayed month's own contribution taken back out of `balancePoints`. It
 * equals `prior.officeDays × POINTS_PER_DAY − prior.weightedEligible` from the baseline,
 * derived from what `Stats` already receives so no prop is added for it.
 * Stamping the displayed month moves both terms equally, so it is fixed for the
 * month — the covered rings it drives never shift under a tap.
 */
export function priorBalancePoints(fy: FyStats, month: MonthStats): number {
  return (
    fy.balancePoints -
    (month.officeDays * POINTS_PER_DAY - month.requiredPoints)
  );
}

/**
 * How full to draw the year's bar, as a whole percent 0..100.
 *
 * Lives here rather than in the component that draws it for the reason
 * monthMeter gives: Vitest runs without a DOM, so arithmetic inside JSX would
 * ship untested. There are four decisions in these five lines and one of them
 * is not obviously correct, which is more than enough to earn assertions.
 *
 * Full when nothing is required: an empty bar against a zero target reads as no
 * progress rather than no obligation, and it is also the only input that would
 * divide by zero.
 *
 * Otherwise floor, not round: rounding renders 259/260 as a solid bar sitting
 * directly above "1 office day short". Flooring makes the bar read full exactly
 * when the year is met — `=== 100` iff `remainingNeededPoints === 0`, in both
 * directions.
 *
 * The clamp is load-bearing, and more so since the year stopped rounding: a
 * sub-day surplus — 20 stamped against 19.8 owed — computes 101, where the old
 * `ceil` produced exactly 100.
 *
 * `× POINTS_PER_DAY × 100` to keep the algebra legible: days to
 * points, then points to percent. The floor cannot be off by one at these
 * magnitudes — the numerator is at most ~5.2e6, so a non-integral quotient sits
 * at least `1/P ≈ 2e-5` from an integer, orders of magnitude above double
 * epsilon.
 */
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

/**
 * Points as a counted noun: `200` → "1 day", `40` → "0.2 days",
 * `500` → "2.5 days".
 *
 * Replaces the whole-number `plural` this file used to carry. Every quantity it
 * counts is points now, so the singular is keyed off exactly POINTS_PER_DAY points rather
 * than off `=== 1`: a 0.2 is plural, and only a whole single day is not. That
 * rule already existed inline in fyVerdict's month-remainder branch; this is
 * the one definition of it.
 */
const dayCount = (points: number, one: string, many: string) =>
  `${formatDays(points)} ${points === POINTS_PER_DAY ? one : many}`;

/**
 * The one sentence saying what the financial year still owes.
 *
 * Takes the whole `MonthStats` rather than its `remainingPoints` number: the
 * month's shortfall and the year's are different quantities, and since the year
 * stopped rounding they are in the same unit too — so a bare-number parameter
 * would take `fy.remainingNeededPoints` without complaint and print a plausible
 * wrong sentence, with no unit mismatch left to make it look wrong. `FyStats`
 * is not assignable to `MonthStats`, so it cannot.
 *
 * Copy lives here rather than in the component because Vitest runs without a
 * DOM: nine branches are worth asserting, and in JSX they could not be.
 */
export function fyVerdict(fy: FyStats, monthStats: MonthStats): string {
  // Only the branches that name the year carry this: "FY2027 fully covered"
  // from two months of data is a false claim, and the block's header line is
  // not the claim — this sentence is.
  const windowNote = fy.isPartialWindow
    ? ` (counted from ${formatMonth(fy.windowStartMonth)})`
    : "";

  if (fy.balancePoints > 0) {
    const ahead = `${dayCount(fy.balancePoints, "day", "days")} ahead`;
    // `isFinalMonth` is a month comparison — monthKey === fyEndMonth — not a
    // statement about time. Nothing here reads a clock, so eleven presses of
    // the next-month arrow land in this branch for a July that has not
    // happened. What is true either way is that the window now spans all
    // twelve months, so the figures are the full year's rather than a
    // year-to-date slice. Never word these three as if the year had ended.
    if (fy.isFinalMonth)
      return `${ahead} — FY${fy.fy} fully covered${windowNote}.`;
    // The claim holds because cumulativeRequiredPoints already includes the
    // displayed month's whole requirement: a non-negative balancePoints means
    // the month's remaining days are paid for. Do not "fix" the apparent
    // contradiction of "1 day ahead" next to "9 remaining days are covered".
    //
    // Points, not the fractional day: the month's shortfall can be 0.2, so
    // both the comparison and the number formatting have to be exact.
    //
    // fyCarryNote stays silent whenever this sentence fires, because this one
    // already accounts for the month's remainder. Reword the "covered" clause
    // and the remainder goes unexplained — change both or neither.
    if (monthStats.remainingPoints > 0) {
      return `${ahead} — this month's ${dayCount(
        monthStats.remainingPoints,
        "remaining day is",
        "remaining days are"
      )} covered.`;
    }
    return `${ahead} — banked toward later months.`;
  }

  // After the surplus branch, deliberately: a 0% target period or a month of
  // leave reaches a zero requirement with days still banked, and the surplus is
  // then the news. Reachable only with balancePoints === 0, since balancePoints
  // equals cumulativeOffice × POINTS_PER_DAY when nothing is required — so no branch below
  // is shadowed.
  // Worded without naming a cause OR an eligibility count: a mandate, a month of
  // leave, and a 0% period all land here, and the last one has eligible days that
  // were counted and then weighted to zero.
  if (fy.cumulativeRequiredPoints === 0) {
    return "No requirement — the year owes nothing.";
  }

  if (fy.balancePoints === 0) {
    if (fy.isFinalMonth)
      return `Level — FY${fy.fy} covered exactly${windowNote}.`;
    // The month's remainder is paid for at exactly level too, for the same
    // reason the surplus branch above gives: the year's total already includes
    // the displayed month's whole requirement, so a zero balance leaves nothing
    // outstanding. Said out loud because fyCarryNote is silent here as well —
    // the year is not owed — and without this clause nothing on screen would
    // explain the month's "0.2 to go".
    if (monthStats.remainingPoints > 0) {
      return `Level — this month's ${dayCount(
        monthStats.remainingPoints,
        "remaining day is",
        "remaining days are"
      )} covered, with nothing banked.`;
    }
    return "Level — no days banked.";
  }

  const owed = -fy.balancePoints;
  return fy.isFinalMonth
    ? `${dayCount(owed, "office day", "office days")} short of FY${fy.fy}'s full year${windowNote}.`
    : `${dayCount(owed, "more office day", "more office days")} needed to be level.`;
}

/**
 * Where a month's unpaid fraction went, or `null` when there is nothing to
 * explain.
 *
 * Null unless the month has a remainder **and** the year is still owed. The
 * second condition is not redundant: when the year is ahead, `fyVerdict`
 * already reports the month's remainder as covered, and a note insisting it is
 * still owed would argue with the sentence directly above it on screen.
 *
 * Not a clause bolted onto fyVerdict's nine branches — most of them have no
 * month remainder to speak about, and the two that do already say their piece.
 * A separate function is also a separate assertion.
 *
 * Names the year twice and, unlike fyVerdict's covered/short branches, appends
 * no `(counted from …)` qualifier for a partial window — deliberately, not an
 * omission. This sentence makes no claim about the year being covered or
 * short, only about where a shortfall went, so there is no year-completeness
 * claim here for a partial window to qualify. The block's header line above it
 * on screen already discloses the window. Add the qualifier and a reader would
 * reasonably infer this sentence is asserting something about year completion
 * that it never was.
 *
 * Copy lives here rather than in the component for the reason fyVerdict's does:
 * Vitest runs without a DOM, so a string assembled inside JSX cannot be
 * asserted.
 */
export function fyCarryNote(
  fy: FyStats,
  monthStats: MonthStats
): string | null {
  if (monthStats.remainingPoints === 0) return null;
  if (fy.remainingNeededPoints === 0) return null;

  const unworkedClause = `${dayCount(
    monthStats.remainingPoints,
    "day",
    "days"
  )} this month left unworked`;

  // `isFinalMonth` is a month comparison — monthKey === fyEndMonth — and reads
  // no clock, so this branch is reachable for a July that has not happened.
  // "July is the year's last month" is true either way; "the year ended short"
  // is not. July is spelled out rather than derived because FY_START_MONTH is
  // what makes it the last month — change that constant and this string lies.
  if (fy.isFinalMonth) {
    return `Shortfalls carry, but only within the year — FY${fy.fy}'s total above already counts the ${unworkedClause}, and July is the year's last month, so no later month can settle the shortfall.`;
  }
  return `Shortfalls carry — FY${fy.fy}'s total above already counts the ${unworkedClause}. Next month's target does not change; a later month in the year can settle the shortfall.`;
}
