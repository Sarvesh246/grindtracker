/** The watch displays one decimal place. Reject steps it can't display faithfully. */
export function parseWatchWeightStep(input: string): number | null {
  const trimmed = input.trim()
  if (!/^\d+(?:[.,]\d)?$/.test(trimmed)) return null
  const step = Number(trimmed.replace(',', '.'))
  return step >= 0.1 && step <= 100 ? step : null
}
