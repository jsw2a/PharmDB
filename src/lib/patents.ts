/** Helpers for Orange Book patent numbers. */

/** "7625884*PED" -> "7625884" */
export const basePatentNo = (patentNo: string) => patentNo.replace(/\*PED$/, '');

/** True for rows that represent pediatric exclusivity attached to a patent. */
export const isPedRow = (patentNo: string) => patentNo.endsWith('*PED');

/**
 * Normalizes user input to an Orange Book patent number, or returns null.
 * Accepts e.g. "7,625,884", "US 7625884 B2", "us7625884", "RE43879", "USRE43879E".
 */
export function normalizePatentQuery(input: string): string | null {
  let s = input.toUpperCase().replace(/[\s,.]/g, '');
  s = s.replace(/\*PED$/, '');
  if (s.startsWith('US')) s = s.slice(2);
  // Strip a trailing kind code (B1, B2, E, E1...).
  const m = /^(RE)?0*(\d{4,8})(?:[A-Z]\d?)?$/.exec(s);
  if (!m) return null;
  const digits = m[2];
  if (m[1]) return `RE${digits}`;
  if (digits.length < 7) return null; // Orange Book utility patents are 7-8 digits.
  return digits;
}

/** Link to the patent on Google Patents (public, no login). */
export function googlePatentsUrl(patentNo: string): string {
  const base = basePatentNo(patentNo);
  return base.startsWith('RE')
    ? `https://patents.google.com/patent/US${base}E`
    : `https://patents.google.com/patent/US${base}`;
}
