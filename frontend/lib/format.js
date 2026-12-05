// International (English) number format: comma for thousands, period for
// decimals (e.g. $5,200.00), whatever currency is being displayed.
export function formatCurrency(amount, currency = 'IDR') {
  if (amount === null || amount === undefined) return '-'
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2
    }).format(amount)
  } catch {
    return `${amount} ${currency}`
  }
}

// Same grouping convention as formatCurrency, without a currency symbol —
// for chart axis ticks where a repeated currency symbol on every label
// would just be clutter.
export function formatNumber(amount) {
  if (amount === null || amount === undefined) return '-'
  return new Intl.NumberFormat('en-US').format(amount)
}

// Asset quantities are stored with 8 decimal places; trailing zeros are
// dropped (1200.00000000 → 1,200) but up to 8 digits are kept, so a small
// crypto amount like 0.00012345 BTC isn't rounded away.
export function formatQuantity(quantity) {
  if (quantity === null || quantity === undefined) return '-'
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(Number(quantity))
}

export function formatPercent(value) {
  if (value === null || value === undefined) return '-'
  return `${value}%`
}

// Short axis labels for narrow charts: 20,266,317 → "20.3M", 582,397 → "582.4K".
export function formatCompact(amount) {
  if (amount === null || amount === undefined) return '-'
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(amount)
}
