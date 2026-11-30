import { Landmark } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Facts } from '@/components/Facts';
import { LoadingTiles } from '@/components/LoadingTiles';
import { PageHeader } from '@/components/PageHeader';
import { MoneyText } from '@/components/finance/MoneyText';
import { ApplicationStageBadge, PoolStatusBadge } from '@/components/finance/StatusBadges';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/form';
import { approvalAuthority, formatTenure, maxTenureMonths, tenureChoices } from '@/domain/machines';
import { formatBps, formatPaise, formatPaisePlain, parseRupees } from '@/domain/money';
import {
  quoteLoan,
  REPAYMENT_CAP_SHARE,
  repaymentCapacity,
  type ApplicationDetail,
  type RepaymentCapacity,
} from '@/domain/origination';
import { needsFieldVisit } from '@/domain/machines';
import { can, canOnFederationBook } from '@/domain/permissions';
import { DocumentList, KycOnFile } from '@/components/Documents';
import { Pill } from '@/features/apex/glass';
import { VisitSummary } from '@/features/visits/VisitSummary';
import type { User } from '@/domain/types';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { percent, PURPOSE_LABEL } from '@/lib/labels';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { selectBookSocietyId, selectCurrentUser, selectOnFederationBook } from '@/store/selectors';

export function ApplicationDetailPage() {
  const { applicationId = '' } = useParams();
  const user = useAppStore(selectCurrentUser);
  const policy = useAppStore((s) => s.world.policy);
  const users = useAppStore((s) => s.world.users);
  const version = useAppStore((s) => s.world.eventCount);
  // The federation sees its own direct members' applications, as a society sees its members'.
  const direct = useAppStore(selectOnFederationBook);
  const bookId = useAppStore(selectBookSocietyId);
  const exists = useAppStore((s) => s.world.applications.find((a) => a.id === applicationId)?.societyId === bookId);
  const repositories = useRepositories();
  const { data, error } = useQuery(`application:${applicationId}:${version}`, () =>
    exists ? repositories.applications.getDetail(applicationId) : Promise.reject(new Error('missing')),
  );

  if (!exists) {
    return (
      <PageHeader
        title="Application not found"
        description={
          <>
            There is no application {applicationId} {direct ? "from the federation's direct members" : 'in this society'}.{' '}
            <Link to="/applications" className="text-primary underline">
              Back to applications
            </Link>
            .
          </>
        }
      />
    );
  }
  if (error) return <p className="text-sm text-bad">The application could not be loaded: {error}</p>;
  if (!data) return <LoadingTiles count={3} className="sm:grid-cols-3" />;

  const { row, member } = data;
  const application = row.application;
  const visitNeeded = needsFieldVisit(application.purpose, policy);
  // On its own book the federation is the society: its apex officer appraises and decides.
  const mayAppraise = direct ? canOnFederationBook(user.role, 'APPRAISE_APPLICATION') : can(user.role, 'APPRAISE_APPLICATION');
  const mayDecide = direct ? canOnFederationBook(user.role, 'DECIDE_APPLICATION') : can(user.role, 'DECIDE_APPLICATION');
  const decider = direct ? 'The apex officer' : 'The secretary';
  return (
    <>
      <Breadcrumb
        items={[{ label: direct ? "Direct members' applications" : 'Applications', to: '/applications' }, { label: application.id }]}
      />
      <PageHeader
        title={row.memberName}
        description={`${application.id} · applied ${formatDate(application.appliedOn)} · ${PURPOSE_LABEL[application.purpose]}`}
        actions={<ApplicationStageBadge stage={row.stage} />}
      />
      <Facts
        className="mb-5 rounded-lg border bg-card p-4"
        items={[
          { label: 'Asked for', value: <MoneyText paise={application.requestedAmount} /> },
          { label: 'Tenure', value: `${formatTenure(application.requestedTenureMonths)}` },
          { label: 'Instalment at that', value: data.requested ? <MoneyText paise={data.requested.emi} /> : '–' },
          { label: 'Borrowing now', value: <MoneyText paise={data.exposure} /> },
          { label: 'Internal score', value: member.internalScore },
          {
            label: 'Member',
            value: (
              <Link to={`/members/${member.id}`} className="hover:underline">
                {member.membershipNo}
              </Link>
            ),
          },
        ]}
      />

      <div className="g-dash mb-5 items-start">
        <section className="g-card g-blur flex flex-col gap-3 g-s6" aria-label="Documents">
          <div className="g-cardhead">
            <span className="g-strong">Documents</span>
            {direct ? (
              <Pill tone="accent" icon={<Landmark aria-hidden />}>
                Federation member
              </Pill>
            ) : null}
          </div>
          <span className="g-lbl">With this application</span>
          <DocumentList documents={application.documents ?? []} empty="None attached: taken in person." />
          <span className="g-lbl mt-2">On file since joining</span>
          <KycOnFile documents={member.documents} joinedOn={member.joinedOn} />
        </section>
        <div className="g-s6">
          {application.fieldVisit ? (
            <VisitSummary
              visit={application.fieldVisit}
              officerName={users.find((u) => u.id === application.fieldVisit?.officerId)?.name ?? 'Field officer'}
            />
          ) : visitNeeded ? (
            <section className="g-card g-blur flex flex-col gap-2" aria-label="Field visit">
              <span className="g-strong">Field visit</span>
              <p className="g-sub m-0">Not yet made. The appraisal opens once the field officer has visited.</p>
            </section>
          ) : policy.fieldVisitRequired ? (
            <section className="g-card g-blur flex flex-col gap-2" aria-label="Field visit">
              <span className="g-strong">Field visit</span>
              <p className="g-sub m-0">Not needed for a {PURPOSE_LABEL[application.purpose]}.</p>
            </section>
          ) : null}
        </div>
      </div>

      {row.stage === 'NEEDS_APPRAISAL' ? (
        visitNeeded && !application.fieldVisit ? (
          <Notice>Waiting for the field officer to visit the member.</Notice>
        ) : mayAppraise ? (
          <AppraisalForm detail={data} />
        ) : (
          <Notice>{decider} appraises the application next.</Notice>
        )
      ) : (
        <div className="space-y-5">
          <AppraisalSummary detail={data} />
          {row.stage === 'AWAITING_DECISION' ? (
            mayDecide ? (
              <DecisionForm detail={data} user={user} direct={direct} />
            ) : (
              <Notice>{decider} decides it next.</Notice>
            )
          ) : (
            <DecisionSummary detail={data} direct={direct} />
          )}
        </div>
      )}
    </>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardContent className="text-sm text-muted-foreground">{children}</CardContent>
    </Card>
  );
}

/** The repayment burden against the cap, worded and coloured for a decision. */
function CapacityLine({ capacity }: { capacity: RepaymentCapacity }) {
  if (capacity.share === undefined) {
    return <p className="text-sm text-muted-foreground">Enter the monthly income to see the repayment burden.</p>;
  }
  return (
    <p className={cn('text-sm', capacity.withinCap ? 'text-good' : 'text-bad')}>
      Repayments on all loans would take <strong>{percent(capacity.share)}</strong> of monthly income
      {capacity.withinCap ? ', within' : ', above'} the {percent(REPAYMENT_CAP_SHARE)} cap for microfinance loans.
    </p>
  );
}

function AppraisalForm({ detail }: { detail: ApplicationDetail }) {
  const repositories = useRepositories();
  const policy = useAppStore((s) => s.world.policy);
  const clock = useAppStore((s) => s.world.clock);
  const application = detail.row.application;
  const [incomeText, setIncomeText] = useState('');
  const [obligationsText, setObligationsText] = useState('0');
  const [recommendedText, setRecommendedText] = useState(formatPaisePlain(application.requestedAmount));
  const [notes, setNotes] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const income = parseRupees(incomeText);
  const obligations = parseRupees(obligationsText);
  const recommended = parseRupees(recommendedText);
  const incomeError = income === undefined || income <= 0 ? 'Enter the monthly income in rupees.' : undefined;
  const obligationsError = obligations === undefined || obligations < 0 ? 'Enter 0 if there are none.' : undefined;
  const recommendedError =
    recommended === undefined || recommended < 0
      ? 'Enter an amount, or 0 to recommend rejection.'
      : recommended > application.requestedAmount
        ? 'Cannot recommend more than was asked for.'
        : recommended > 0 && recommended < policy.minTicket
          ? `At least ${formatPaise(policy.minTicket)}, or 0 to recommend rejection.`
          : undefined;
  const quote =
    recommended && !recommendedError
      ? quoteLoan(recommended, application.requestedTenureMonths, policy.retailRateBps, clock)
      : undefined;
  const capacity =
    income !== undefined && obligations !== undefined
      ? repaymentCapacity(income, obligations, quote?.emi ?? 0)
      : undefined;
  const valid = !incomeError && !obligationsError && !recommendedError;

  async function save() {
    if (!valid) return;
    setPending(true);
    setError(undefined);
    const result = await repositories.applications.appraise({
      applicationId: application.id,
      monthlyIncome: income!,
      existingObligations: obligations!,
      recommendedAmount: recommended!,
      notes: notes.trim(),
    });
    setPending(false);
    if (!result.ok) setError(result.error);
  }

  return (
    <Card role="region" aria-label="Appraisal">
      <CardHeader>
        <CardTitle>Appraisal</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Monthly income (₹)" error={incomeText ? incomeError : undefined}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  inputMode="decimal"
                  placeholder="18,000"
                  value={incomeText}
                  onChange={(e) => setIncomeText(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                />
              )}
            </Field>
            <Field
              label="Existing repayments a month (₹)"
              error={obligationsError}
              hint="Instalments on loans from anyone, this society included."
            >
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  inputMode="decimal"
                  value={obligationsText}
                  onChange={(e) => setObligationsText(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                />
              )}
            </Field>
            <Field
              label="Recommended amount (₹)"
              error={recommendedError}
              hint={quote ? <>Instalment <MoneyText paise={quote.emi} /> over {formatTenure(application.requestedTenureMonths)}</> : undefined}
            >
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  inputMode="decimal"
                  value={recommendedText}
                  onChange={(e) => setRecommendedText(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                />
              )}
            </Field>
          </div>
          {capacity ? <CapacityLine capacity={capacity} /> : null}
          <Field label="Notes">
            {({ id }) => (
              <Textarea
                id={id}
                placeholder="What was seen and checked: the business, the household, references."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            )}
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={!valid || pending}>
              {pending ? 'Saving…' : recommended === 0 ? 'Record appraisal, recommending rejection' : 'Record appraisal'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * The federation paying out an approved loan to one of its own members, from
 * the funds it set aside for direct lending: no batch, no drawdown.
 */
function PayOutPanel({ applicationId }: { applicationId: string }) {
  const repositories = useRepositories();
  const navigate = useNavigate();
  const version = useAppStore((s) => s.world.eventCount);
  const { data: plan } = useQuery(`payout:${applicationId}:${version}`, () => repositories.applications.getPayout(applicationId));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  if (!plan) return null;
  const short = plan.amount > plan.available;

  async function payOut() {
    if (!plan) return;
    setPending(true);
    setError(undefined);
    const result = await repositories.applications.payOut({ applicationId, firstDueOn: plan.firstDueOn });
    setPending(false);
    if (!result.ok) setError(result.error);
    else navigate(`/loans/${result.loanId}`);
  }

  return (
    <div role="region" aria-label="Pay out" className="space-y-3 rounded-md border p-3">
      <p className="text-sm">
        Pay <strong><MoneyText paise={plan.amount} /></strong> to {plan.memberName} from the federation&apos;s own funds.
        The first instalment{plan.emi !== undefined ? <> of about <MoneyText paise={plan.emi} /></> : null} falls due on{' '}
        {formatDate(plan.firstDueOn)}, and on the 1st of every month after.
      </p>
      <p className={cn('text-xs', short ? 'text-bad' : 'text-muted-foreground')}>
        <MoneyText paise={plan.available} /> is set aside for direct lending and not yet lent.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button onClick={() => void payOut()} disabled={pending || short}>
          {pending ? 'Paying out…' : <>Pay out <MoneyText paise={plan.amount} /></>}
        </Button>
      </div>
    </div>
  );
}

function AppraisalSummary({ detail }: { detail: ApplicationDetail }) {
  const appraisal = detail.row.application.appraisal;
  if (!appraisal) return null;
  return (
    <Card role="region" aria-label="Appraisal">
      <CardHeader>
        <CardTitle>Appraisal</CardTitle>
        <span className="text-xs text-muted-foreground">
          {detail.appraisedBy} · {formatDate(appraisal.on)}
        </span>
      </CardHeader>
      <CardContent className="space-y-3">
        <Facts
          className="lg:grid-cols-4"
          items={[
            { label: 'Monthly income', value: <MoneyText paise={appraisal.monthlyIncome} /> },
            { label: 'Existing repayments', value: <MoneyText paise={appraisal.existingObligations} /> },
            {
              label: 'Recommended',
              value: appraisal.recommendedAmount > 0 ? <MoneyText paise={appraisal.recommendedAmount} /> : 'Reject',
            },
            {
              label: 'Instalment at that',
              value: detail.recommended ? <MoneyText paise={detail.recommended.emi} /> : '–',
            },
          ]}
        />
        {detail.capacity && appraisal.recommendedAmount > 0 ? <CapacityLine capacity={detail.capacity} /> : null}
        {appraisal.notes ? <p className="text-sm">{appraisal.notes}</p> : null}
      </CardContent>
    </Card>
  );
}

function DecisionForm({ detail, user, direct }: { detail: ApplicationDetail; user: User; direct: boolean }) {
  const repositories = useRepositories();
  const policy = useAppStore((s) => s.world.policy);
  const clock = useAppStore((s) => s.world.clock);
  const application = detail.row.application;
  const appraisal = application.appraisal;
  const recommendsRejection = appraisal?.recommendedAmount === 0;
  const [outcome, setOutcome] = useState<'APPROVED' | 'REJECTED'>(recommendsRejection ? 'REJECTED' : 'APPROVED');
  const [amountText, setAmountText] = useState(
    formatPaisePlain(appraisal?.recommendedAmount || application.requestedAmount),
  );
  const [tenure, setTenure] = useState(application.requestedTenureMonths);
  const [reason, setReason] = useState(recommendsRejection ? appraisal?.notes ?? '' : '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const approving = outcome === 'APPROVED';
  const amount = parseRupees(amountText);
  const amountError = !approving
    ? undefined
    : amount === undefined
      ? 'Enter an amount in rupees.'
      : amount > application.requestedAmount
        ? 'Cannot sanction more than was asked for.'
        : amount < policy.minTicket || amount > policy.maxTicket
          ? `Between ${formatPaise(policy.minTicket)} and ${formatPaise(policy.maxTicket)}.`
          : detail.exposure + amount > policy.maxTicket
            ? `With ${formatPaise(detail.exposure)} already owed, this passes the ${formatPaise(policy.maxTicket)} limit per member.`
            : undefined;
  const reasonError = !approving && !reason.trim() ? 'Say why, for the member and the file.' : undefined;
  const atStake = approving ? (amount ?? 0) : application.requestedAmount;
  const authority = approvalAuthority(atStake, policy);
  // The apex officer decides for the federation whatever the amount.
  const blocked = !direct && authority === 'SECRETARY' && user.role !== 'SECRETARY';
  const quote =
    approving && amount !== undefined && !amountError ? quoteLoan(amount, tenure, policy.retailRateBps, clock) : undefined;
  const capacity =
    quote && appraisal ? repaymentCapacity(appraisal.monthlyIncome, appraisal.existingObligations, quote.emi) : undefined;
  const valid = !amountError && !reasonError && !blocked;

  async function decide() {
    if (!valid) return;
    setPending(true);
    setError(undefined);
    const result = await repositories.applications.decide({
      applicationId: application.id,
      outcome,
      sanctionedAmount: approving ? amount! : 0,
      tenureMonths: tenure,
      reason: approving ? undefined : reason.trim(),
    });
    setPending(false);
    if (!result.ok) setError(result.error);
  }

  return (
    <Card role="region" aria-label="Decision">
      <CardHeader>
        <CardTitle>Decision</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void decide();
          }}
        >
          <div role="radiogroup" aria-label="Outcome" className="inline-flex rounded-md border p-0.5">
            {(['APPROVED', 'REJECTED'] as const).map((o) => (
              <button
                key={o}
                type="button"
                role="radio"
                aria-checked={outcome === o}
                onClick={() => setOutcome(o)}
                className={cn(
                  'rounded px-3 py-1 text-sm font-medium',
                  outcome === o ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {o === 'APPROVED' ? 'Approve' : 'Reject'}
              </button>
            ))}
          </div>

          {approving ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Sanctioned amount (₹)"
                  error={amountError}
                  hint={`Asked for ${formatPaise(application.requestedAmount)}${
                    appraisal?.recommendedAmount ? `, recommended ${formatPaise(appraisal.recommendedAmount)}` : ''
                  }.`}
                >
                  {({ id, describedBy, invalid }) => (
                    <Input
                      id={id}
                      inputMode="decimal"
                      value={amountText}
                      onChange={(e) => setAmountText(e.target.value)}
                      aria-describedby={describedBy}
                      aria-invalid={invalid}
                    />
                  )}
                </Field>
                <Field label="Tenure">
                  {({ id }) => (
                    <NativeSelect id={id} value={tenure} onChange={(e) => setTenure(Number(e.target.value))}>
                      {tenureChoices(maxTenureMonths(application.purpose), application.requestedTenureMonths).map((m) => (
                        <option key={m} value={m}>
                          {formatTenure(m)}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              </div>
              {quote ? (
                <p className="text-sm">
                  The member would pay <strong><MoneyText paise={quote.emi} /></strong> a month for {formatTenure(tenure)},{' '}
                  <MoneyText paise={quote.totalInterest} /> in interest at {formatBps(policy.retailRateBps)}.
                </p>
              ) : null}
              {capacity ? <CapacityLine capacity={capacity} /> : null}
            </>
          ) : (
            <Field label="Reason" error={reason ? undefined : reasonError}>
              {({ id, describedBy, invalid }) => (
                <Textarea
                  id={id}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                />
              )}
            </Field>
          )}

          {blocked ? (
            <p role="alert" className="text-sm text-warn">
              {formatPaise(atStake)} is above the {formatPaise(policy.officerApprovalLimit)} officer limit, so the
              secretary decides. Switch to the secretary from the demo toolbar to continue.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={!valid || pending}>
              {pending ? 'Recording…' : approving ? <>Approve {amount !== undefined && !amountError ? <MoneyText paise={amount} /> : null}</> : 'Reject application'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function DecisionSummary({ detail, direct }: { detail: ApplicationDetail; direct: boolean }) {
  const user = useAppStore(selectCurrentUser);
  const application = detail.row.application;
  const decision = application.decision;
  if (!decision) return null;
  const approved = decision.outcome === 'APPROVED';
  return (
    <Card role="region" aria-label="Decision">
      <CardHeader>
        <CardTitle>{approved ? 'Approved' : 'Rejected'}</CardTitle>
        <span className="text-xs text-muted-foreground">
          {detail.decidedBy} · {formatDate(decision.on)}
        </span>
      </CardHeader>
      <CardContent className="space-y-3">
        {approved ? (
          <Facts
            className="lg:grid-cols-4"
            items={[
              { label: 'Sanctioned', value: <MoneyText paise={decision.sanctionedAmount} /> },
              { label: 'Tenure', value: `${formatTenure(decision.tenureMonths)}` },
              { label: 'Rate', value: `${formatBps(decision.rateBps)} a year` },
              { label: 'Instalment', value: detail.row.emi !== undefined ? <MoneyText paise={detail.row.emi} /> : '–' },
            ]}
          />
        ) : (
          <p className="text-sm">{decision.reason}</p>
        )}
        {detail.pool ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            In batch{' '}
            <Link to={`/pools/${detail.pool.id}`} className="font-medium hover:underline">
              {detail.pool.reference}
            </Link>
            <PoolStatusBadge status={detail.pool.status} />
          </p>
        ) : approved && detail.row.stage === 'READY_TO_POOL' && direct ? (
          canOnFederationBook(user.role, 'DISBURSE') ? (
            <PayOutPanel applicationId={application.id} />
          ) : (
            <p className="text-sm text-muted-foreground">Waiting for the apex officer to pay it out from the federation&apos;s funds.</p>
          )
        ) : approved && detail.row.stage === 'READY_TO_POOL' ? (
          <p className="text-sm text-muted-foreground">
            Waiting to be batched.{' '}
            <Link to="/pools" className="text-primary underline">
              Go to batches
            </Link>
          </p>
        ) : null}
        {detail.row.loanId ? (
          <p className="text-sm">
            Disbursed as{' '}
            <Link to={`/loans/${detail.row.loanId}`} className="font-medium hover:underline">
              {detail.row.loanId}
            </Link>
            .
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
