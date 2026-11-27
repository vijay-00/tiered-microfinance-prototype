import type { Role } from './types';

/**
 * Who may do what. The reducer enforces this on every event that names its
 * actor, and the UI reads the same table to hide what a role cannot do, so the
 * two can never disagree.
 */

export type Action =
  | 'SUBMIT_APPLICATION'
  | 'RECORD_FIELD_VISIT'
  | 'APPRAISE_APPLICATION'
  | 'DECIDE_APPLICATION'
  | 'MANAGE_POOL'
  | 'REVIEW_POOL'
  | 'DISBURSE'
  | 'RECORD_PAYMENT'
  | 'RECORD_REMITTANCE'
  | 'ADMIT_MEMBER';

export const PERMISSIONS: Readonly<Record<Action, readonly Role[]>> = {
  // A member may apply for themselves; the reducer refuses an application for anyone else.
  SUBMIT_APPLICATION: ['LOAN_OFFICER', 'SECRETARY', 'MEMBER'],
  RECORD_FIELD_VISIT: ['LOAN_OFFICER'],
  APPRAISE_APPLICATION: ['LOAN_OFFICER', 'SECRETARY'],
  // Above the officer's approval limit only the secretary may decide; see
  // approvalAuthority in machines.ts, which the reducer applies on top.
  DECIDE_APPLICATION: ['LOAN_OFFICER', 'SECRETARY'],
  MANAGE_POOL: ['SECRETARY'],
  // The General Manager and the Assistant Registrar watch and act on the data outside the app; neither has an action here.
  REVIEW_POOL: ['APEX_OFFICER'],
  DISBURSE: ['SECRETARY'],
  // A member may pay their own loan by UPI; the reducer refuses anything else.
  RECORD_PAYMENT: ['LOAN_OFFICER', 'SECRETARY', 'MEMBER'],
  RECORD_REMITTANCE: ['SECRETARY'],
  // The head of the society admits a new member, or turns them down.
  ADMIT_MEMBER: ['SECRETARY'],
};

/** Actions taken for the federation, by people who belong to no society. */
export const APEX_ACTIONS: ReadonlySet<Action> = new Set<Action>(['REVIEW_POOL']);

/**
 * On the federation's own book of direct members the federation is the
 * society: its apex officer does the secretary's part, and the field officer
 * visits its members as they visit the society's. Members act for themselves
 * through the table above. There are no batches or remittances on this book.
 */
export const FEDERATION_BOOK_PERMISSIONS: Readonly<Partial<Record<Action, readonly Role[]>>> = {
  SUBMIT_APPLICATION: ['APEX_OFFICER'],
  RECORD_FIELD_VISIT: ['LOAN_OFFICER'],
  APPRAISE_APPLICATION: ['APEX_OFFICER'],
  DECIDE_APPLICATION: ['APEX_OFFICER'],
  DISBURSE: ['APEX_OFFICER'],
  RECORD_PAYMENT: ['APEX_OFFICER'],
  ADMIT_MEMBER: ['APEX_OFFICER'],
};

/** Whether this role acts for the federation on its own book of direct members. */
export function canOnFederationBook(role: Role, action: Action): boolean {
  return FEDERATION_BOOK_PERMISSIONS[action]?.includes(role) ?? false;
}

/** May this role do this on these books: a society's, or the federation's own. */
export function canOnBook(role: Role, action: Action, federationBook: boolean): boolean {
  return federationBook ? canOnFederationBook(role, action) : can(role, action);
}

export const ACTION_VERBS: Readonly<Record<Action, string>> = {
  SUBMIT_APPLICATION: 'submit an application',
  RECORD_FIELD_VISIT: 'record a field visit',
  APPRAISE_APPLICATION: 'appraise an application',
  DECIDE_APPLICATION: 'decide an application',
  MANAGE_POOL: 'build or submit a batch',
  REVIEW_POOL: 'review a batch',
  DISBURSE: 'draw down or disburse',
  RECORD_PAYMENT: 'record a payment',
  RECORD_REMITTANCE: 'record a remittance',
  ADMIT_MEMBER: 'admit or turn down a new member',
};

export function can(role: Role, action: Action): boolean {
  return PERMISSIONS[action].includes(role);
}
