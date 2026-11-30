import type { AttachedDocument, ID, ISODate, JoinRequest } from './types';
import { isFederationBook, societyShortName } from './types';
import type { WorldState } from './world';

/**
 * Joining, as read models. Someone asks to join with their name, phone
 * number and documents; the head of the society (its secretary, or for the federation's own
 * direct members the apex officer) admits them or turns them down. Until
 * then their login shows where the request stands, and nothing more: they
 * are not a member, so they cannot apply for a loan.
 */

export interface JoinRow {
  readonly id: ID;
  readonly name: string;
  readonly phone: string;
  readonly requestedOn: ISODate;
  /** Their joining documents, as they attached them. */
  readonly documents: readonly AttachedDocument[];
}

/** The requests waiting for this book's head, oldest first. */
export function joinQueue(state: WorldState, societyId: ID): JoinRow[] {
  return state.joinRequests
    .filter((r) => r.societyId === societyId && r.status === 'PENDING')
    .map(({ id, name, phone, requestedOn, documents }) => ({ id, name, phone, requestedOn, documents: documents ?? [] }))
    .sort((a, b) => a.requestedOn.localeCompare(b.requestedOn));
}

export interface JoinStatus {
  readonly request: JoinRequest;
  /** The Chennai Metropolitan Co-operative Housing Society Ltd No.900, or the federation's name. */
  readonly joining: string;
  readonly direct: boolean;
  /** Who decides it: "the Society Secretary", or "the Apex Officer". */
  readonly head: string;
  /** Their name, once someone has decided. */
  readonly decidedBy: string | undefined;
  readonly membershipNo: string | undefined;
}

/** Where a login's request to join stands; undefined for a login that never asked. */
export function joinStatus(state: WorldState, userId: ID): JoinStatus | undefined {
  const request = [...state.joinRequests].reverse().find((r) => r.userId === userId);
  if (!request) return undefined;
  const society = state.societies.find((s) => s.id === request.societyId);
  const direct = isFederationBook(society);
  return {
    request,
    joining: direct ? state.federation.name : (society?.name ?? request.societyId),
    direct,
    head: direct ? 'the Apex Officer' : 'the Society Secretary',
    decidedBy: state.users.find((u) => u.id === request.decidedBy)?.name,
    membershipNo: state.members.find((m) => m.id === request.memberId)?.membershipNo,
  };
}

/**
 * Where someone may ask to join: every society with a secretary to admit
 * them, and the federation directly if it keeps a book, its apex officer
 * admitting.
 */
export function joinChoices(state: WorldState): ReadonlyArray<{ societyId: ID; name: string; short: string; place: string; direct: boolean }> {
  const headed = (s: (typeof state.societies)[number]) =>
    isFederationBook(s) || state.users.some((u) => u.role === 'SECRETARY' && u.societyId === s.id);
  return state.societies.filter(headed).map((s) => {
    const direct = isFederationBook(s);
    return {
      societyId: s.id,
      name: direct ? state.federation.name : s.name,
      short: direct ? 'The federation' : societyShortName(s),
      place: direct ? 'Join the federation directly, as one of its own members' : s.district,
      direct,
    };
  });
}
