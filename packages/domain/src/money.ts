/**
 * Money display. Amounts are integer minor units ("cents"; paisa for PKR).
 * The currency comes from SystemSetting `money.currency` (default PKR, owner
 * decision 2026-11-28) and is passed in, never assumed here.
 *
 * Grouping is done by hand rather than with Intl so the output is identical
 * on the server, in the browser and inside the remittance PDF.
 */

/** Display symbols for currencies with a conventional local prefix. */
const SYMBOLS: Readonly<Record<string, string>> = { PKR: 'Rs' };

function group(whole: bigint): string {
  return whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats an amount in minor units.
 * - PKR: "Rs 12,500"; paisa only when present: "Rs 12,500.50".
 * - Other ISO codes: code prefix and two decimals: "USD 1,234.56".
 * - Currency unset (null): the bare amount with two decimals.
 */
export function formatMoney(cents: number, currency: string | null): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError('money must be integer minor units');
  const sign = cents < 0 ? '-' : '';
  const abs = BigInt(Math.abs(cents));
  const whole = group(abs / 100n);
  const fraction = String(abs % 100n).padStart(2, '0');
  const symbol = currency === null ? undefined : SYMBOLS[currency];
  if (symbol !== undefined) {
    return `${sign}${symbol} ${whole}${fraction === '00' ? '' : `.${fraction}`}`;
  }
  const amount = `${sign}${whole}.${fraction}`;
  return currency ? `${currency} ${amount}` : amount;
}
