import { compareISO } from './dates';
import { formatPaise } from './money';
import type { ID, ISODate, Pool, Society, User } from './types';
import { societyShortName } from './types';
import { isFederationBook } from './types';
import type { WorldState } from './world';

/**
 * What has happened lately, newest first, for the dashboards' "Recent
 * activities". Rebuilt from the world itself: applications, visits,
 * decisions, batches, sanctions, payouts, payments and remittances, each
 * with the person named by role first.
 */

export type ActivityKind = 'APPLIED' | 'VISITED' | 'DECIDED' | 'SENT' | 'SANCTIONED' | 'PAID_OUT' | 'PAID' | 'REMITTED';

export interface Activity {
  readonly on: ISODate;
  readonly kind: ActivityKind;
  readonly title: string;
  readonly text: string;
  /** Two letters for the avatar: FO, SS, AO, SM, FM. */
  readonly badge: string;
}

/** Within a day, the later step of the ladder first. */
const ORDER: Record<ActivityKind, number> = { REMITTED: 0, PAID: 1, PAID_OUT: 2, SANCTIONED: 3, SENT: 4, DECIDED: 5, VISITED: 6, APPLIED: 7 };

function roleOf(state: WorldState, user: User | undefined): { label: string; badge: string } {
  switch (user?.role) {
    case 'LOAN_OFFICER':
      return { label: 'Field Officer', badge: 'FO' };
    case 'SECRETARY':
      return { label: 'Society Secretary', badge: 'SS' };
    case 'APEX_OFFICER':
      return { label: 'Apex Officer', badge: 'AO' };
    case 'MEMBER': {
      const book = isFederationBook(state.societies.find((s) => s.id === user.societyId));
      return book ? { label: 'Federation member', badge: 'FM' } : { label: 'Society member', badge: 'SM' };
    }
    default:
      return { label: user?.title ?? 'Someone', badge: (user?.name ?? '?').slice(0, 2).toUpperCase() };
  }
}

const firstName = (name: string) => name.replace(/^(Dr|Mr|Mrs|Ms)\.? /, (m) => m).split(' ').slice(0, name.startsWith('Dr') ? 2 : 1).join(' ');

/** The latest happenings, for one society's books or, without one, the whole network. */
export function recentActivity(state: WorldState, options: { societyId?: ID; limit?: number } = {}): Activity[] {
  const { societyId, limit = 5 } = options;
  const mine = (id: ID) => societyId === undefined || id === societyId;
  const user = (id: ID) => state.users.find((u) => u.id === id);
  const memberName = (id: ID) => state.members.find((m) => m.id === id)?.name ?? id;
  const memberRole = (id: ID) => {
    const member = state.members.find((m) => m.id === id);
    return isFederationBook(state.societies.find((s) => s.id === member?.societyId)) ? { label: 'Federation member', badge: 'FM' } : { label: 'Society member', badge: 'SM' };
  };
  const by = (id: ID) => {
    const u = user(id);
    const role = roleOf(state, u);
    return { name: `${role.label} ${firstName(u?.name ?? id)}`, badge: role.badge };
  };
  const out: Activity[] = [];

  for (const a of state.applications) {
    if (!mine(a.societyId)) continue;
    const m = memberRole(a.memberId);
    out.push({ on: a.appliedOn, kind: 'APPLIED', title: 'Application received', text: `${m.label} ${firstName(memberName(a.memberId))} asked for ${formatPaise(a.requestedAmount)}`, badge: m.badge });
    if (a.fieldVisit) {
      const who = by(a.fieldVisit.officerId);
      out.push({ on: a.fieldVisit.on, kind: 'VISITED', title: 'Field visit done', text: `${who.name} visited ${firstName(memberName(a.memberId))}`, badge: who.badge });
    }
    if (a.decision) {
      const who = by(a.decision.by);
      const approved = a.decision.outcome === 'APPROVED';
      out.push({
        on: a.decision.on,
        kind: 'DECIDED',
        title: approved ? 'Loan approved' : 'Loan turned down',
        text: approved ? `${who.name} approved ${formatPaise(a.decision.sanctionedAmount)} for ${firstName(memberName(a.memberId))}` : `${who.name} turned down ${firstName(memberName(a.memberId))}`,
        badge: who.badge,
      });
    }
  }
  for (const p of state.pools) {
    if (!mine(p.societyId)) continue;
    const secretary = state.users.find((u) => u.role === 'SECRETARY' && u.societyId === p.societyId);
    if (p.submittedOn) {
      const who = secretary ? by(secretary.id) : { name: 'The society', badge: 'SS' };
      out.push({ on: p.submittedOn, kind: 'SENT', title: 'Batch sent up', text: `${who.name} sent ${shortRef(p)} for ${formatPaise(p.requestedAmount)}`, badge: who.badge });
    }
    if (p.apexReview) {
      const who = by(p.apexReview.officerId);
      const yes = p.apexReview.decision === 'SANCTIONED';
      out.push({ on: p.apexReview.on, kind: 'SANCTIONED', title: yes ? 'Funds sanctioned' : 'Batch declined', text: `${who.name} ${yes ? 'sanctioned' : 'declined'} ${shortRef(p)}`, badge: who.badge });
    }
  }
  for (const l of Object.values(state.loans)) {
    if (!mine(l.loan.societyId)) continue;
    const m = memberRole(l.loan.memberId);
    out.push({ on: l.loan.disbursedOn, kind: 'PAID_OUT', title: 'Loan paid out', text: `${formatPaise(l.loan.principal)} to ${m.label} ${firstName(memberName(l.loan.memberId))}`, badge: m.badge });
    for (const r of l.receipts) {
      if (r.source === 'ADVANCE') continue;
      out.push({ on: r.receivedOn, kind: 'PAID', title: 'Payment received', text: `${m.label} ${firstName(memberName(l.loan.memberId))} paid ${formatPaise(r.amount)}${r.mode === 'UPI' ? ' by UPI' : ''}`, badge: m.badge });
    }
  }
  for (const t of Object.values(state.tranches)) {
    if (!mine(t.tranche.societyId)) continue;
    const society: Society | undefined = state.societies.find((s) => s.id === t.tranche.societyId);
    for (const r of t.remittances) {
      if (r.interestPaid + r.principalPaid === 0) continue;
      const who = by(r.recordedBy);
      out.push({ on: r.paidOn, kind: 'REMITTED', title: 'Repaid the federation', text: `${who.name} sent ${formatPaise(r.interestPaid + r.principalPaid)} from ${societyShortName(society) ?? 'the society'}`, badge: who.badge });
    }
  }
  return out.sort((a, b) => compareISO(b.on, a.on) || ORDER[a.kind] - ORDER[b.kind]).slice(0, limit);
}

/** MET/BATCH/2026-27/02 reads as MET/BATCH/02. */
export function shortRef(pool: Pick<Pool, 'reference'>): string {
  return pool.reference.replace(/\/\d{4}-\d{2}\//, '/');
}

export type BatchStatus = 'WAITING' | 'SANCTIONED' | 'DECLINED' | 'PAID_OUT' | 'BUILDING';

export interface BatchRow {
  readonly pool: Pool;
  readonly society: string;
  readonly members: number;
  readonly status: BatchStatus;
}

/** Batches societies have sent the federation, newest first. */
export function recentBatches(state: WorldState, limit = 5): BatchRow[] {
  return state.pools
    .filter((p) => p.submittedOn)
    .sort((a, b) => compareISO(b.submittedOn!, a.submittedOn!))
    .slice(0, limit)
    .map((pool) => ({
      pool,
      society: societyShortName(state.societies.find((s) => s.id === pool.societyId)) ?? pool.societyId,
      members: pool.applicationIds.length,
      status:
        pool.status === 'SUBMITTED' || pool.status === 'UNDER_APEX_REVIEW'
          ? 'WAITING'
          : pool.status === 'SANCTIONED'
            ? 'SANCTIONED'
            : pool.status === 'DECLINED'
              ? 'DECLINED'
              : pool.status === 'OPEN' || pool.status === 'READY'
                ? 'BUILDING'
                : 'PAID_OUT',
    }));
}
