/**
 * 2027 Long Weekend Calendar definitions used to highlight holidays, bridge "Take Leave"
 * dates, and extended weekend windows across calendar views.
 */

export type SpecialCalendarDayKind = "holiday" | "leave" | "weekend";

export interface LongWeekendDayEntry {
  /** ISO date in YYYY-MM-DD */
  date: string;
  /** Exact occasion/day label as listed on the 2027 Long Weekend Calendar */
  label: string;
  /** Compact badge text for narrow table headers */
  shortLabel: string;
  kind: SpecialCalendarDayKind;
}

export interface LongWeekendCluster {
  id: string;
  title: string;
  rangeLabel: string;
  startDate: string;
  endDate: string;
  /** Suggested Tape Chart start date so the full break appears cleanly in view */
  jumpDate: string;
  leaveDaysCount: number;
  note?: string;
  days: ReadonlyArray<LongWeekendDayEntry>;
}

export interface SpecialCalendarDay extends LongWeekendDayEntry {
  clusterId: string;
  clusterTitle: string;
  clusterRangeLabel: string;
  clusterTotalDays: number;
  clusterStartDate: string;
  clusterEndDate: string;
}

export const LONG_WEEKEND_2027_CLUSTERS: ReadonlyArray<LongWeekendCluster> = [
  {
    id: "2027-jan-new-year",
    title: "New Year's",
    rangeLabel: "Jan 1–3",
    startDate: "2027-01-01",
    endDate: "2027-01-03",
    jumpDate: "2027-01-01",
    leaveDaysCount: 0,
    days: [
      { date: "2027-01-01", label: "New Year's", shortLabel: "New Year's", kind: "holiday" },
      { date: "2027-01-02", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-01-03", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-jan-makar-sankranti",
    title: "Makar Sankranti",
    rangeLabel: "Jan 14–17",
    startDate: "2027-01-14",
    endDate: "2027-01-17",
    jumpDate: "2027-01-14",
    leaveDaysCount: 1,
    days: [
      { date: "2027-01-14", label: "Makar Sankranti", shortLabel: "Sankranti", kind: "holiday" },
      { date: "2027-01-15", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-01-16", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-01-17", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-jan-republic-day",
    title: "Republic Day",
    rangeLabel: "Jan 23–26",
    startDate: "2027-01-23",
    endDate: "2027-01-26",
    jumpDate: "2027-01-22",
    leaveDaysCount: 1,
    days: [
      { date: "2027-01-23", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-01-24", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-01-25", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-01-26", label: "Republic Day", shortLabel: "Republic", kind: "holiday" }
    ]
  },
  {
    id: "2027-mar-holi-good-friday",
    title: "Holi & Good Friday",
    rangeLabel: "Mar 20–28",
    startDate: "2027-03-20",
    endDate: "2027-03-28",
    jumpDate: "2027-03-19",
    leaveDaysCount: 3,
    days: [
      { date: "2027-03-20", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-03-21", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-03-22", label: "Holi", shortLabel: "Holi", kind: "holiday" },
      { date: "2027-03-23", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-03-24", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-03-25", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-03-26", label: "Good Friday", shortLabel: "Good Fri", kind: "holiday" },
      { date: "2027-03-27", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-03-28", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-apr-ugadi",
    title: "Ugadi",
    rangeLabel: "Apr 3–7",
    startDate: "2027-04-03",
    endDate: "2027-04-07",
    jumpDate: "2027-04-02",
    leaveDaysCount: 2,
    days: [
      { date: "2027-04-03", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-04-04", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-04-05", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-04-06", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-04-07", label: "Ugadi", shortLabel: "Ugadi", kind: "holiday" }
    ]
  },
  {
    id: "2027-apr-rama-navami",
    title: "Rama Navami",
    rangeLabel: "Apr 15–18",
    startDate: "2027-04-15",
    endDate: "2027-04-18",
    jumpDate: "2027-04-14",
    leaveDaysCount: 1,
    days: [
      { date: "2027-04-15", label: "Rama Navami", shortLabel: "Rama Navami", kind: "holiday" },
      { date: "2027-04-16", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-04-17", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-04-18", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-may-bakrid",
    title: "Bakrid",
    rangeLabel: "May 15–17",
    startDate: "2027-05-15",
    endDate: "2027-05-17",
    jumpDate: "2027-05-14",
    leaveDaysCount: 0,
    days: [
      { date: "2027-05-15", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-05-16", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-05-17", label: "Bakrid", shortLabel: "Bakrid", kind: "holiday" }
    ]
  },
  {
    id: "2027-may-buddha-purnima",
    title: "Buddha Purnima",
    rangeLabel: "May 20–23",
    startDate: "2027-05-20",
    endDate: "2027-05-23",
    jumpDate: "2027-05-15",
    leaveDaysCount: 1,
    days: [
      { date: "2027-05-20", label: "Buddha Purnima", shortLabel: "Buddha Pur.", kind: "holiday" },
      { date: "2027-05-21", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-05-22", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-05-23", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-jun-muharram",
    title: "Muharram",
    rangeLabel: "Jun 16–20",
    startDate: "2027-06-16",
    endDate: "2027-06-20",
    jumpDate: "2027-06-15",
    leaveDaysCount: 2,
    days: [
      { date: "2027-06-16", label: "Muharram", shortLabel: "Muharram", kind: "holiday" },
      { date: "2027-06-17", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-06-18", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-06-19", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-06-20", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-aug-independence-raksha",
    title: "Independence Day & Raksha Bandhan",
    rangeLabel: "Aug 14–17",
    startDate: "2027-08-14",
    endDate: "2027-08-17",
    jumpDate: "2027-08-13",
    leaveDaysCount: 1,
    days: [
      { date: "2027-08-14", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-08-15", label: "Independence Day", shortLabel: "Indep. Day", kind: "holiday" },
      { date: "2027-08-16", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-08-17", label: "Raksha Bandhan", shortLabel: "Raksha B.", kind: "holiday" }
    ]
  },
  {
    id: "2027-aug-janmashtami",
    title: "Janmashtami",
    rangeLabel: "Aug 25–29",
    startDate: "2027-08-25",
    endDate: "2027-08-29",
    jumpDate: "2027-08-24",
    leaveDaysCount: 2,
    days: [
      { date: "2027-08-25", label: "Janmashtami", shortLabel: "Janmashtami", kind: "holiday" },
      { date: "2027-08-26", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-08-27", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-08-28", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-08-29", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-oct-diwali",
    title: "Diwali",
    rangeLabel: "Oct 29–31",
    startDate: "2027-10-29",
    endDate: "2027-10-31",
    jumpDate: "2027-10-28",
    leaveDaysCount: 0,
    note: "Links into Nov 1 Karnataka Rajyotsav (4-day weekend Oct 29–Nov 1)",
    days: [
      { date: "2027-10-29", label: "Diwali", shortLabel: "Diwali", kind: "holiday" },
      { date: "2027-10-30", label: "Saturday", shortLabel: "Long Wknd", kind: "weekend" },
      { date: "2027-10-31", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  },
  {
    id: "2027-nov-karnataka-rajyotsav",
    title: "Karnataka Rajyotsav",
    rangeLabel: "Nov 1",
    startDate: "2027-11-01",
    endDate: "2027-11-01",
    jumpDate: "2027-10-28",
    leaveDaysCount: 0,
    note: "Monday after Diwali weekend (Oct 29–Nov 1)",
    days: [
      { date: "2027-11-01", label: "Karnataka Rajyotsav", shortLabel: "Rajyotsav", kind: "holiday" }
    ]
  },
  {
    id: "2027-dec-christmas",
    title: "Christmas",
    rangeLabel: "Dec 24–26",
    startDate: "2027-12-24",
    endDate: "2027-12-26",
    jumpDate: "2027-12-23",
    leaveDaysCount: 1,
    days: [
      { date: "2027-12-24", label: "Take Leave", shortLabel: "Take Leave", kind: "leave" },
      { date: "2027-12-25", label: "Christmas", shortLabel: "Christmas", kind: "holiday" },
      { date: "2027-12-26", label: "Sunday", shortLabel: "Long Wknd", kind: "weekend" }
    ]
  }
];

export const LONG_WEEKEND_2027_DAY_MAP: ReadonlyMap<string, SpecialCalendarDay> = new Map(
  LONG_WEEKEND_2027_CLUSTERS.flatMap(cluster =>
    cluster.days.map(day => [
      day.date,
      {
        ...day,
        clusterId: cluster.id,
        clusterTitle: cluster.title,
        clusterRangeLabel: cluster.rangeLabel,
        clusterTotalDays: cluster.days.length,
        clusterStartDate: cluster.startDate,
        clusterEndDate: cluster.endDate
      }
    ])
  )
);

/** Look up 2027 holiday/bridge-leave/long-weekend metadata for an ISO YYYY-MM-DD date. */
export function getSpecialCalendarDay(isoDate: string): SpecialCalendarDay | undefined {
  return LONG_WEEKEND_2027_DAY_MAP.get(isoDate);
}

/** Format an ISO YYYY-MM-DD date concisely as "Jan 1" in UTC/IST calendar terms without shifting. */
export function formatShortCalendarDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}
