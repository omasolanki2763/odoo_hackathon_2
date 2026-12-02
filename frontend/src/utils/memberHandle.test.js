import { describe, it, expect } from 'vitest';
import { memberHandle } from './memberHandle';

describe('memberHandle', () => {
  it('returns @handle and profile route for active members', () => {
    expect(memberHandle('mia_rewears')).toEqual({
      label: '@mia_rewears',
      href: '/members/mia_rewears',
    });
  });

  it('URI-encodes special characters in the profile href', () => {
    expect(memberHandle('alice smith+1')).toEqual({
      label: '@alice smith+1',
      href: '/members/alice%20smith%2B1',
    });
  });

  it('returns Former member with null href for deleted accounts', () => {
    expect(memberHandle('del_507f1f77bcf86cd799439011')).toEqual({
      label: 'Former member',
      href: null,
    });
    expect(memberHandle('DEL_507f1f77bcf86cd799439011')).toEqual({
      label: 'Former member',
      href: null,
    });
  });

  it('returns Former member with null href when username is missing or blank', () => {
    expect(memberHandle(null)).toEqual({ label: 'Former member', href: null });
    expect(memberHandle(undefined)).toEqual({ label: 'Former member', href: null });
    expect(memberHandle('')).toEqual({ label: 'Former member', href: null });
    expect(memberHandle('   ')).toEqual({ label: 'Former member', href: null });
  });
});
