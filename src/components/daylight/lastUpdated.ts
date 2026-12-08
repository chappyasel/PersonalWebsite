/**
 * The hero line's date: "Last updated September 2026". Month and year in
 * UTC, which is what the server renders on Vercel, so a sync stamped late on
 * a month's last day reads the same on the site and in the iOS app.
 */
export function lastUpdatedLabel(iso: string): string {
  const date = new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return `Last updated ${date}`;
}
