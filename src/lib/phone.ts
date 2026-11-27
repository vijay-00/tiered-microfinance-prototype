import { PHONE_PATTERN } from '@/domain/types';

/**
 * A mobile number as someone types it, in any spacing, with or without +91,
 * as the register keeps it: +91 98765 43210. Undefined unless it is ten
 * digits starting 6 to 9, as every Indian mobile number does.
 */
export function normalisePhone(text: string): string | undefined {
  let digits = text.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return undefined;
  const phone = `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  return PHONE_PATTERN.test(phone) ? phone : undefined;
}
