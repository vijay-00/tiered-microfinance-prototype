import { Banknote, CircleAlert, HandCoins, Wallet } from 'lucide-react';
import type { Health, NetworkAnalytics } from '@/domain/analytics';
import { formatPaise } from '@/domain/money';
import { formatDate, plural } from '@/lib/format';
import { percent, PURPOSE_LABEL } from '@/lib/labels';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { Loading, PageHead, Pill } from './glass';

/**
 * The owners' view: the whole network's health in one page, for the General
 * Manager, the Assistant Registrar and the Apex Officer. Money out and in,
 * how well members pay, where the money sits, how late loans are, how
 * applications move, and each society side by side.
 */
export function AnalyticsPage() {
  const version = useAppStore((s) => s.world.eventCount);
  const repositories = useRepositories();
  const { data, error } = useQuery(`analytics:${version}`, () => repositories.apex.getAnalytics());
  return (
    <>
      <PageHead
        title="Analytics"
        sub={data ? `The whole network, this financial year: ${formatDate(data.yearFrom)} to ${formatDate(data.asOf)}` : 'The whole network, this financial year'}
      />
      {error ? <p className="g-error">The figures could not be loaded: {error}</p> : null}
      {!data ? <Loading /> : <Analytics data={data} />}
    </>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1] ?? iso;

const HEALTH: Record<Health, { label: string; tone: 'good' | 'warn' | 'bad' }> = {
  GOOD: { label: '✓ Healthy', tone: 'good' },
  WATCH: { label: '◷ Watch', tone: 'warn' },
  RISK: { label: '! At risk', tone: 'bad' },
};

function Analytics({ data }: { data: NetworkAnalytics }) {
  const { headline: h } = data;
  const efficiencies = data.months.map((m) => m.efficiency).filter((e): e is number => e !== undefined);
  const efficiency = efficiencies.length ? efficiencies.reduce((a, b) => a + b, 0) / efficiencies.length : undefined;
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
          <span className="g-tile-icon"><HandCoins aria-hidden /></span>
          <span><b className="num">{formatPaise(h.collectedYear)}</b>Collected this year</span>
        </div>
      </div>

      <MoneyFlow data={data} />

      <section className="g-card g-s4 g-col" aria-label="Collection efficiency">
        <span className="g-lbl">Collection efficiency</span>
        <div className="g-big sm num">{efficiency === undefined ? '–' : percent(efficiency)}</div>
        <div className="g-sub">Of every rupee that fell due, how much members paid</div>
        <div aria-hidden="true" style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 90, marginTop: 18 }}>
          {data.months.map((m) => (
            <span key={m.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
              <span style={{ width: '100%', borderRadius: 6, height: `${Math.max(4, (m.efficiency ?? 0) * 100)}%`, background: m.efficiency === undefined ? 'var(--g-track)' : m.efficiency >= 0.95 ? '#15803d' : m.efficiency >= 0.8 ? '#f59a4f' : '#d63851' }} />
              <span style={{ fontSize: 13, color: 'var(--g-muted)' }}>{monthName(m.month).slice(0, 1)}</span>
            </span>
          ))}
        </div>
        <div className="g-foot">
          <span>Societies’ repayments on time</span>
          <b className="g-strong">{data.remittancesOnTime.total ? `${data.remittancesOnTime.onTime} of ${data.remittancesOnTime.total}` : 'None due yet'}</b>
        </div>
      </section>

      <Donut
        label="Where the money is"
        sub="Principal owed, by lender"
        parts={[
          { name: 'Through societies', value: data.byLender.societies, color: '#6d4ee0' },
          { name: 'Federation’s own members', value: data.byLender.direct, color: '#3b82f6' },
        ]}
      />
      <Donut
        label="By loan type"
        sub="Principal owed, by purpose"
        parts={data.byPurpose.map((p, i) => ({ name: `${PURPOSE_LABEL[p.purpose]} · ${plural(p.loans, 'loan')}`, value: p.outstanding, color: ['#e0580c', '#f7a76b', '#fdcb6e'][i] ?? '#c4b5fd' }))}
      />

      <section className="g-card g-s4" aria-label="Loan ageing">
        <span className="g-lbl">How late loans are</span>
        <div className="g-sub">Principal owed, by days past due</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16 }}>
          {data.ageing.map((b, i) => {
            const share = h.outstanding > 0 ? b.principal / h.outstanding : 0;
            const color = ['#15803d', '#f59a4f', '#e0580c', '#d63851', '#9f1239'][i];
            return (
              <div key={b.label}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15 }}>
                  <span>{b.label}</span>
                  <b className="num">{formatPaise(b.principal)} <span className="g-muted" style={{ fontWeight: 500 }}>· {plural(b.loans, 'loan')}</span></b>
                </div>
                <div className="g-bar" style={{ marginTop: 6 }}>
                  <span style={{ width: `${share * 100}%`, background: color }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="g-card g-s6" aria-label="From application to payout">
        <span className="g-lbl">From application to payout · this year</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 }}>
          {[
            { step: 'Applied', n: data.funnel.applied, color: '#7c3aed' },
            { step: 'Visited by the field officer', n: data.funnel.visited, color: '#6d4ee0' },
            { step: 'Approved', n: data.funnel.approved, color: '#3b82f6' },
            { step: 'Paid out', n: data.funnel.paidOut, color: '#2f4fd0' },
          ].map((s) => {
            const share = data.funnel.applied ? s.n / data.funnel.applied : 0;
            return (
              <div key={s.step} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ width: 210, flexShrink: 0, fontSize: 15 }}>{s.step}</span>
                <span style={{ flex: 1, height: 34, borderRadius: 10, background: 'var(--g-subtle)', overflow: 'hidden' }}>
                  <span style={{ display: 'flex', alignItems: 'center', height: '100%', width: `${Math.max(share * 100, s.n ? 8 : 0)}%`, background: s.color, color: '#ffffff', fontWeight: 800, paddingLeft: 10, boxSizing: 'border-box' }}>{s.n || ''}</span>
                </span>
                <span className="num" style={{ width: 52, textAlign: 'right', fontWeight: 700 }}>{data.funnel.applied ? percent(share) : '–'}</span>
              </div>
            );
          })}
        </div>
        <div className="g-foot">
          <span>{plural(data.funnel.rejected, 'application')} turned down</span>
          <span>
            Decided in <b className="g-strong">{data.funnel.daysToDecide === undefined ? '–' : plural(Math.round(data.funnel.daysToDecide), 'day')}</b> · paid out{' '}
            <b className="g-strong">{data.funnel.daysToPay === undefined ? '–' : plural(Math.round(data.funnel.daysToPay), 'day')}</b> later, on average
          </span>
        </div>
      </section>

      <section className="g-card g-s6" aria-label="Income and funds">
        <span className="g-lbl">The federation’s income · this year</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16, marginTop: 10 }}>
          <div>
            <div className="g-fig num">{formatPaise(data.income.fromSocieties)}</div>
            <div className="g-sub">Interest from societies, at the wholesale rate</div>
          </div>
          <div>
            <div className="g-fig num">{formatPaise(data.income.fromDirect)}</div>
            <div className="g-sub">Interest from its own members, all the federation’s</div>
          </div>
        </div>
        {data.funds ? (
          <>
            <div className="g-limh" style={{ marginTop: 22 }}>
              <span>Own funds for direct lending</span>
              <span><b>{formatPaise(data.funds.lent)}</b> lent of {formatPaise(data.funds.setAside)}</span>
            </div>
            <div className="g-bar" style={{ height: 14, marginTop: 8 }}>
              <span style={{ width: `${data.funds.setAside ? (data.funds.lent / data.funds.setAside) * 100 : 0}%`, background: '#6d4ee0' }} />
            </div>
            <div className="g-sub">{formatPaise(data.funds.free)} still free to lend</div>
          </>
        ) : null}
      </section>

      <section className="g-card flush g-s12" aria-label="Societies side by side">
        <div className="g-listhead">
          <b>Societies side by side</b>
          <span className="rt">Healthy: under 5% at risk and 90% of repayments on time</span>
        </div>
        <div className="g-scroll">
          <table className="g-table">
            <caption className="sr-only">Each member society: what it owes, its limit, how late its members are, and its repayments</caption>
            <thead>
              <tr>
                <th scope="col">Society</th>
                <th scope="col" className="r">Owes the federation</th>
                <th scope="col" className="r">Credit limit used</th>
                <th scope="col" className="r">Members at risk</th>
                <th scope="col" className="r">Repayments on time</th>
                <th scope="col" className="r">Borrowers</th>
                <th scope="col">Health</th>
              </tr>
            </thead>
            <tbody>
              {data.league.map((row) => (
                <tr key={row.society.id}>
                  <td><b>{row.society.name}</b><span className="g-ref" style={{ display: 'block' }}>{row.society.district}</span></td>
                  <td className="r num"><b>{formatPaise(row.outstanding)}</b></td>
                  <td className="r num">{percent(row.limitUsed, 1)}</td>
                  <td className="r num">{percent(row.atRisk, 1)}</td>
                  <td className="r num">{row.onTime === undefined ? 'None yet' : percent(row.onTime)}</td>
                  <td className="r num">{row.borrowers}</td>
                  <td><Pill tone={HEALTH[row.health].tone}>{HEALTH[row.health].label}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** Paid out and collected, month by month: purple out, orange in. */
function MoneyFlow({ data }: { data: NetworkAnalytics }) {
  const max = Math.max(1, ...data.months.flatMap((m) => [m.disbursed, m.collected]));
  return (
    <section className="g-card g-s8" aria-label="Money out and money in">
      <div className="g-cardhead">
        <span className="g-lbl">Money out and money in · by month</span>
        <span className="g-leg">
          <span><i className="g-key" style={{ background: '#6d4ee0' }} />Paid out</span>
          <span><i className="g-key" style={{ background: '#f59a4f' }} />Collected</span>
        </span>
      </div>
      <div role="img" aria-label={`Paid out and collected each month from ${monthName(data.yearFrom)}`} style={{ display: 'flex', alignItems: 'flex-end', gap: 14, height: 230, marginTop: 22, paddingBottom: 4, borderBottom: '1px solid var(--g-line2)' }}>
        {data.months.map((m) => (
          <div key={m.month} style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 4 }} title={`${monthName(m.month)}: paid out ${formatPaise(m.disbursed)}, collected ${formatPaise(m.collected)}`}>
            <span style={{ width: '40%', maxWidth: 22, height: `${(m.disbursed / max) * 100}%`, minHeight: m.disbursed ? 4 : 0, borderRadius: '6px 6px 2px 2px', background: 'linear-gradient(180deg, #8e54e9, #6d4ee0)' }} />
            <span style={{ width: '40%', maxWidth: 22, height: `${(m.collected / max) * 100}%`, minHeight: m.collected ? 4 : 0, borderRadius: '6px 6px 2px 2px', background: 'linear-gradient(180deg, #fbb27a, #f59a4f)' }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 14, marginTop: 8 }}>
        {data.months.map((m) => (
          <span key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: 14, color: 'var(--g-muted)' }}>{monthName(m.month)}</span>
        ))}
      </div>
      {max <= 1 ? <p className="g-sub" style={{ textAlign: 'center' }}>No money has moved yet this year. It fills in as loans are paid out and repaid.</p> : null}
    </section>
  );
}

function Donut({ label, sub, parts }: { label: string; sub: string; parts: ReadonlyArray<{ name: string; value: number; color: string }> }) {
  const total = parts.reduce((t, p) => t + p.value, 0);
  const r = 70;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <section className="g-card g-s4" aria-label={label}>
      <span className="g-lbl">{label}</span>
      <div className="g-sub">{sub}</div>
      <div className="g-donut">
        <svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label={parts.map((p) => `${p.name} ${total ? percent(p.value / total) : '0%'}`).join(', ')}>
          <circle cx="90" cy="90" r={r} fill="none" stroke="var(--g-track)" strokeWidth="24" />
          {total > 0
            ? parts.map((p) => {
                const len = (p.value / total) * c;
                const el = (
                  <circle key={p.name} cx="90" cy="90" r={r} fill="none" stroke={p.color} strokeWidth="24" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 90 90)" />
                );
                offset += len;
                return el;
              })
            : null}
        </svg>
        <div className="g-donut-mid">
          <b className="num">{formatPaise(total)}</b>
          <span>owed in all</span>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {parts.length === 0 ? <span className="g-sub">No loans running yet.</span> : null}
        {parts.map((p) => (
          <span key={p.name} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15 }}>
            <i className="g-key" style={{ background: p.color, margin: 0 }} />
            {p.name}
            <b className="num" style={{ marginLeft: 'auto' }}>{total ? percent(p.value / total) : '0%'}</b>
          </span>
        ))}
      </div>
    </section>
  );
}
