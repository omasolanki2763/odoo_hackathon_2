/**
 * Format a member's public handle and profile link safely.
 * Deleted accounts use a reserved "del_" prefix and resolve to a non-linked label.
 *
 * @param {string | null | undefined} username
 * @returns {{ label: string, href: string | null }}
 */
export function memberHandle(username) {
  const trimmed = typeof username === 'string' ? username.trim() : '';

  if (!trimmed || /^del_/i.test(trimmed)) {
    return {
      label: 'Former member',
      href: null,
    };
  }

  return {
    label: `@${trimmed}`,
    href: `/members/${encodeURIComponent(trimmed)}`,
  };
}
