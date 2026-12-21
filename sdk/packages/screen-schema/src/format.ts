import type { Format } from './components.js';

function fmtDate(value: unknown, locale: string, timeZone: string, options: Intl.DateTimeFormatOptions) {
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(d);
}

/** The same words on every platform: a raw value, shown by its format, for a locale and a time zone. */
export function formatValue(value: unknown, format: Format | undefined, locale = 'en-US', timeZone = 'UTC'): string {
  if (value === null || value === undefined || value === '') return '';
  switch (format) {
    case 'number':
      return typeof value === 'number' ? new Intl.NumberFormat(locale).format(value) : String(value);
    case 'money':
      return typeof value === 'number' ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(value) : String(value);
    case 'distance':
      return typeof value === 'number' ? `${new Intl.NumberFormat(locale).format(value)} mi` : String(value);
    case 'date':
      return fmtDate(value, locale, timeZone, { dateStyle: 'medium' });
    case 'dateTime':
      return fmtDate(value, locale, timeZone, { dateStyle: 'medium', timeStyle: 'short' });
    case 'yesNo':
      return value ? 'Yes' : 'No';
    default:
      return String(value);
  }
}
