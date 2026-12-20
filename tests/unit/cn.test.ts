import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils/cn';

describe('cn', () => {
  it('joins truthy class names with a single space', () => {
    expect(cn('list-row', 'list-row--selected')).toBe('list-row list-row--selected');
  });

  it('ignores false, null and undefined', () => {
    expect(cn('base', false, null, undefined, 'extra')).toBe('base extra');
  });

  it('returns an empty string when nothing is provided', () => {
    expect(cn()).toBe('');
  });
});
