// Labels for the points of a trend. All dates are in UTC, like the buckets of the Worker.
import type { GenreTrendPoint, TrendBucket } from "./api";

export const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const longMonthFormat = new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" });

/** The long label of one point, for example "March" or "the week of Mar 2". */
export function longPointLabel(point: GenreTrendPoint, bucket: TrendBucket) {
  return bucket === "month" ? longMonthFormat.format(point.start * 1000) : `the week of ${dayFormat.format(point.start * 1000)}`;
}
