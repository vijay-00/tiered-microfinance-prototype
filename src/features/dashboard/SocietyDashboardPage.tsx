import { societyShortName } from '@/domain/types';
import { CalendarDays, Check, CircleAlert, Clock, HandCoins, Landmark, PiggyBank, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoadingTiles } from '@/components/LoadingTiles';
import { daysBetween } from '@/domain/dates';
import { ACCOUNTS } from '@/domain/ledger';
import { formatPaise } from '@/domain/money';
import type { ApplicationStage } from '@/domain/origination';
import { monthLabel, type SocietyDashboard } from '@/domain/reporting';
import { ActivityList, Headline, MiniStat, RingDonut, TrendCard } from '@/features/apex/boards';
import { PageHead, Pill } from '@/features/apex/glass';
import { cn } from '@/lib/cn';
import { formatDate, formatDateLong, plural } from '@/lib/format';
import { percent, PURPOSE_LABEL } from '@/lib/labels';
import { tAccountHref, traceHref } from '@/lib/ledgerLinks';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { selectCurrentUser } from '@/store/selectors';
import { DrillTarget, useDrill } from '@/features/apex/drill';

/**
 * The society's position at a glance, laid out like the reference: the four
 * balances, the next remittance, a chart whose filter picks what to look at,
 * how the loans stand, what happened lately and the latest applications.
 * Each figure appears once, and every amount is a link to what makes it.
 */
export function SocietyDashboardPage() {
  const user = useAppStore(selectCurrentUser);
  const society = useAppStore((s) => s.world.societies.find((x) => x.id === user.societyId));
  const clock = useAppStore((s) => s.world.clock);
  const version = useAppStore((s) => s.world.eventCount);
  const repositories = useRepositories();
  const societyId = user.societyId!;
  const { data, loading, error } = useQuery(`society-dashboard:${societyId}:${version}`, () =>
    repositories.society.getDashboard(societyId),
  );
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const short = societyShortName(society) ?? '';

  return (
    <>
      <PageHead
        title={`${greeting}, ${user.name.replace(/^(Dr|Mr|Mrs|Ms)\.? /, '').split(' ')[0]}`}
        sub={`${formatDateLong(clock)} · ${short}’s books as they stand today`}
      />
      {error ? <p className="g-error">The figures could not be loaded: {error}</p> : null}
      {!data ? (
        <LoadingTiles count={8} className="sm:grid-cols-2 xl:grid-cols-4" />
      ) : (
        <div aria-busy={loading} className={cn('g-dash g-home', loading && 'opacity-80 transition-opacity')}>
          <Books data={data} societyId={societyId} />
          <NextRemittance data={data} />
          <Income data={data} societyId={societyId} />
          <Ageing data={data} societyId={societyId} />
          <Recent societyId={societyId} />
          <LatestApplications societyId={societyId} />
        </div>
      )}
    </>
  );
}

/**
 * The society's four headline figures: what members owe it and what it owes
 * the federation, from the books; then what came in this month and what is
 * overdue now. Each opens what lies behind it.
 */
function Books({ data, societyId }: { data: SocietyDashboard; societyId: string }) {
  const { books, summary, collections } = data;
  const balance = (t: { label: string; figure: SocietyDashboard['books']['loansOutstanding']; tone: string; icon: React.ReactNode }) => (
    <Link key={t.label} to={traceHref(t.figure.trace)} className={`g-tile ${t.tone}`} title="The journal lines behind this balance">
      <span className="g-tile-icon">{t.icon}</span>
      <div className="g-tile-text">
        <p>{t.label}</p>
        <p className="num">{formatPaise(t.figure.value)}</p>
      </div>
    </Link>
  );
  const month = collections ? monthLabel(collections.from) : 'this month';
  const collected = collections?.received.value ?? 0;
  const late = summary.overdue;
  // In the federation dashboard's order and colours: blue, then green, then purple; then what is overdue.
  return (
    <div className="g-tiles g-s12">
      {balance({ label: 'Owed to the federation', figure: books.federationPayable, tone: 'blue', icon: <Landmark aria-hidden /> })}
      <DrillTarget
        className="g-tile green"
        label={`Collected, ${month}: ${formatPaise(collected)}`}
        query={
          collections
            ? { kind: 'COLLECTION', societyId, from: collections.from, to: collections.to, label: `Collected, ${month}` }
            : { kind: 'COLLECTION', societyId, from: data.summary.asOf, to: data.summary.asOf, label: 'Collected this month' }
        }
      >
        <span className="g-tile-icon"><PiggyBank aria-hidden /></span>
        <div className="g-tile-text">
          <p>
            Collected, {month}
            {collections?.rate !== undefined ? ` · ${percent(collections.rate)} of what fell due` : ''}
          </p>
          <p className="num">{formatPaise(collected)}</p>
        </div>
      </DrillTarget>
      {balance({ label: 'Loans outstanding', figure: books.loansOutstanding, tone: 'purple', icon: <HandCoins aria-hidden /> })}
      <DrillTarget
        className="g-tile coral"
        label={`Overdue now: ${formatPaise(late.amount)} on ${plural(late.count, 'loan')}`}
        query={{ kind: 'AGE', min: 1, max: null, societyId, label: 'Overdue now' }}
      >
        <span className="g-tile-icon"><Wallet aria-hidden /></span>
        <div className="g-tile-text">
          <p>Overdue now · {plural(late.count, 'loan')}</p>
          <p className="num">{formatPaise(late.amount)}</p>
        </div>
      </DrillTarget>
    </div>
  );
}

/** The one thing the secretary owes next, as a slim strip with its action. */
function NextRemittance({ data }: { data: SocietyDashboard }) {
  const next = data.summary.nextRemittance;
  const clock = useAppStore((s) => s.world.clock);
  const federation = useAppStore((s) => s.world.federation);
  const inDays = next ? daysBetween(clock, next.dueOn) : 0;
  return (
    <section className="g-card g-s12 g-strip" aria-label="Next remittance to the federation">
      <span className={cn('g-strip-icon', next?.overdue && 'bad')}>
        <CalendarDays size={22} aria-hidden />
      </span>
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Next remittance to {federation.shortName}</p>
        <p className="g-sub" style={{ margin: 0 }}>
          {next ? (
            <>
              {next.overdue ? 'Overdue since' : 'Due'} {formatDate(next.dueOn)} · Tranche {next.sanctionRef}
            </>
          ) : (
            'No tranche is being serviced.'
          )}
        </p>
      </div>
      {next ? (
        <>
          <b className="g-fig num" style={{ fontSize: 26 }}>{formatPaise(next.due.totalDue)}</b>
          <Pill tone={next.overdue ? 'bad' : 'neutral'} icon={<Clock aria-hidden />}>
            {next.overdue ? `${plural(-inDays, 'day')} overdue` : inDays === 0 ? 'Due today' : `In ${plural(inDays, 'day')}`}
          </Pill>
          <Link to={`/tranches/${next.trancheId}`} className="g-btn pri">
            Review
          </Link>
        </>
      ) : (
        <b className="g-fig" style={{ fontSize: 22 }}>None due</b>
      )}
    </section>
  );
}

const IN = '#8e54e9';
const OUT = '#f7a76b';

/**
 * Income, laid out like the reference: the year's two earnings on the left,
 * interest in from members against interest out to the federation by week,
 * month or year, and four figures along the bottom that appear nowhere else.
 */
function Income({ data, societyId }: { data: SocietyDashboard; societyId: string }) {
  const drill = useDrill();
  const { earnings, margin, collections, summary } = data;
  const realised = margin.theoretical > 0 ? margin.realised.value / margin.theoretical : undefined;
  return (
    <TrendCard
      title="Income"
      sub="What the society earns on its loans"
      label="Income"
      figures={
        <>
          <Link to={traceHref(earnings.year.trace)} title="The journal lines behind this figure">
            <Headline label="Net interest income, this year" value={formatPaise(earnings.year.value)} />
          </Link>
          <Link to={traceHref(earnings.penalAndFeesYear.trace)} title="The journal lines behind this figure">
            <Headline label="Penal interest and fees, this year" value={formatPaise(earnings.penalAndFeesYear.value)} />
          </Link>
        </>
      }
      action={
        <Link to="/collections" className="g-btn pri lg">
          Record a payment
        </Link>
      }
      series={[
        { key: 'fromMembers', name: 'From members', color: IN },
        { key: 'toFederation', name: 'To the federation', color: OUT },
      ]}
      data={data.interestBy}
      chartLabel={(p) => `Interest from members and interest paid to the federation, ${p}; the gap between them is the margin the society keeps`}
      onDrill={(span) => drill({ kind: 'INTEREST', societyId, from: span.from, to: span.to, label: `Interest: ${span.label}` })}
      format={formatPaise}
      stats={
        <>
          <Link to={traceHref(earnings.month.trace)} title="Net interest income this month: the journal lines behind it">
            <MiniStat mark="₹" color="#e8455e" label="Net interest, this month" value={formatPaise(earnings.month.value)} />
          </Link>
          <Link to="/reports" title="Realised against theoretical margin, this year">
            <MiniStat mark="M" color="#8b5cf6" label={realised !== undefined ? `Margin realised of ${formatPaise(margin.theoretical)}` : 'Margin realised'} value={realised !== undefined ? percent(Math.min(realised, 9.99)) : 'Nothing due'} />
          </Link>
          <Link to={collections ? `/reports?tab=collections&month=${collections.month}` : '/reports?tab=collections'} title="Collection efficiency: paid against what fell due">
            <MiniStat mark="%" color="#2f4fd0" label={collections ? `Collection rate, ${monthLabel(collections.from)}` : 'Collection rate'} value={collections?.rate !== undefined ? percent(collections.rate, 1) : '–'} />
          </Link>
          <Link to="/collections">
            <MiniStat mark="✓" color="#1f9e6a" label="Due today" value={summary.dueToday.count ? plural(summary.dueToday.count, 'instalment') : 'Nothing'} />
          </Link>
        </>
      }
    />
  );
}

const AGE_COLOR: Record<string, string> = {
  CURRENT: '#7b5cf0',
  GRACE: '#fdcb6e',
  UPTO_30: '#f59a4f',
  UPTO_60: '#ff7a66',
  UPTO_90: '#e8455e',
  OVER_90: '#9f1239',
};

/** How the loans stand: the share on time in the middle, each bucket opening its loans. */
function Ageing({ data, societyId }: { data: SocietyDashboard; societyId: string }) {
  const drill = useDrill();
  const { ageing, summary } = data;
  const ties = ageing.total === ageing.ledger.value;
  const current = ageing.buckets.find((b) => b.key === 'CURRENT')?.amount ?? 0;
  const parts = ageing.buckets.filter((b) => b.amount > 0).map((b) => ({ key: b.key, name: b.label, value: b.amount, color: AGE_COLOR[b.key] ?? '#c4b5fd' }));
  return (
    <section className="g-card g-s4" aria-label="Ageing">
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>How loans stand</h2>
      <span className="g-sub" style={{ marginTop: 0 }}>{`${plural(summary.activeLoans, 'active loan')}, ${summary.closedLoans} closed`}</span>
      <RingDonut
        label={parts.map((p) => `${p.name} ${percent(p.value / ageing.total)}`).join(', ') || 'No loans yet'}
        parts={parts}
        center={ageing.total ? percent(current / ageing.total) : '–'}
        sub="on time"
        format={formatPaise}
        onPick={(i) => drill({ kind: 'SOCIETY_AGE', societyId, bucket: parts[i]!.key, label: `Loans: ${parts[i]!.name}` })}
      />
      <p className="g-sub" style={{ textAlign: 'center', margin: '10px 0 4px' }}>
        {summary.overdue.count > 0 ? (
          <>
            <b className="g-neg">{plural(summary.overdue.count, 'loan')}</b> overdue · {formatPaise(summary.overdue.amount)} · {summary.accruingPenal} past the grace period
          </>
        ) : (
          'Every member is up to date'
        )}
      </p>
      <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {ageing.buckets.filter((b) => b.key === 'CURRENT' || b.amount > 0).map((b) => (
          <li key={b.key}>
            <Link
              to={`/reports?tab=ageing&bucket=${b.key}`}
              className="hover:bg-[var(--g-subtle)]"
              style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16, padding: '5px 8px', margin: '0 -8px', borderRadius: 10, opacity: b.amount === 0 ? 0.55 : 1 }}
            >
              <span aria-hidden style={{ width: 12, height: 12, borderRadius: 4, background: AGE_COLOR[b.key] ?? '#c4b5fd' }} />
              {b.label} · {b.loans.length}
              <b className="num" style={{ marginLeft: 'auto' }}>{formatPaise(b.amount)}</b>
            </Link>
          </li>
        ))}
      </ul>
      <p className="g-sub" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '12px 0 0' }}>
        {ties ? <Check size={15} className="text-[var(--g-good)]" aria-hidden /> : <CircleAlert size={15} className="g-neg" aria-hidden />}
        <span>
          {ties ? 'Adds up to' : 'Does not add up to'}{' '}
          <Link to={tAccountHref(ACCOUNTS.LOANS_RECEIVABLE)} className="underline">
            Member Loans Receivable
          </Link>
        </span>
      </p>
    </section>
  );
}

function Recent({ societyId }: { societyId: string }) {
  const version = useAppStore((s) => s.world.eventCount);
  const clock = useAppStore((s) => s.world.clock);
  const repositories = useRepositories();
  const { data } = useQuery(`society-activity:${societyId}:${version}`, () => repositories.society.getActivity(societyId));
  return (
    <section className="g-card g-s5" aria-label="Recent activities">
      <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800 }}>Recent activities</h2>
      <ActivityList items={data ?? []} today={clock} />
    </section>
  );
}

const STAGE_PILL: Record<ApplicationStage, { label: string; color: string }> = {
  NEEDS_APPRAISAL: { label: 'To appraise', color: '#e84393' },
  AWAITING_DECISION: { label: 'To decide', color: '#e0580c' },
  READY_TO_POOL: { label: 'To batch', color: '#7b5cf0' },
  IN_POOL: { label: 'In a batch', color: '#2f4fd0' },
  DISBURSED: { label: 'Paid out', color: '#15803d' },
  REJECTED: { label: 'Turned down', color: '#5d5a70' },
};

function LatestApplications({ societyId }: { societyId: string }) {
  const version = useAppStore((s) => s.world.eventCount);
  const repositories = useRepositories();
  const { data } = useQuery(`society-latest-apps:${societyId}:${version}`, () => repositories.applications.getQueue(societyId));
  const rows = data
    ? Object.values(data)
        .flat()
        .sort((a, b) => (a.application.appliedOn < b.application.appliedOn ? 1 : a.application.appliedOn > b.application.appliedOn ? -1 : 0))
        .slice(0, 5)
    : [];
  return (
    <section className="g-card g-s7" aria-label="Latest applications">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 6 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Latest applications</h2>
          <span className="g-sub" style={{ marginTop: 0 }}>Where each member’s request stands</span>
        </div>
        <Link to="/applications" className="g-btn sm" style={{ background: '#e8455e', color: '#ffffff', borderColor: 'transparent' }}>
          See all
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="g-sub">No applications yet.</p>
      ) : (
        <div className="g-scroll">
          <table className="g-table tight">
            <caption className="sr-only">The latest applications and where each stands</caption>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Loan type</th>
                <th scope="col" className="r">Amount</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.application.id}>
                  <td>
                    <Link to={`/applications/${r.application.id}`} style={{ fontWeight: 800 }}>
                      {r.memberName}
                    </Link>
                    <span className="g-ref" style={{ display: 'block' }}>
                      Applied {formatDate(r.application.appliedOn)}
                    </span>
                  </td>
                  <td>{PURPOSE_LABEL[r.application.purpose]}</td>
                  <td className="r num">
                    <b>{formatPaise(r.amount)}</b>
                  </td>
                  <td>
                    <span style={{ display: 'inline-block', minWidth: 104, padding: '6px 12px', borderRadius: 8, background: STAGE_PILL[r.stage].color, color: '#ffffff', fontSize: 15, fontWeight: 700, textAlign: 'center' }}>
                      {STAGE_PILL[r.stage].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
