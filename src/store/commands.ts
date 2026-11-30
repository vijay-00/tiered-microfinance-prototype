import { compareISO, financialYear } from '@/domain/dates';
import { collectionsQueue } from '@/domain/servicing';
import { isFederationBook, type AttachedDocument, type ID, type ISODate, type LoanPurpose, type Paise, type PaymentMode } from '@/domain/types';
import type { ReceiptSource } from '@/domain/reconciliation';
import {
  applyEvent,
  nextDueDate,
  nextRemittanceDate,
  positionOf,
  joinRequestOf,
  remittanceDueFor,
  societyOf,
  type WorldEvent,
  type WorldState,
} from '@/domain/world';

/**
 * Turning what someone asked for into a complete event: fresh ids, the next
 * receipt number in the society's series, and who is doing it. The reducer
 * then decides whether it is allowed.
 */

function highest(values: Iterable<string>, pattern: RegExp): number {
  let max = 0;
  for (const value of values) {
    const match = pattern.exec(value);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max;
}

/** The highest number after `prefix` among the values that start with it. */
function highestAfter(values: Iterable<string>, prefix: string): number {
  let max = 0;
  for (const value of values) {
    if (!value.startsWith(prefix)) continue;
    const n = Number(value.slice(prefix.length));
    if (Number.isInteger(n)) max = Math.max(max, n);
  }
  return max;
}

const pad = (n: number) => String(n).padStart(5, '0');

function receiptsOf(world: WorldState) {
  return Object.values(world.loans).flatMap((l) => l.receipts.map((r) => ({ receipt: r, societyId: l.loan.societyId })));
}

/** The next `count` payment ids and receipt numbers for a society, in order. */
export function nextPaymentNumbers(
  world: WorldState,
  societyId: ID,
  count = 1,
): Array<{ paymentId: ID; receiptNo: string }> {
  const all = receiptsOf(world);
  const code = societyOf(world, societyId).code;
  const lastPayment = highest(all.map((x) => x.receipt.id), /^pay_(\d+)$/);
  const lastReceipt = highest(
    all.filter((x) => x.societyId === societyId).map((x) => x.receipt.receiptNo),
    new RegExp(`^${code}/R/(\\d+)$`),
  );
  return Array.from({ length: count }, (_, i) => ({
    paymentId: `pay_${pad(lastPayment + i + 1)}`,
    receiptNo: `${code}/R/${pad(lastReceipt + i + 1)}`,
  }));
}

export function nextRemittanceId(world: WorldState): ID {
  const ids = Object.values(world.tranches).flatMap((t) => t.remittances.map((r) => r.id));
  return `rem_${pad(highest(ids, /^rem_(\d+)$/) + 1)}`;
}

export interface RecordPaymentInput {
  loanId: ID;
  amount: Paise;
  mode: PaymentMode;
  source: ReceiptSource;
  electPrepayment: boolean;
  upiRef?: string;
}

export function paymentEvent(world: WorldState, input: RecordPaymentInput, recordedBy: ID): WorldEvent {
  const loan = world.loans[input.loanId]?.loan;
  if (!loan) throw new Error(`no loan ${input.loanId}`);
  const [numbers] = nextPaymentNumbers(world, loan.societyId);
  return { type: 'PAYMENT_RECEIVED', on: world.clock, ...numbers!, ...input, recordedBy };
}

export interface PayAdvanceInput {
  trancheId: ID;
  amount: Paise;
}

export function advanceEvent(world: WorldState, input: PayAdvanceInput, recordedBy: ID): WorldEvent {
  const count = world.journals[world.tranches[input.trancheId]!.tranche.societyId]!.filter((e) => e.sourceType === 'ADVANCE_REMITTANCE').length;
  return { type: 'ADVANCE_REMITTED', on: world.clock, advanceId: `adv_${pad(count + 1)}`, ...input, recordedBy };
}

export interface RecordRemittanceInput {
  trancheId: ID;
  dueOn: ISODate;
  interestPaid: Paise;
  principalPaid: Paise;
}

export function remittanceEvent(world: WorldState, input: RecordRemittanceInput, recordedBy: ID): WorldEvent {
  return {
    type: 'REMITTANCE_RECORDED',
    on: world.clock,
    remittanceId: nextRemittanceId(world),
    ...input,
    recordedBy,
  };
}

/** A receipt in full, in cash, for every instalment that fell due today. */
export function dueTodayEvents(world: WorldState, societyId: ID, recordedBy: ID): WorldEvent[] {
  const due = collectionsQueue(world, societyId).dueToday;
  const numbers = nextPaymentNumbers(world, societyId, due.length);
  return due.map((row, i) => ({
    type: 'PAYMENT_RECEIVED' as const,
    on: world.clock,
    ...numbers[i]!,
    loanId: row.loanId,
    amount: row.amountDue,
    mode: 'CASH' as const,
    source: 'CASH' as const,
    electPrepayment: false,
    recordedBy,
  }));
}

/**
 * Who records money for these books: the society's secretary, or on the
 * federation's own book of direct members, its apex officer.
 */
export function deskOf(state: WorldState, societyId: ID): ID | undefined {
  const book = state.societies.find((s) => s.id === societyId)?.kind === 'FEDERATION';
  return state.users.find((u) => (book ? u.role === 'APEX_OFFICER' : u.role === 'SECRETARY' && u.societyId === societyId))?.id;
}

/**
 * The clock moved to `to`. Money a member paid ahead meets each instalment on
 * the day it falls due, so paying early never turns into paying late.
 */
export function clockEvents(world: WorldState, to: ISODate): WorldEvent[] {
  const events: WorldEvent[] = [];
  let state = world;
  const emit = (event: WorldEvent) => {
    state = applyEvent(state, event);
    events.push(event);
  };
  const holders = Object.values(world.loans).filter(
    (l) => l.loan.status === 'ACTIVE' && positionOf(world, l.loan.id).unappliedReceipts > 0,
  );
  const days = [...new Set(holders.flatMap((l) => l.schedule.map((r) => r.dueOn)))]
    .filter((day) => compareISO(day, world.clock) > 0 && compareISO(day, to) <= 0)
    .sort(compareISO);
  for (const day of days) {
    emit({ type: 'CLOCK_ADVANCED', to: day });
    for (const { loan } of holders) {
      const position = positionOf(state, loan.id);
      const amount = Math.min(position.unappliedReceipts, position.totalDueNow);
      const secretary = deskOf(state, loan.societyId);
      if (amount > 0 && secretary) {
        emit(paymentEvent(state, { loanId: loan.id, amount, mode: 'CASH', source: 'ADVANCE', electPrepayment: false }, secretary));
      }
    }
  }
  if (days.at(-1) !== to) events.push({ type: 'CLOCK_ADVANCED', to });
  return events;
}

/**
 * The world carried forward to `until`, as an ordinary month would go: on
 * each due date every member who is current pays their instalment, and each
 * society remits in full what its tranches owe the federation. Members
 * already behind stay behind, so a scenario's story survives the move; the
 * secretary records each of them as they catch up. Returns the events and the
 * world they lead to, applied through the reducer like anything else.
 */
export function catchUpEvents(world: WorldState, until: ISODate): { events: WorldEvent[]; world: WorldState } {
  const events: WorldEvent[] = [];
  let state = world;
  const emit = (event: WorldEvent) => {
    state = applyEvent(state, event);
    events.push(event);
  };
  const secretaryOf = (societyId: ID) => deskOf(state, societyId);

  for (let day = nextDueDate(state); day && compareISO(day, until) <= 0; day = nextDueDate(state)) {
    emit({ type: 'CLOCK_ADVANCED', to: day });
    for (const society of state.societies) {
      const secretary = secretaryOf(society.id);
      if (secretary) dueTodayEvents(state, society.id, secretary).forEach(emit);
    }
    for (const entry of Object.values(state.tranches)) {
      if (nextRemittanceDate(state, entry.tranche.id) !== day) continue;
      const secretary = secretaryOf(entry.tranche.societyId);
      if (!secretary) continue;
      const due = remittanceDueFor(state, entry.tranche.id, day);
      emit(
        remittanceEvent(
          state,
          { trancheId: entry.tranche.id, dueOn: day, interestPaid: due.interestDue, principalPaid: due.principalDue },
          secretary,
        ),
      );
    }
  }
  if (compareISO(state.clock, until) < 0) emit({ type: 'CLOCK_ADVANCED', to: until });
  return { events, world: state };
}

// ---------------------------------------------------------------------------
// Origination
// ---------------------------------------------------------------------------

export function nextApplicationId(world: WorldState): ID {
  return `app_${String(highest(world.applications.map((a) => a.id), /^app_(\d+)$/) + 1).padStart(3, '0')}`;
}

export function nextPoolId(world: WorldState): ID {
  return `pool_${String(highest(world.pools.map((p) => p.id), /^pool_(\d+)$/) + 1).padStart(2, '0')}`;
}

/**
 * MET/BATCH/2026-27/03: the society's batches are numbered afresh each
 * financial year. Batches were once called pools, and the numbering carries
 * on from any MET/POOL/ reference of the same year, so none repeats.
 */
export function nextPoolReference(world: WorldState, societyId: ID): string {
  const { code } = societyOf(world, societyId);
  const year = financialYear(world.clock);
  const references = world.pools.map((p) => p.reference);
  const last = Math.max(
    highestAfter(references, `${code}/BATCH/${year}/`),
    highestAfter(references, `${code}/POOL/${year}/`),
  );
  return `${code}/BATCH/${year}/${String(last + 1).padStart(2, '0')}`;
}

export function nextTrancheId(world: WorldState): ID {
  return `trn_${String(highest(Object.keys(world.tranches), /^trn_(\d+)$/) + 1).padStart(2, '0')}`;
}

/** TNCHF/SAN/2026-27/022: the federation numbers its sanctions across all societies. */
export function nextSanctionRef(world: WorldState): string {
  const prefix = `${world.federation.shortName}/SAN/${financialYear(world.clock)}/`;
  const last = highestAfter(Object.values(world.tranches).map((t) => t.tranche.sanctionRef), prefix);
  return `${prefix}${String(last + 1).padStart(3, '0')}`;
}

/** loan_042 for app_042, so a loan can be traced to its application at a glance. */
export function loanIdFor(world: WorldState, applicationId: ID, taken: ReadonlySet<ID> = new Set()): ID {
  const suffix = /^app_(\d+)$/.exec(applicationId)?.[1];
  const preferred = suffix ? `loan_${suffix}` : undefined;
  if (preferred && !world.loans[preferred] && !taken.has(preferred)) return preferred;
  const ids = [...Object.keys(world.loans), ...taken];
  return `loan_${String(highest(ids, /^loan_(\d+)$/) + 1).padStart(3, '0')}`;
}

export interface SubmitApplicationInput {
  memberId: ID;
  requestedAmount: Paise;
  requestedTenureMonths: number;
  purpose: LoanPurpose;
  documents?: AttachedDocument[];
}

export interface FieldVisitInput {
  applicationId: ID;
  lat: number;
  lng: number;
  accuracyMetres: number;
  locationSource: 'GPS' | 'DEMO';
  notes: string;
  documents: AttachedDocument[];
}

export function fieldVisitEvent(world: WorldState, input: FieldVisitInput, recordedBy: ID): WorldEvent {
  return { type: 'FIELD_VISIT_RECORDED', on: world.clock, ...input, recordedBy };
}

export function applicationEvent(world: WorldState, input: SubmitApplicationInput, recordedBy: ID): WorldEvent {
  return {
    type: 'APPLICATION_SUBMITTED',
    on: world.clock,
    applicationId: nextApplicationId(world),
    ...input,
    recordedBy,
  };
}

export interface AppraiseInput {
  applicationId: ID;
  monthlyIncome: Paise;
  existingObligations: Paise;
  recommendedAmount: Paise;
  notes: string;
}

export function appraisalEvent(world: WorldState, input: AppraiseInput, recordedBy: ID): WorldEvent {
  return { type: 'APPLICATION_APPRAISED', on: world.clock, ...input, recordedBy };
}

export interface DecideInput {
  applicationId: ID;
  outcome: 'APPROVED' | 'REJECTED';
  sanctionedAmount: Paise;
  tenureMonths: number;
  reason?: string;
}

export function decisionEvent(world: WorldState, input: DecideInput, recordedBy: ID): WorldEvent {
  return { type: 'APPLICATION_DECIDED', on: world.clock, ...input, recordedBy };
}

export interface SavePoolInput {
  societyId: ID;
  /** Absent to open a new pool. */
  poolId?: ID;
  applicationIds: ID[];
}

/** Opens a pool or changes what an open one holds; submitting adds the status change. */
export function savePoolEvents(
  world: WorldState,
  input: SavePoolInput,
  recordedBy: ID,
  submit: boolean,
): { poolId: ID; events: WorldEvent[] } {
  const on = world.clock;
  const poolId = input.poolId ?? nextPoolId(world);
  const events: WorldEvent[] = input.poolId
    ? [{ type: 'POOL_APPLICATIONS_SET', on, poolId, applicationIds: input.applicationIds, recordedBy }]
    : [
        {
          type: 'POOL_CREATED',
          on,
          poolId,
          reference: nextPoolReference(world, input.societyId),
          applicationIds: input.applicationIds,
          recordedBy,
        },
      ];
  if (submit) events.push({ type: 'POOL_STATUS_CHANGED', on, poolId, to: 'SUBMITTED', recordedBy });
  return { poolId, events };
}

/**
 * The federation paying out an approved loan to one of its own direct members,
 * from its own funds: one disbursement, no batch, no drawdown.
 */
export function directDisburseEvent(
  world: WorldState,
  input: { applicationId: ID; firstDueOn: ISODate },
  recordedBy: ID,
): { loanId: ID; event: WorldEvent } {
  const loanId = loanIdFor(world, input.applicationId, new Set());
  return {
    loanId,
    event: { type: 'LOAN_DISBURSED', on: world.clock, loanId, applicationId: input.applicationId, firstDueOn: input.firstDueOn, recordedBy },
  };
}

export interface RescopeInput {
  poolId: ID;
  method: 'PRO_RATA' | 'REMOVE';
  keep: Array<{ applicationId: ID; amount: Paise }>;
}

export function rescopeEvent(world: WorldState, input: RescopeInput, recordedBy: ID): WorldEvent {
  return { type: 'POOL_RESCOPED', on: world.clock, ...input, recordedBy };
}

export interface SanctionInput {
  poolId: ID;
  sanctionedAmount: Paise;
  wholesaleRateBps: number;
  tenureMonths: number;
  remarks: string;
}

export function sanctionEvent(world: WorldState, input: SanctionInput, recordedBy: ID): WorldEvent {
  return {
    type: 'TRANCHE_SANCTIONED',
    on: world.clock,
    trancheId: nextTrancheId(world),
    sanctionRef: nextSanctionRef(world),
    ...input,
    recordedBy,
  };
}

export interface DrawAndDisburseInput {
  trancheId: ID;
  applicationIds: ID[];
  firstDueOn: ISODate;
}

/**
 * One drawdown for exactly what the chosen loans need beyond cash already
 * drawn and not yet lent, then a disbursement per loan. Dispatched together,
 * so the society never holds federation money it has not lent.
 */
export function drawAndDisburseEvents(
  world: WorldState,
  input: DrawAndDisburseInput,
  recordedBy: ID,
): { drawn: Paise; loanIds: ID[]; events: WorldEvent[] } {
  const entry = world.tranches[input.trancheId];
  if (!entry) throw new Error(`no tranche ${input.trancheId}`);
  const on = world.clock;
  const lent = entry.fundedLoanIds.reduce((t, id) => t + (world.loans[id]?.loan.principal ?? 0), 0);
  const idle = entry.tranche.drawdowns.reduce((t, d) => t + d.amount, 0) - lent;
  const needed = input.applicationIds.reduce(
    (t, id) => t + (world.applications.find((a) => a.id === id)?.decision?.sanctionedAmount ?? 0),
    0,
  );
  const drawn = Math.max(0, needed - idle);
  const events: WorldEvent[] = [];
  if (drawn > 0) events.push({ type: 'TRANCHE_DRAWN', on, trancheId: entry.tranche.id, amount: drawn, recordedBy });
  const taken = new Set<ID>();
  const loanIds = input.applicationIds.map((applicationId) => {
    const loanId = loanIdFor(world, applicationId, taken);
    taken.add(loanId);
    events.push({
      type: 'LOAN_DISBURSED',
      on,
      loanId,
      applicationId,
      trancheId: entry.tranche.id,
      firstDueOn: input.firstDueOn,
      recordedBy,
    });
    return loanId;
  });
  return { drawn, loanIds, events };
}

// ---------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------

export interface JoinInput {
  name: string;
  /** As the register keeps it: +91 98765 43210. */
  phone: string;
  /** A society, or the federation's own book of direct members. */
  societyId: ID;
  /** Aadhaar, PAN, ration card, bank passbook, income proof and photo. */
  documents: AttachedDocument[];
}

/** Someone asks to join: a request for the head, and a login of their own to follow it. */
export function joinRequestEvent(world: WorldState, input: JoinInput): { event: WorldEvent; requestId: ID; userId: ID } {
  const requestId = `join_${String(highest(world.joinRequests.map((r) => r.id), /^join_(\d+)$/) + 1).padStart(3, '0')}`;
  const userId = `usr_join_${String(highest(world.users.map((u) => u.id), /^usr_join_(\d+)$/) + 1).padStart(3, '0')}`;
  return {
    event: { type: 'MEMBER_JOIN_REQUESTED', on: world.clock, requestId, userId, ...input, name: input.name.trim() },
    requestId,
    userId,
  };
}

/**
 * MET-M-0903 for a society's member, numbered on from its register;
 * TNCHF-D-0002 for one of the federation's own direct members.
 */
export function nextMembershipNo(world: WorldState, societyId: ID): string {
  const society = societyOf(world, societyId);
  const prefix = isFederationBook(society) ? `${world.federation.shortName}-D-` : `${society.code}-M-`;
  const last = highestAfter(world.members.map((m) => m.membershipNo), prefix);
  return `${prefix}${String(last + 1).padStart(4, '0')}`;
}

export function nextMemberId(world: WorldState): ID {
  return `mem_${String(highest(world.members.map((m) => m.id), /^mem_(\d+)$/) + 1).padStart(3, '0')}`;
}

export interface AdmitInput {
  requestId: ID;
  village: string;
  occupation: string;
  shareCapital: Paise;
}

export function admitEvent(world: WorldState, input: AdmitInput, recordedBy: ID): { event: WorldEvent; memberId: ID; membershipNo: string } {
  const request = joinRequestOf(world, input.requestId);
  const memberId = nextMemberId(world);
  const membershipNo = nextMembershipNo(world, request.societyId);
  return {
    event: { type: 'MEMBER_ADMITTED', on: world.clock, ...input, memberId, membershipNo, recordedBy },
    memberId,
    membershipNo,
  };
}

export function declineJoinEvent(world: WorldState, requestId: ID, reason: string, recordedBy: ID): WorldEvent {
  return { type: 'MEMBER_JOIN_DECLINED', on: world.clock, requestId, reason, recordedBy };
}
