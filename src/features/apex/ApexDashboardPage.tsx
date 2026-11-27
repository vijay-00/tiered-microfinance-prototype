import { Banknote, CircleAlert, Download, TrendingUp, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { shortRef, type Activity, type BatchRow, type BatchStatus } from '@/domain/activity';
import type { NetworkAnalytics } from '@/domain/analytics';
import type { DrillQuery } from '@/domain/drilldown';
import type { FederationHome } from '@/domain/federation';
import { formatPaise } from '@/domain/money';
import { downloadCsv, rupeesCell, toCsv } from '@/lib/csv';
import { plural } from '@/lib/format';
import { percent } from '@/lib/labels';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { ActivityList, Headline, MiniStat, RingDonut, TrendCard } from './boards';
import { useDrill } from './drill';
import { Loading, PageHead } from './glass';
import { AgeingCard, CollectionCard, FunnelCard, LeagueTable, LoanTypeColumns, MoneyFlow } from './network';

/**
 * The federation's dashboard, for the Apex Officer and the owners (General
 * Manager, Assistant Registrar): the whole network at a glance, each figure
 * once. Every chart lifts what the pointer is on and opens what lies behind
 * it on a click.
 */
export function ApexDashboardPage() {
  const federation = useAppStore((s) => s.world.federation);
  const clock = useAppStore((s) => s.world.clock);
  const version = useAppStore((s) => s.world.eventCount);
  const repositories = useRepositories();
  const { data, error } = useQuery(`apex-home:${version}`, () => repositories.apex.getHome());
  const { data: analytics } = useQuery(`apex-analytics:${version}`, () => repositories.apex.getAnalytics());
  const { data: activity } = useQuery(`apex-activity:${version}`, () => repositories.apex.getActivity());
  const { data: batches } = useQuery(`apex-batches:${version}`, () => repositories.apex.getBatches());

  return (
    <>
      <PageHead
        title="Dashboard"
        sub={`${federation.name} · ${data ? plural(data.societies.length, 'member society', 'member societies') : 'member societies'} and its own members, as they stand today`}
        actions={
          data ? (
            <button type="button" className="g-btn" onClick={() => downloadCsv(`${federation.shortName}-exposure-${clock}.csv`, exposureCsv(data))}>
              <Download aria-hidden /> Export CSV
            </button>
          ) : null
        }
      />
      {error ? <p className="g-error">The figures could not be loaded: {error}</p> : null}
      {!data || !analytics ? <Loading /> : <Dashboard data={data} analytics={analytics} activity={activity ?? []} batches={batches ?? []} clock={clock} />}
    </>
  );
}

const STATUS: Record<BatchStatus, { label: string; color: string }> = {
  WAITING: { label: 'Waiting', color: '#e84393' },
  SANCTIONED: { label: 'Sanctioned', color: '#7b5cf0' },
  PAID_OUT: { label: 'Paid out', color: '#2f4fd0' },
  DECLINED: { label: 'Declined', color: '#d63851' },
  BUILDING: { label: 'Building', color: '#5d5a70' },
};

function Dashboard(props: { data: FederationHome; analytics: NetworkAnalytics; activity: readonly Activity[]; batches: readonly BatchRow[]; clock: string }) {
  const { data, analytics, batches } = props;
  const { totals } = data;
  const h = analytics.headline;
  return (
    <div className="g-dash">
      <div className="g-tiles g-s12">
        <div className="g-tile purple">
          <span className="g-tile-icon"><Wallet aria-hidden /></span>
          <span><b className="num">{formatPaise(h.outstanding)}</b>Owed by {plural(h.borrowers, 'member')}</span>
        </div>
        <div className="g-tile blue">
          <span className="g-tile-icon"><Banknote aria-hidden /></span>
          <span><b className="num">{formatPaise(h.disbursedYear)}</b>Paid out this year</span>
        </div>
        <div className="g-tile coral">
          <span className="g-tile-icon"><CircleAlert aria-hidden /></span>
          <span><b className="num">{percent(h.atRisk, 1)}</b>Portfolio at risk</span>
        </div>
        <div className="g-tile orange">
          <span className="g-tile-icon"><TrendingUp aria-hidden /></span>
          <span><b className="num">{formatPaise(totals.interestYear + (data.direct?.interestYear ?? 0))}</b>Interest this year</span>
        </div>
      </div>

      <Repayments data={data} analytics={analytics} />
      <WhereTheMoneyIs data={data} />

      <MoneyFlow data={analytics} />
      <CollectionCard data={analytics} />

      <LoanTypeColumns byPurpose={analytics.byPurpose} />
      <AgeingCard data={analytics} />
      <section className="g-card g-s4" aria-label="Recent activities">
        <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800 }}>Recent activities</h2>
        <ActivityList items={props.activity.slice(0, 4)} today={props.clock} compact />
      </section>

      <FunnelCard data={analytics} />
      <section className="g-card g-s7" aria-label="Society requests">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 6 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Society requests</h2>
            <span className="g-sub" style={{ marginTop: 0 }}>Batches sent up by societies</span>
          </div>
          <Link to="/apex/requests" className="g-btn sm" style={{ background: '#e8455e', color: '#ffffff', borderColor: 'transparent' }}>See all</Link>
        </div>
        {batches.length === 0 ? (
          <p className="g-sub">No batch has been sent up yet.</p>
        ) : (
          <div className="g-scroll">
            <table className="g-table tight">
              <caption className="sr-only">Batches sent to the federation, newest first</caption>
              <thead>
                <tr><th scope="col">Batch</th><th scope="col">Society</th><th scope="col" className="r">Members</th><th scope="col" className="r">Amount</th><th scope="col">Status</th></tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.pool.id}>
                    <td><Link to={`/apex/requests/${b.pool.id}`} style={{ fontWeight: 800 }}>{shortRef(b.pool)}</Link></td>
                    <td>{b.society}</td>
                    <td className="r num">{b.members}</td>
                    <td className="r num"><b>{formatPaise(b.pool.requestedAmount)}</b></td>
                    <td><span style={{ display: 'inline-block', minWidth: 104, padding: '6px 12px', borderRadius: 8, background: STATUS[b.status].color, color: '#ffffff', fontSize: 15, fontWeight: 700, textAlign: 'center' }}>{STATUS[b.status].label}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <LeagueTable data={analytics} />
    </div>
  );
}

/** Where the federation's money is: through its own members, with the societies, or sanctioned and not yet drawn. */
function WhereTheMoneyIs({ data }: { data: FederationHome }) {
  const drill = useDrill();
  const { totals } = data;
  const parts: ReadonlyArray<{ name: string; value: number; color: string; query: DrillQuery }> = [
    { name: 'Through federation', value: data.direct?.outstanding ?? 0, color: '#7b5cf0', query: { kind: 'LENDER', lender: 'FEDERATION' } },
    { name: 'Sanctioned, not drawn', value: totals.undrawn, color: '#fdcb6e', query: { kind: 'UNDRAWN' } },
    { name: 'Through society', value: totals.outstanding, color: '#ff7a66', query: { kind: 'SOCIETIES_OWE' } },
  ];
  const lent = parts.reduce((t, p) => t + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <section className="g-card g-s4" aria-label="Where the money is">
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Where the money is</h2>
      <span className="g-sub" style={{ marginTop: 0 }}>The federation’s money, lent and promised</span>
      <RingDonut
        label={parts.map((p) => `${p.name} ${lent ? percent(p.value / lent) : '0%'}`).join(', ')}
        parts={shown}
        center={formatPaise(lent)}
        sub="lent and sanctioned"
        format={formatPaise}
        onPick={(i) => drill(shown[i]!.query)}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 14 }}>
        {parts.map((p) => (
          <button
            key={p.name}
            type="button"
            className="g-pick"
            onClick={() => drill(p.query)}
            aria-label={`${p.name}: ${formatPaise(p.value)}. Show what is behind it`}
            style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16, width: '100%', padding: '5px 8px', margin: '0 -8px', borderRadius: 10, boxSizing: 'content-box' }}
          >
            <span style={{ width: 12, height: 12, borderRadius: 4, background: p.color }} />
            {p.name}
            <b className="num" style={{ marginLeft: 'auto' }}>{lent ? percent(p.value / lent) : '0%'}</b>
          </button>
        ))}
      </div>
    </section>
  );
}

function exposureCsv(data: FederationHome): string {
  return toCsv(
    ['Society', 'Credit limit', 'Sanctioned', 'Drawn', 'Outstanding', 'Headroom', 'On the day', 'Remittances', 'Members late', 'Late principal', 'Interest this year'],
    data.societies.map((r) => [
      r.society.name,
      rupeesCell(r.society.creditLimit),
      rupeesCell(r.sanctioned),
      rupeesCell(r.drawn),
      rupeesCell(r.outstanding),
      rupeesCell(r.headroom),
      r.punctuality.filter((p) => p === 'ON_TIME').length,
      r.punctuality.length,
      r.track.atRisk.loans,
      rupeesCell(r.track.atRisk.amount),
      rupeesCell(r.interestYear),
    ]),
  );
}

const IN = '#8e54e9';
const OUT = '#f7a76b';

/**
 * Repayments, as the reference: the year's two figures and the next action on
 * the left, money coming back by week, month or year, and the federation's
 * limits and own funds along the bottom.
 */
function Repayments({ data, analytics }: { data: FederationHome; analytics: NetworkAnalytics }) {
  const drill = useDrill();
  const { totals } = data;
  const oldest = data.requests[0];
  const repaidDirect = analytics.months.reduce((t, m) => t + m.fromDirect, 0);
  const used = totals.creditLimit > 0 ? totals.sanctioned / totals.creditLimit : 0;
  return (
    <TrendCard
      title="Repayments"
      sub="How money comes back up"
      label="Repayments"
      figures={
        <>
          <Headline label="Repaid through society, this year" value={formatPaise(totals.repaidYear)} />
          <Headline label="Repaid through federation, this year" value={formatPaise(repaidDirect)} />
        </>
      }
      action={
        <Link to={oldest ? `/apex/requests/${oldest.pool.id}` : '/apex/requests'} className="g-btn pri lg">
          {oldest ? 'Review the batch' : 'Society requests'}
        </Link>
      }
      series={[
        { key: 'fromSocieties', name: 'Through society', color: IN },
        { key: 'fromDirect', name: 'Through federation', color: OUT },
      ]}
      data={analytics.cameBack}
      chartLabel={(p) => `Money coming back to the federation, ${p}: from societies and from its own members`}
      format={formatPaise}
      onDrill={(span) => drill({ kind: 'CAME_BACK', from: span.from, to: span.to, label: `Came back: ${span.label}` })}
      stats={
        <>
          <MiniStat mark="L" color="#8b5cf6" label="Credit limit" value={formatPaise(totals.creditLimit)} />
          <MiniStat mark="%" color="#2f4fd0" label="Limit used" value={percent(used, 1)} />
          <MiniStat mark="₹" color="#e8455e" label="Set aside to lend" value={formatPaise(analytics.funds?.setAside ?? 0)} />
          <MiniStat mark="✓" color="#1f9e6a" label="Still free to lend" value={formatPaise(analytics.funds?.free ?? 0)} />
        </>
      }
    />
  );
}
