import { z } from 'zod';

// ---------------------------------------------------------------------------
// Primitives
//
// Money is an integer count of paise everywhere in this codebase. A float rupee
// drifts over a 12-period schedule, the closing balance misses zero, and the
// trial balance stops balancing. Rupees exist only at the formatting boundary.
// ---------------------------------------------------------------------------

/** An integer count of paise. */
export type Paise = number;

/** Basis points per annum: 950 means 9.5% p.a. */
export type Bps = number;

/** A calendar date as 'YYYY-MM-DD'. */
export type ISODate = string;

export const paiseSchema = z.number().int().finite();
export const bpsSchema = z.number().int().min(0).max(100_000);
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected a date as YYYY-MM-DD');

export const idSchema = z.string().min(1);
export type ID = z.infer<typeof idSchema>;

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

export const loanPurposes = [
  'CROP',
  'DAIRY',
  'TRADE',
  'EDUCATION',
  'HOUSING',
  'CONSUMPTION',
  'CONSTRUCTION',
  'MORTGAGE',
  'JEWEL',
  'FD',
] as const;
export const loanPurposeSchema = z.enum(loanPurposes);
export type LoanPurpose = z.infer<typeof loanPurposeSchema>;

/**
 * The loans a society gives today. Jewel and FD are paused, not gone: add them
 * back here to offer them. The earlier purposes stay valid for the seed's history.
 */
export const loanTypes = ['CONSTRUCTION', 'MORTGAGE'] as const satisfies readonly LoanPurpose[];

export const applicationStatuses = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_APPRAISAL',
  'APPROVED',
  'REJECTED',
  'POOLED',
  'DISBURSED',
] as const;
export const applicationStatusSchema = z.enum(applicationStatuses);
export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

export const poolStatuses = [
  'OPEN',
  'READY',
  'SUBMITTED',
  'UNDER_APEX_REVIEW',
  'SANCTIONED',
  'DECLINED',
  'DISBURSED',
  'SERVICING',
  'CLOSED',
] as const;
export const poolStatusSchema = z.enum(poolStatuses);
export type PoolStatus = z.infer<typeof poolStatusSchema>;

export const trancheStatuses = [
  'SANCTIONED',
  'PARTIALLY_DRAWN',
  'DRAWN',
  'SERVICING',
  'CLOSED',
  'DEFAULTED',
] as const;
export const trancheStatusSchema = z.enum(trancheStatuses);
export type TrancheStatus = z.infer<typeof trancheStatusSchema>;

/**
 * Delinquency is deliberately absent from this list. An overdue loan is still
 * ACTIVE; overdue-ness is derived from the schedule, the payments and the
 * clock. Making it a state would mean two sources of truth for one fact.
 */
export const loanStatuses = ['ACTIVE', 'CLOSED', 'FORECLOSED', 'WRITTEN_OFF'] as const;
export const loanStatusSchema = z.enum(loanStatuses);
export type LoanStatus = z.infer<typeof loanStatusSchema>;

export const remittanceStatuses = ['DUE', 'PAID', 'PARTIAL', 'OVERDUE'] as const;
export const remittanceStatusSchema = z.enum(remittanceStatuses);
export type RemittanceStatus = z.infer<typeof remittanceStatusSchema>;

export const paymentModes = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE'] as const;
export const paymentModeSchema = z.enum(paymentModes);
export type PaymentMode = z.infer<typeof paymentModeSchema>;

export const allocationBuckets = [
  'PENAL_INTEREST',
  'FEES',
  'OVERDUE_INTEREST',
  'OVERDUE_PRINCIPAL',
  'CURRENT_INTEREST',
  'CURRENT_PRINCIPAL',
  'ADVANCE',
] as const;
export const allocationBucketSchema = z.enum(allocationBuckets);
export type AllocationBucket = z.infer<typeof allocationBucketSchema>;

export const reconciliationPolicies = ['PASS_THROUGH', 'INDEPENDENT_AMORTISATION'] as const;
export const reconciliationPolicySchema = z.enum(reconciliationPolicies);
export type ReconciliationPolicy = z.infer<typeof reconciliationPolicySchema>;

// ---------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------

export const policySchema = z.object({
  retailRateBps: bpsSchema,
  wholesaleRateBps: bpsSchema,
  /** Charged over and above the retail rate, on overdue amounts only. */
  penalRateBps: bpsSchema,
  poolMinMembers: z.number().int().min(1),
  poolMaxMembers: z.number().int().min(1),
  minTicket: paiseSchema.nonnegative(),
  maxTicket: paiseSchema.nonnegative(),
  officerApprovalLimit: paiseSchema.nonnegative(),
  /** A field officer must visit before the society appraises, and the officer no longer decides. */
  fieldVisitRequired: z.boolean().optional(),
  graceDays: z.number().int().min(0),
  reconciliationPolicy: reconciliationPolicySchema,
  accrualEnabled: z.boolean(),
  allocationOrder: z.array(allocationBucketSchema),
});
export type Policy = z.infer<typeof policySchema>;

export const DEFAULT_POLICY: Policy = {
  retailRateBps: 1150,
  wholesaleRateBps: 950,
  penalRateBps: 200,
  poolMinMembers: 1, // one approved application is enough to go to the federation
  poolMaxMembers: 20,
  minTicket: 500_000, // Rs 5,000
  maxTicket: 50_000_000, // Rs 5,00,000
  officerApprovalLimit: 5_000_000, // Rs 50,000
  graceDays: 7,
  reconciliationPolicy: 'PASS_THROUGH',
  accrualEnabled: false,
  allocationOrder: [
    'PENAL_INTEREST',
    'FEES',
    'OVERDUE_INTEREST',
    'OVERDUE_PRINCIPAL',
    'CURRENT_INTEREST',
    'CURRENT_PRINCIPAL',
    'ADVANCE',
  ],
};

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

export const scheduleRowSchema = z.object({
  loanId: idSchema,
  period: z.number().int().positive(),
  dueOn: isoDateSchema,
  opening: paiseSchema.nonnegative(),
  instalment: paiseSchema.nonnegative(),
  interest: paiseSchema.nonnegative(),
  principal: paiseSchema.nonnegative(),
  closing: paiseSchema.nonnegative(),
  /**
   * First row only, when the loan was paid out before its first full month
   * began: the days from payout to the start of that month. Their interest,
   * actual/365, is in `interest` and `instalment` on top of the month's.
   */
  brokenPeriodDays: z.number().int().positive().optional(),
  brokenPeriodInterest: paiseSchema.nonnegative().optional(),
});
export type ScheduleRow = z.infer<typeof scheduleRowSchema>;

export const loanSchema = z.object({
  id: idSchema,
  applicationId: idSchema,
  memberId: idSchema,
  societyId: idSchema,
  /** Absent on a loan the federation made from its own funds to a direct member. */
  poolId: idSchema.optional(),
  trancheId: idSchema.optional(),
  principal: paiseSchema.positive(),
  rateBps: bpsSchema,
  tenureMonths: z.number().int().positive(),
  disbursedOn: isoDateSchema,
  firstDueOn: isoDateSchema,
  emi: paiseSchema.positive(),
  status: loanStatusSchema,
});
export type Loan = z.infer<typeof loanSchema>;

export const trancheSchema = z.object({
  id: idSchema,
  poolId: idSchema,
  societyId: idSchema,
  federationId: idSchema,
  sanctionRef: z.string().min(1),
  sanctionedAmount: paiseSchema.positive(),
  wholesaleRateBps: bpsSchema,
  tenureMonths: z.number().int().positive(),
  sanctionedOn: isoDateSchema,
  /** The society's own stake. 0 means the tranche funds the pool in full. */
  marginRequirementBps: bpsSchema,
  drawdowns: z.array(z.object({ on: isoDateSchema, amount: paiseSchema.positive() })),
  status: trancheStatusSchema,
});
export type Tranche = z.infer<typeof trancheSchema>;

export const allocationSchema = z.object({
  penalInterest: paiseSchema.nonnegative(),
  fees: paiseSchema.nonnegative(),
  overdueInterest: paiseSchema.nonnegative(),
  overduePrincipal: paiseSchema.nonnegative(),
  currentInterest: paiseSchema.nonnegative(),
  currentPrincipal: paiseSchema.nonnegative(),
  /**
   * Principal not yet due, paid early because the member elected prepayment.
   * Kept apart from `advance` because the two post differently: a prepayment
   * reduces the loan receivable, an advance is a liability held for the member.
   */
  prepaidPrincipal: paiseSchema.nonnegative(),
  advance: paiseSchema.nonnegative(),
});
export type Allocation = z.infer<typeof allocationSchema>;

export const reconciliationResultSchema = z.object({
  allocation: allocationSchema,
  federation: z.object({
    /**
     * This loan's share of the wholesale interest, charged on the same balance
     * the retail interest was charged on. The tranche-level obligation from
     * computeRemittance is the authoritative figure; the two agree only while
     * every member pays on time.
     */
    wholesaleInterestShare: paiseSchema.nonnegative(),
    principalPassThrough: paiseSchema.nonnegative(),
    remittanceShare: paiseSchema.nonnegative(),
  }),
  society: z.object({
    netInterestIncome: paiseSchema,
    penalIncome: paiseSchema.nonnegative(),
    feeIncome: paiseSchema.nonnegative(),
  }),
  balancesAfter: z.object({
    loanOutstanding: paiseSchema.nonnegative(),
    unappliedReceipts: paiseSchema.nonnegative(),
  }),
});
export type ReconciliationResult = z.infer<typeof reconciliationResultSchema>;

export const paymentSchema = z.object({
  id: idSchema,
  loanId: idSchema,
  memberId: idSchema,
  receivedOn: isoDateSchema,
  amount: paiseSchema.positive(),
  mode: paymentModeSchema,
  receiptNo: z.string().min(1),
  /** Frozen at the time of posting. A payment is a historical fact. */
  reconciliation: reconciliationResultSchema,
  journalEntryIds: z.array(idSchema),
});
export type Payment = z.infer<typeof paymentSchema>;

/**
 * Due and paid are held separately so a short remittance carries its arrears
 * into the next period instead of vanishing. Each period's due amount already
 * includes the arrears brought forward, so arrears are never summed twice.
 */
export const remittanceSchema = z.object({
  id: idSchema,
  trancheId: idSchema,
  period: z.number().int().positive(),
  dueOn: isoDateSchema,
  interestDue: paiseSchema.nonnegative(),
  principalDue: paiseSchema.nonnegative(),
  interestPaid: paiseSchema.nonnegative(),
  principalPaid: paiseSchema.nonnegative(),
  paidOn: isoDateSchema.optional(),
  status: remittanceStatusSchema,
  journalEntryIds: z.array(idSchema),
});
export type Remittance = z.infer<typeof remittanceSchema>;

export const journalSourceTypes = [
  'OPENING',
  'PAYMENT',
  'REMITTANCE',
  'ADVANCE_REMITTANCE',
  'DISBURSEMENT',
  'DRAWDOWN',
  'ACCRUAL',
  'WRITE_OFF',
  'CLOSE',
] as const;
export const journalSourceTypeSchema = z.enum(journalSourceTypes);
export type JournalSourceType = z.infer<typeof journalSourceTypeSchema>;

export const journalLineSchema = z.object({
  accountCode: z.number().int(),
  dr: paiseSchema.nonnegative(),
  cr: paiseSchema.nonnegative(),
});
export type JournalLine = z.infer<typeof journalLineSchema>;

export const journalEntrySchema = z.object({
  id: idSchema,
  on: isoDateSchema,
  narration: z.string().min(1),
  sourceType: journalSourceTypeSchema,
  sourceId: idSchema,
  lines: z.array(journalLineSchema).min(2),
});
export type JournalEntry = z.infer<typeof journalEntrySchema>;

// ---------------------------------------------------------------------------
// Organisation, people and origination
// ---------------------------------------------------------------------------

export const roles = ['MEMBER', 'LOAN_OFFICER', 'SECRETARY', 'APEX_OFFICER', 'GENERAL_MANAGER', 'REGISTRAR', 'AUDITOR'] as const;
export const roleSchema = z.enum(roles);
export type Role = z.infer<typeof roleSchema>;

export const federationSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  shortName: z.string().min(1),
  registeredOffice: z.string().min(1),
});
export type Federation = z.infer<typeof federationSchema>;

export const societySchema = z.object({
  id: idSchema,
  federationId: idSchema,
  name: z.string().min(1),
  /** What to call it where space is short, when the full name is long: Metro Society. */
  shortName: z.string().min(1).optional(),
  /** Short code used to prefix receipt numbers, e.g. MET. */
  code: z.string().regex(/^[A-Z]{3}$/),
  district: z.string().min(1),
  registrationNo: z.string().min(1),
  /** The most the federation will have sanctioned to this society at once. */
  creditLimit: paiseSchema.positive(),
  openedOn: isoDateSchema,
  /**
   * FEDERATION is the federation's own book for the members it lends to
   * directly: the federation acts as their society. Its apex officer appraises,
   * decides, pays out and collects, and lends its own funds, with no batch or
   * tranche between. Absent means an ordinary society.
   */
  kind: z.enum(['SOCIETY', 'FEDERATION']).optional(),
});
export type Society = z.infer<typeof societySchema>;

/**
 * A society's name where space is short: its short name if it has one,
 * otherwise its name without "Credit Society" (Grama Valarchi).
 */
export function societyShortName(society: Pick<Society, 'name' | 'shortName'>): string;
export function societyShortName(society: Pick<Society, 'name' | 'shortName'> | undefined): string | undefined;
export function societyShortName(society: Pick<Society, 'name' | 'shortName'> | undefined): string | undefined {
  return society ? (society.shortName ?? society.name.replace(/ Credit Society$/, '')) : undefined;
}

/** The federation's own book of direct members, rather than a member society. */
export function isFederationBook(society: Pick<Society, 'kind'> | undefined): boolean {
  return society?.kind === 'FEDERATION';
}

export const userSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  role: roleSchema,
  title: z.string().min(1),
  /** Absent for apex officers, who sit above every society. */
  societyId: idSchema.optional(),
  /** Present only for the member role: the member this login belongs to. */
  memberId: idSchema.optional(),
  /** A login made by someone asking to join: present from the request on, a member only once admitted. */
  joinRequestId: idSchema.optional(),
});
export type User = z.infer<typeof userSchema>;

/** A document on file. Only its name and size: a demo keeps no file contents. */
export const attachedDocumentSchema = z.object({
  label: z.string().min(1),
  fileName: z.string().min(1),
  size: z.number().int().nonnegative(),
});
export type AttachedDocument = z.infer<typeof attachedDocumentSchema>;

/**
 * What someone attaches once, when they ask to join. The society keeps them
 * on file, so a member is never asked for them again.
 */
export const KYC_DOCUMENTS = ['Aadhaar card', 'PAN card', 'Ration card', 'Bank passbook', 'Income proof', 'Passport photo'] as const;

/** What a member attaches to each loan application. The rest is on file from joining. */
export const LOAN_DOCUMENTS = ['Pay slip'] as const;

export const memberSchema = z.object({
  id: idSchema,
  societyId: idSchema,
  membershipNo: z.string().min(1),
  name: z.string().min(1),
  village: z.string().min(1),
  phone: z.string().regex(/^\+91 \d{5} \d{5}$/),
  joinedOn: isoDateSchema,
  shareCapital: paiseSchema.nonnegative(),
  occupation: z.string().min(1),
  /** Mock appraisal score, 300 to 900. */
  internalScore: z.number().int().min(300).max(900),
  status: z.enum(['ACTIVE', 'DORMANT', 'EXITED']),
  /**
   * The documents they attached on asking to join. Members on the
   * register from before have none here: theirs were checked in person.
   */
  documents: z.array(attachedDocumentSchema).optional(),
});
export type Member = z.infer<typeof memberSchema>;

/** The phone number a member gives, as the register keeps it: +91 98765 43210. */
export const PHONE_PATTERN = /^\+91 \d{5} \d{5}$/;

/**
 * Someone asking to join a society, or the federation directly. They give
 * their name and phone number and attach their joining documents;
 * the head of the society (its secretary,
 * or for the federation the apex officer) admits them, completing the
 * register, or turns them down with a reason.
 */
export const joinRequestSchema = z.object({
  id: idSchema,
  /** The society they ask to join, or the federation's own book of direct members. */
  societyId: idSchema,
  /** Their login, made when they ask. */
  userId: idSchema,
  name: z.string().min(1),
  phone: z.string().regex(PHONE_PATTERN),
  requestedOn: isoDateSchema,
  status: z.enum(['PENDING', 'ADMITTED', 'DECLINED']),
  decidedOn: isoDateSchema.optional(),
  decidedBy: idSchema.optional(),
  reason: z.string().optional(),
  /** The member they became, once admitted. */
  memberId: idSchema.optional(),
  /** Their joining documents, kept with the member once admitted. */
  documents: z.array(attachedDocumentSchema).optional(),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

export const fieldVisitSchema = z.object({
  officerId: idSchema,
  on: isoDateSchema,
  lat: z.number(),
  lng: z.number(),
  accuracyMetres: z.number().nonnegative(),
  /** The device's own GPS, or the demo's stand-in near the member's village. */
  locationSource: z.enum(['GPS', 'DEMO']),
  notes: z.string(),
  documents: z.array(attachedDocumentSchema),
});
export type FieldVisit = z.infer<typeof fieldVisitSchema>;

export const loanApplicationSchema = z.object({
  id: idSchema,
  memberId: idSchema,
  societyId: idSchema,
  requestedAmount: paiseSchema.positive(),
  requestedTenureMonths: z.number().int().positive(),
  purpose: loanPurposeSchema,
  appliedOn: isoDateSchema,
  status: applicationStatusSchema,
  appraisal: z
    .object({
      officerId: idSchema,
      on: isoDateSchema,
      monthlyIncome: paiseSchema.nonnegative(),
      existingObligations: paiseSchema.nonnegative(),
      recommendedAmount: paiseSchema.nonnegative(),
      notes: z.string(),
    })
    .optional(),
  decision: z
    .object({
      by: idSchema,
      on: isoDateSchema,
      outcome: z.enum(['APPROVED', 'REJECTED']),
      sanctionedAmount: paiseSchema.nonnegative(),
      tenureMonths: z.number().int().positive(),
      rateBps: bpsSchema,
      reason: z.string().optional(),
      /** The amount first sanctioned, when a re-scope cut it. */
      rescopedFrom: paiseSchema.positive().optional(),
    })
    .optional(),
  poolId: idSchema.optional(),
  /** Made by the member themselves, rather than taken by the officer or the secretary. */
  selfApplied: z.boolean().optional(),
  documents: z.array(attachedDocumentSchema).optional(),
  fieldVisit: fieldVisitSchema.optional(),
});
export type LoanApplication = z.infer<typeof loanApplicationSchema>;

export const poolSchema = z.object({
  id: idSchema,
  societyId: idSchema,
  /** e.g. POOL/2026-27/004 */
  reference: z.string().min(1),
  applicationIds: z.array(idSchema),
  requestedAmount: paiseSchema.nonnegative(),
  /** The longest tenure among its applications; zero while it has none. */
  requestedTenureMonths: z.number().int().nonnegative(),
  createdOn: isoDateSchema,
  submittedOn: isoDateSchema.optional(),
  status: poolStatusSchema,
  apexReview: z
    .object({
      officerId: idSchema,
      on: isoDateSchema,
      decision: z.enum(['SANCTIONED', 'DECLINED']),
      remarks: z.string(),
    })
    .optional(),
  /** How the secretary fitted the pool to a sanction below its request. */
  rescope: z
    .object({
      on: isoDateSchema,
      by: idSchema,
      method: z.enum(['PRO_RATA', 'REMOVE']),
      removed: z.array(idSchema),
      /** What the members it kept asked for, before any cut. */
      askedBefore: paiseSchema.nonnegative(),
    })
    .optional(),
});
export type Pool = z.infer<typeof poolSchema>;
