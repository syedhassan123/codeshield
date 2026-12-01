/** Local-hour greeting. 05–11 morning, 12–16 afternoon, otherwise evening. */
export function greetingForHour(hour: number) {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}
