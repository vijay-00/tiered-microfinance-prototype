import type { ID, Member } from './types';
import { isFederationBook } from './types';
import type { WorldState } from './world';

/**
 * A part of the network, as picked on the federation's map: some societies,
 * and of the federation's own book only the members who live there. Every
 * read model works unchanged on the world cut down to it, so a district or a
 * society gets the same dashboard, figures and drill-downs as the whole.
 */
export interface AreaPick {
  /** The societies kept, the federation's own book among them when it lends there. */
  readonly societies: ReadonlySet<ID>;
  /** Of the federation's own book, only these members; every member of a society kept is kept. */
  readonly members?: ReadonlySet<ID>;
}

const pickRecord = <T>(record: Readonly<Record<ID, T>>, keep: (value: T, id: ID) => boolean): Record<ID, T> =>
  Object.fromEntries(Object.entries(record).filter(([id, value]) => keep(value, id)));

/** The world as it stands within an area: its societies, members, applications, loans, batches and books. */
export function scopeWorld(state: WorldState, pick: AreaPick): WorldState {
  const books = new Set(state.societies.filter((s) => isFederationBook(s)).map((s) => s.id));
  const keepMember = (m: Member) =>
    pick.societies.has(m.societyId) && (!pick.members || !books.has(m.societyId) || pick.members.has(m.id));
  const members = state.members.filter(keepMember);
  const kept = new Set(members.map((m) => m.id));
  const within = (societyId: ID, memberId: ID) => pick.societies.has(societyId) && kept.has(memberId);
  return {
    ...state,
    societies: state.societies.filter((s) => pick.societies.has(s.id)),
    members,
    applications: state.applications.filter((a) => within(a.societyId, a.memberId)),
    pools: state.pools.filter((p) => pick.societies.has(p.societyId)),
    joinRequests: state.joinRequests.filter((r) => pick.societies.has(r.societyId)),
    loans: pickRecord(state.loans, (l) => within(l.loan.societyId, l.loan.memberId)),
    tranches: pickRecord(state.tranches, (t) => pick.societies.has(t.tranche.societyId)),
    journals: pickRecord(state.journals, (_, id) => pick.societies.has(id)),
  };
}
