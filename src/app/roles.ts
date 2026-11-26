import type { Role } from '@/domain/types';

/**
 * Which part of the app each role sees. The screens hide what a role cannot
 * reach; what it may change is checked again by the reducer, against the same
 * permission table, so a hand-made event is refused too.
 */

export type Tier = 'society' | 'apex' | 'field' | 'member';

export interface RoleInfo {
  readonly role: Role;
  readonly label: string;
  readonly tier: Tier;
  readonly home: string;
  /** Sees everything in its tier and changes nothing. */
  readonly readOnly: boolean;
  /**
   * Not offered in the demo. The role stays in the domain, since the seed's
   * history names its people, but nobody logs in as it: a member applies for
   * themselves, or the society (the secretary) applies for them.
   */
  readonly hidden?: true;
}

export const ROLES: readonly RoleInfo[] = [
  // In the loan's order up the ladder: the member applies, the field officer
  // visits, the society decides, the federation funds, its owners oversee.
  { role: 'MEMBER', label: 'Member', tier: 'member', home: '/me', readOnly: false },
  { role: 'LOAN_OFFICER', label: 'Field Officer', tier: 'field', home: '/visits', readOnly: false },
  { role: 'SECRETARY', label: 'Society Secretary', tier: 'society', home: '/dashboard', readOnly: false },
  { role: 'APEX_OFFICER', label: 'Apex Officer', tier: 'apex', home: '/apex', readOnly: false },
  { role: 'GENERAL_MANAGER', label: 'General Manager', tier: 'apex', home: '/apex', readOnly: true },
  { role: 'REGISTRAR', label: 'Assistant Registrar', tier: 'apex', home: '/apex', readOnly: true },
  // Kept for the books' history and its read-only checks; not offered in the demo for now.
  { role: 'AUDITOR', label: 'Auditor', tier: 'society', home: '/dashboard', readOnly: true, hidden: true },
];

export function roleInfo(role: Role): RoleInfo {
  return ROLES.find((r) => r.role === role)!;
}

/** The roles the demo lets you log in as. */
export const VISIBLE_ROLES: readonly RoleInfo[] = ROLES.filter((r) => !r.hidden);
