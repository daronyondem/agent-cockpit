import { contractError } from './validation';

/** Model IDs are opaque: validate without trimming, coercing, or interpreting them. */
export function validateProfileMetadataModel(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim() || value.length > 500 || /[\x00-\x1f\x7f]/.test(value)) {
    contractError('model must be a nonempty string of at most 500 characters without control characters');
  }
  return value;
}
