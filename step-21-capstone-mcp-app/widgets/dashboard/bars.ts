/**
 * A bar's length beside the longest one, as a CSS width. Anything above zero keeps a sliver, so it doesn't look like
 * nothing; zero draws nothing.
 */
export function shareOf(size: number, bars: readonly { size: number }[]): string {
  const longest = Math.max(...bars.map((bar) => bar.size));
  if (size <= 0 || longest <= 0) return "0%";
  return `${Math.max(1, Math.round((size / longest) * 1000) / 10)}%`;
}
