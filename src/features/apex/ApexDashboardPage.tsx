import * as Menu from '@radix-ui/react-dropdown-menu';
import { Banknote, Check, ChevronDown, Download, HandCoins, TrendingUp, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { shortRef, type Activity, type BatchRow, type BatchStatus } from '@/domain/activity';
import type { CameBackKey, NetworkAnalytics } from '@/domain/analytics';
import type { DrillQuery } from '@/domain/drilldown';
import type { FederationHome } from '@/domain/federation';
import { formatPaise } from '@/domain/money';
import { downloadCsv, rupeesCell, toCsv } from '@/lib/csv';
import { plural } from '@/lib/format';
import { percent } from '@/lib/labels';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { ActivityList, Headline, MiniStat, RingDonut, TrendCard } from './boards';
import { DrillTarget, useDrill } from './drill';
import { Loading, PageHead } from './glass';
import { CollectionCard, FunnelCard, LeagueTable, LoanTypeColumns, MoneyFlow, OverdueCard } from './network';
import { selectCurrentUser } from '@/store/selectors';
import type { Area, RegionMap } from '@/lib/tnmap';
import { areaKey, useArea } from './area';
import { TamilNaduMap } from './TamilNaduMap';

/**
 * The federation's dashboard, for the Apex Officer and the owners (General
 * Manager, Assistant Registrar): the whole network at a glance, each figure
 * once. Every chart lifts what the pointer is on and opens what lies behind
 * it on a click. The Tamil Nadu map on top picks a district, then a society,
 * and every figure below follows it.
 */
export function ApexDashboardPage() {
  const federation = useAppStore((s) => s.world.federation);
  const clock = useAppStore((s) => s.world.clock);
  const version = useAppStore((s) => s.world.eventCount);
  const repositories = useRepositories();
  const [area, setArea] = useArea();
  const at = `${version}:${areaKey(area)}`;
  const { data, error } = useQuery(`apex-home:${at}`, () => repositories.apex.getHome(area));
  const { data: analytics } = useQuery(`apex-analytics:${at}`, () => repositories.apex.getAnalytics(area));
  const { data: activity } = useQuery(`apex-activity:${at}`, () => repositories.apex.getActivity(area));
  const { data: batches } = useQuery(`apex-batches:${at}`, () => repositories.apex.getBatches(area));
  const { data: map } = useQuery(`apex-map:${version}`, () => repositories.apex.getMap());
  const picked = area.societyId ? map?.pins.find((p) => p.societyId === area.societyId && (!area.district || p.district === area.district)) : undefined;
  const showing = picked ? picked.short : area.district ? `${area.district} district` : area.region ? `${area.region} region` : undefined;

  return (
    <>
      <PageHead
        title="Dashboard"
        sub={
          showing
            ? `${federation.name} · showing ${showing} only, as it stands today`
            : `${federation.name} · ${data ? plural(data.societies.length, 'member society', 'member societies') : 'member societies'} and its own members, as they stand today`
        }
        actions={
          data ? (
            <button
              type="button"
              className="g-btn"
              onClick={() => downloadCsv(`${federation.shortName}-exposure-${showing ? `${showing.replace(/\W+/g, '-').toLowerCase()}-` : ''}${clock}.csv`, exposureCsv(data))}
            >
              <Download aria-hidden /> Export CSV
            </button>
          ) : null
        }
      />
      {error ? <p className="g-error">The figures could not be loaded: {error}</p> : null}
      {!data || !analytics ? (
        <Loading />
      ) : (
        <Dashboard data={data} analytics={analytics} activity={activity ?? []} batches={batches ?? []} clock={clock} map={map} area={area} onArea={setArea} />
      )}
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

function Dashboard(props: {
  data: FederationHome;
  analytics: NetworkAnalytics;
  activity: readonly Activity[];
  batches: readonly BatchRow[];
  clock: string;
  map: RegionMap | undefined;
  area: Area;
  onArea: (next: Area) => void;
}) {
  const { data, analytics, batches } = props;
  const h = analytics.headline;
  // The General Manager and the Assistant Registrar watch: they see the money and its health, not the working cards.
  const role = useAppStore((s) => selectCurrentUser(s).role);
  const owner = role === 'GENERAL_MANAGER' || role === 'REGISTRAR';
  const thisYear = { from: analytics.yearFrom, to: analytics.asOf };
  // This financial year's repayments, from the societies and the federation's own members.
  const year = analytics.cameBack.YEARLY.at(-1);
  const principalYear = (year?.societiesPrincipal ?? 0) + (year?.directPrincipal ?? 0);
  const interestYear = (year?.societiesInterest ?? 0) + (year?.directInterest ?? 0);
  return (
    <div className="g-dash g-home">
      <div className="g-tiles three g-s12">
        <DrillTarget className="g-tile blue" label={`Paid out this year: ${formatPaise(h.disbursedYear)}`} query={{ kind: 'PAID_OUT', ...thisYear, label: 'Paid out this year' }}>
          <span className="g-tile-icon"><Banknote aria-hidden /></span>
          <span><b className="num">{formatPaise(h.disbursedYear)}</b>Paid out this year</span>
        </DrillTarget>
        <DrillTarget className="g-tile green" label={`Principal repaid this year: ${formatPaise(principalYear)}`} query={{ kind: 'CAME_BACK', ...thisYear, part: 'PRINCIPAL', label: 'Principal repaid this year' }}>
          <span className="g-tile-icon"><HandCoins aria-hidden /></span>
          <span><b className="num">{formatPaise(principalYear)}</b>Principal repaid this year</span>
        </DrillTarget>
        <DrillTarget className="g-tile purple" label={`Owed by ${plural(h.borrowers, 'member')}: ${formatPaise(h.outstanding)}`} query={{ kind: 'OWED', label: `Owed by ${plural(h.borrowers, 'member')}` }}>
          <span className="g-tile-icon"><Wallet aria-hidden /></span>
          <span><b className="num">{formatPaise(h.outstanding)}</b>Owed by {plural(h.borrowers, 'member')}</span>
        </DrillTarget>
      </div>
      {/* The headline figures first, the map under them: a click on the map changes the figures just above it. */}
      {props.map ? <TamilNaduMap map={props.map} area={props.area} onArea={props.onArea} /> : null}
      <EmiCollected principal={principalYear} interest={interestYear} span={thisYear} />

      {owner ? (
        // The owners: the money, then how healthy it is, without the working cards.
        <>
          <OverdueCard data={analytics} className="g-s6" />
          <CollectionCard data={analytics} className="g-s6" />
          <MoneyFlow data={analytics} />
          <WhereTheMoneyIs data={data} />
          <LoanTypeColumns byPurpose={analytics.byPurpose} />
          <SocietyRequests batches={batches} className="g-s8" />
        </>
      ) : (
        <>
          <Repayments data={data} analytics={analytics} />
          <WhereTheMoneyIs data={data} />

          <MoneyFlow data={analytics} />
          <CollectionCard data={analytics} />

          <LoanTypeColumns byPurpose={analytics.byPurpose} />
          <OverdueCard data={analytics} />
          <section className="g-card g-s4" aria-label="Recent activities">
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800 }}>Recent activities</h2>
            <ActivityList items={props.activity.slice(0, 4)} today={props.clock} compact />
          </section>

          <FunnelCard data={analytics} />
          <SocietyRequests batches={batches} className="g-s7" />

          <LeagueTable data={analytics} />
        </>
      )}
    </div>
  );
}

/**
 * The EMIs that came back this year, from the societies and the federation's
 * own members, in all and split into principal and interest, with a bar for
 * the share of each.
 */
function EmiCollected({ principal, interest, span }: { principal: number; interest: number; span: { from: string; to: string } }) {
  const drill = useDrill();
  const [on, setOn] = useState<'PRINCIPAL' | 'INTEREST' | undefined>(undefined);
  const total = principal + interest;
  const share = (v: number) => (total > 0 ? v / total : 0);
  const open = (part?: 'PRINCIPAL' | 'INTEREST') =>
    drill({ kind: 'CAME_BACK', ...span, part, label: part === 'PRINCIPAL' ? 'Principal collected this year' : part === 'INTEREST' ? 'Interest collected this year' : 'EMI collected this year' });
  const segment = (part: 'PRINCIPAL' | 'INTEREST', value: number, color: string) => (
    <button
      type="button"
      className="g-emi-seg"
      aria-label={`${part === 'PRINCIPAL' ? 'Principal' : 'Interest'}: ${formatPaise(value)}, ${percent(share(value))}. Show what is behind it`}
      onMouseEnter={() => setOn(part)}
      onFocus={() => setOn(part)}
      onBlur={() => setOn(undefined)}
      onClick={() => open(part)}
      style={{ width: total > 0 ? `${share(value) * 100}%` : '50%', background: total > 0 ? color : 'transparent', opacity: on && on !== part ? 0.35 : 1 }}
    />
  );
  return (
    <section className="g-card g-s12 g-emi" aria-label="EMI collected this year">
      <DrillTarget className="g-emi-head" label={`Total EMI collected this year: ${formatPaise(total)}`} query={{ kind: 'CAME_BACK', ...span, label: 'EMI collected this year' }}>
        <span className="g-emi-icon"><TrendingUp aria-hidden /></span>
        <span className="g-emi-title">Total EMI collected this year</span>
        <b className="num g-emi-total">{formatPaise(total)}</b>
      </DrillTarget>
      <div className={`g-emi-bar${on ? ' on' : ''}`} onMouseLeave={() => setOn(undefined)}>
        {segment('PRINCIPAL', principal, PRINCIPAL)}
        {segment('INTEREST', interest, INTEREST)}
      </div>
      <div className="g-emi-parts">
        <button type="button" className={`g-pick${on === 'PRINCIPAL' ? ' on' : ''}`} onMouseEnter={() => setOn('PRINCIPAL')} onMouseLeave={() => setOn(undefined)} onClick={() => open('PRINCIPAL')} aria-label={`Principal collected this year: ${formatPaise(principal)}. Show what is behind it`}>
          <i style={{ background: PRINCIPAL }} />
          Principal <b className="num">{formatPaise(principal)}</b>
          <em>{total > 0 ? percent(share(principal)) : '–'}</em>
        </button>
        <button type="button" className={`g-pick${on === 'INTEREST' ? ' on' : ''}`} onMouseEnter={() => setOn('INTEREST')} onMouseLeave={() => setOn(undefined)} onClick={() => open('INTEREST')} aria-label={`Interest collected this year: ${formatPaise(interest)}. Show what is behind it`}>
          <i style={{ background: INTEREST }} />
          Interest <b className="num">{formatPaise(interest)}</b>
          <em>{total > 0 ? percent(share(interest)) : '–'}</em>
        </button>
      </div>
    </section>
  );
}

const PRINCIPAL = '#1f9e6a';
const INTEREST = '#f59e0b';

/** The latest batches the societies sent up, each opening its review. */
function SocietyRequests({ batches, className }: { batches: readonly BatchRow[]; className: string }) {
  return (
    <section className={`g-card ${className}`} aria-label="Society requests">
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

/** What part of the repayments the card shows: both together, or principal or interest alone. */
type Part = 'TOTAL' | 'PRINCIPAL' | 'INTEREST';
const PARTS: Record<Part, { name: string; sub: string; societies: CameBackKey; direct: CameBackKey }> = {
  TOTAL: { name: 'Principal + interest', sub: 'How money comes back up, principal and interest together', societies: 'fromSocieties', direct: 'fromDirect' },
  PRINCIPAL: { name: 'Principal', sub: 'How the principal lent comes back up', societies: 'societiesPrincipal', direct: 'directPrincipal' },
  INTEREST: { name: 'Interest', sub: 'The interest that comes back up', societies: 'societiesInterest', direct: 'directInterest' },
};

/**
 * Repayments, as the reference: the year's two figures and the next action on
 * the left, money coming back by week, month or year, and the federation's
 * limits and own funds along the bottom. A choice beside the title shows
 * principal and interest together, or either alone.
 */
function Repayments({ data, analytics }: { data: FederationHome; analytics: NetworkAnalytics }) {
  const drill = useDrill();
  const [part, setPart] = useState<Part>('TOTAL');
  const { totals } = data;
  const oldest = data.requests[0];
  const shown = PARTS[part];
  const year = analytics.cameBack.YEARLY.at(-1);
  const partOf = part === 'TOTAL' ? undefined : part;
  const thisYear = { from: analytics.yearFrom, to: analytics.asOf };
  const suffix = part === 'TOTAL' ? '' : ` · ${shown.name.toLowerCase()}`;
  const used = totals.creditLimit > 0 ? totals.sanctioned / totals.creditLimit : 0;
  return (
    <TrendCard
      title="Repayments"
      sub={shown.sub}
      label="Repayments"
      control={
        <Menu.Root>
          <Menu.Trigger className="g-chev" aria-label={`Show repayments as: ${shown.name}`} title={shown.name}>
            <ChevronDown aria-hidden />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className="g-chev-menu" align="start" sideOffset={6}>
              <Menu.RadioGroup value={part} onValueChange={(v) => setPart(v as Part)}>
                {(Object.keys(PARTS) as Part[]).map((p) => (
                  <Menu.RadioItem key={p} value={p} className="g-chev-item">
                    <span className="g-chev-tick">
                      <Menu.ItemIndicator>
                        <Check aria-hidden />
                      </Menu.ItemIndicator>
                    </span>
                    {PARTS[p].name}
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      }
      figures={
        <>
          <DrillTarget
            label={`Repaid through society, this year${suffix}: ${formatPaise(year?.[shown.societies] ?? 0)}`}
            query={{ kind: 'CAME_BACK', ...thisYear, part: partOf, via: 'SOCIETY', label: `Repaid through society, this year${suffix}` }}
          >
            <Headline label={`Repaid through society, this year${suffix}`} value={formatPaise(year?.[shown.societies] ?? 0)} />
          </DrillTarget>
          <DrillTarget
            label={`Repaid through federation, this year${suffix}: ${formatPaise(year?.[shown.direct] ?? 0)}`}
            query={{ kind: 'CAME_BACK', ...thisYear, part: partOf, via: 'FEDERATION', label: `Repaid through federation, this year${suffix}` }}
          >
            <Headline label={`Repaid through federation, this year${suffix}`} value={formatPaise(year?.[shown.direct] ?? 0)} />
          </DrillTarget>
        </>
      }
      action={
        <Link to={oldest ? `/apex/requests/${oldest.pool.id}` : '/apex/requests'} className="g-btn pri lg">
          {oldest ? 'Review the batch' : 'Society requests'}
        </Link>
      }
      series={[
        { key: shown.societies, name: 'Through society', color: IN },
        { key: shown.direct, name: 'Through federation', color: OUT },
      ]}
      data={analytics.cameBack}
      chartLabel={(p) => `${shown.name} coming back to the federation, ${p}: from societies and from its own members`}
      format={formatPaise}
      onDrill={(span) => drill({ kind: 'CAME_BACK', from: span.from, to: span.to, part: partOf, label: `${shown.name} came back: ${span.label}` })}
      stats={
        <>
          <DrillTarget label={`Credit limit: ${formatPaise(totals.creditLimit)}`} query={{ kind: 'LIMITS' }}>
            <MiniStat mark="L" color="#8b5cf6" label="Credit limit" value={formatPaise(totals.creditLimit)} />
          </DrillTarget>
          <DrillTarget label={`Limit used: ${percent(used, 1)}`} query={{ kind: 'LIMITS' }}>
            <MiniStat mark="%" color="#2f4fd0" label="Limit used" value={percent(used, 1)} />
          </DrillTarget>
          <DrillTarget label={`Set aside to lend: ${formatPaise(analytics.funds?.setAside ?? 0)}`} query={{ kind: 'FUNDS' }}>
            <MiniStat mark="₹" color="#e8455e" label="Set aside to lend" value={formatPaise(analytics.funds?.setAside ?? 0)} />
          </DrillTarget>
          <DrillTarget label={`Still free to lend: ${formatPaise(analytics.funds?.free ?? 0)}`} query={{ kind: 'FUNDS' }}>
            <MiniStat mark="✓" color="#1f9e6a" label="Still free to lend" value={formatPaise(analytics.funds?.free ?? 0)} />
          </DrillTarget>
        </>
      }
    />
  );
}
