import { Building2, Download, Inbox, TrendingUp, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { shortRef, type Activity, type BatchRow, type BatchStatus } from '@/domain/activity';
import type { NetworkAnalytics } from '@/domain/analytics';
import type { FederationHome } from '@/domain/federation';
import { formatPaise } from '@/domain/money';
import { downloadCsv, rupeesCell, toCsv } from '@/lib/csv';
import { plural } from '@/lib/format';
import { percent } from '@/lib/labels';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { ActivityList, Headline, MiniStat, RingDonut, TrendCard } from './boards';
import { Loading, PageHead } from './glass';

/**
 * E1: the federation's book, laid out like the reference the federation
 * chose: four gradient tiles, the repayments chart with its figures, where the
 * money is, what happened lately, and the batches societies sent up.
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
        title="Exposure"
        sub={`${federation.name} · ${data ? plural(data.societies.length, 'member society', 'member societies') : 'member societies'} as they stand today`}
        actions={
          data ? (
            <button type="button" className="g-btn" onClick={() => downloadCsv(`${federation.shortName}-exposure-${clock}.csv`, exposureCsv(data))}>
              <Download aria-hidden /> Export CSV
            </button>
          ) : null
        }
      />
      {error ? <p className="g-error">The figures could not be loaded: {error}</p> : null}
      {!data || !analytics ? <Loading /> : <Exposure data={data} analytics={analytics} activity={activity ?? []} batches={batches ?? []} clock={clock} />}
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

function Exposure(props: { data: FederationHome; analytics: NetworkAnalytics; activity: readonly Activity[]; batches: readonly BatchRow[]; clock: string }) {
  const { data, analytics, batches } = props;
  const { totals } = data;
  const direct = data.direct;
  const asked = data.requests.reduce((t, r) => t + r.pool.requestedAmount, 0);
  const parts = [
    { name: 'Direct members', value: direct?.outstanding ?? 0, color: '#7b5cf0' },
    { name: 'Sanctioned, not drawn', value: totals.undrawn, color: '#fdcb6e' },
    { name: 'With the societies', value: totals.outstanding, color: '#ff7a66' },
  ];
  const lent = parts.reduce((t, p) => t + p.value, 0);
  return (
    <div className="g-dash">
      <div className="g-tiles g-s12">
        <Link to="/apex/societies" className="g-tile purple">
          <span className="g-tile-icon"><Building2 aria-hidden /></span>
          <span><b className="num">{formatPaise(totals.outstanding)}</b>Owed by societies</span>
        </Link>
        <Link to="/members" className="g-tile blue">
          <span className="g-tile-icon"><Users aria-hidden /></span>
          <span><b className="num">{formatPaise(direct?.outstanding ?? 0)}</b>Lent to direct members</span>
        </Link>
        <Link to="/apex/requests" className="g-tile coral">
          <span className="g-tile-icon"><Inbox aria-hidden /></span>
          <span><b className="num">{formatPaise(asked)}</b>{data.requests.length > 0 ? 'Needs your decision' : 'Nothing waiting'}</span>
        </Link>
        <div className="g-tile orange">
          <span className="g-tile-icon"><TrendingUp aria-hidden /></span>
          <span><b className="num">{formatPaise(totals.interestYear + (direct?.interestYear ?? 0))}</b>Interest this year</span>
        </div>
      </div>

      <Repayments data={data} analytics={analytics} />

      <section className="g-card g-s4" aria-label="Where the money is">
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Where the money is</h2>
        <RingDonut
          label={parts.map((p) => `${p.name} ${lent ? percent(p.value / lent) : '0%'}`).join(', ')}
          parts={parts}
          center={formatPaise(lent)}
          sub="lent and sanctioned"
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 18 }}>
          {parts.map((p) => (
            <span key={p.name} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16 }}>
              <span style={{ width: 12, height: 12, borderRadius: 4, background: p.color }} />
              {p.name}
              <b className="num" style={{ marginLeft: 'auto' }}>{lent ? percent(p.value / lent) : '0%'}</b>
            </span>
          ))}
        </div>
      </section>

      <section className="g-card g-s5" aria-label="Recent activities">
        <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800 }}>Recent activities</h2>
        <ActivityList items={props.activity} today={props.clock} />
      </section>

      <section className="g-card g-s7" aria-label="Funding requests">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 6 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Funding requests</h2>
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
    </div>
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
 * Repayments, exactly as the reference: the year's two figures and the next
 * action on the left, money coming back by week, month or year, and the
 * federation's funds and limits along the bottom.
 */
function Repayments({ data, analytics }: { data: FederationHome; analytics: NetworkAnalytics }) {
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
          {oldest ? 'Review the batch' : 'Funding requests'}
        </Link>
      }
      series={[
        { key: 'fromSocieties', name: 'Through society', color: IN },
        { key: 'fromDirect', name: 'Through federation', color: OUT },
      ]}
      data={analytics.cameBack}
      chartLabel={(p) => `Money coming back to the federation, ${p}: from societies and from its own members`}
      format={formatPaise}
      stats={
        <>
          <MiniStat mark="₹" color="#e8455e" label="Set aside" value={formatPaise(analytics.funds?.setAside ?? 0)} />
          <MiniStat mark="L" color="#8b5cf6" label="Credit limit" value={formatPaise(totals.creditLimit)} />
          <MiniStat mark="%" color="#2f4fd0" label="Limit used" value={percent(used, 1)} />
          <MiniStat mark={totals.late.loans ? '!' : '✓'} color={totals.late.loans ? '#d63851' : '#1f9e6a'} label="Loans late" value={totals.late.loans ? plural(totals.late.loans, 'loan') : 'None'} />
        </>
      }
    />
  );
}
