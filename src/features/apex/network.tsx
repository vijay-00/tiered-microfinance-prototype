import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Health, NetworkAnalytics } from '@/domain/analytics';
import { endOfMonth, minISO } from '@/domain/dates';
import { formatPaise } from '@/domain/money';
import { monthLabel } from '@/domain/reporting';
import { loanTypes } from '@/domain/types';
import { plural } from '@/lib/format';
import { percent, PURPOSE_LABEL } from '@/lib/labels';
import { useAppStore } from '@/store/context';
import { DrillTarget, useDrill } from './drill';
import { Pill } from './glass';

/**
 * The whole network's charts, for the federation's dashboard. Every chart
 * answers a hover with what it is and a click with what lies behind it.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1] ?? iso;

/** The month a chart's bar stands for, ending no later than today. */
function useMonthSpan() {
  const clock = useAppStore((s) => s.world.clock);
  return (month: string) => ({ from: month, to: minISO(endOfMonth(month), clock), label: monthLabel(month) });
}

/** Where a hover card sits over a bar: above a short one, beside a tall one. */
function tipPlace(top: number, i: number, last: number): React.CSSProperties {
  if (top <= 55) return { bottom: `calc(${top}% + 12px)`, left: '50%', transform: `translateX(${i === 0 ? '-18%' : i === last ? '-82%' : '-50%'})` };
  return i > last / 2 ? { bottom: '25%', right: 'calc(100% + 8px)' } : { bottom: '25%', left: 'calc(100% + 8px)' };
}

function Tip({ title, rows, note, style }: { title: string; rows: ReadonlyArray<{ name: string; value: string; color: string }>; note?: string; style: React.CSSProperties }) {
  return (
    <span aria-hidden className="g-tip" style={style}>
      <b className="t">{title}</b>
      {rows.map((r) => (
        <span key={r.name} className="row">
          <i style={{ background: r.color }} />
          <span>{r.name}</span>
          <b className="num">{r.value}</b>
        </span>
      ))}
      {note ? <span className="g-muted" style={{ display: 'block', fontSize: 14, marginTop: 4 }}>{note}</span> : null}
      <span className="hint">Click for details</span>
    </span>
  );
}

/** Paid out and collected, month by month: purple out, orange in. */
export function MoneyFlow({ data, className = 'g-s8' }: { data: NetworkAnalytics; className?: string }) {
  const max = Math.max(1, ...data.months.flatMap((m) => [m.disbursed, m.collected]));
  const [at, setAt] = useState<number | undefined>(undefined);
  const drill = useDrill();
  const span = useMonthSpan();
  const last = data.months.length - 1;
  return (
    <section className={`g-card ${className}`} aria-label="Money out and money in">
      <div className="g-cardhead">
        <span className="g-lbl">Money out and money in · by month</span>
        <span className="g-leg">
          <span><i className="g-key" style={{ background: '#6d4ee0' }} />Paid out</span>
          <span><i className="g-key" style={{ background: '#f59a4f' }} />Collected</span>
        </span>
      </div>
      <div
        role="group"
        aria-label={`Paid out and collected each month from ${monthName(data.yearFrom)}`}
        className={at !== undefined ? 'g-dim' : undefined}
        style={{ display: 'flex', alignItems: 'flex-end', gap: 14, height: 230, marginTop: 22, paddingBottom: 4, borderBottom: '1px solid var(--g-line2)' }}
        onMouseLeave={() => setAt(undefined)}
      >
        {data.months.map((m, i) => {
          const top = (Math.max(m.disbursed, m.collected) / max) * 100;
          const on = at === i;
          return (
            <button
              key={m.month}
              type="button"
              className={`g-pick${on ? ' on' : ''}`}
              aria-label={`${monthLabel(m.month)}: paid out ${formatPaise(m.disbursed)}, collected ${formatPaise(m.collected)}. Show what is behind it`}
              onMouseEnter={() => setAt(i)}
              onFocus={() => setAt(i)}
              onBlur={() => setAt(undefined)}
              onClick={() => drill({ kind: 'FLOW', ...span(m.month) })}
              style={{ position: 'relative', flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 4, borderRadius: 10, background: on ? 'rgba(109, 78, 224, 0.07)' : undefined }}
            >
              <span style={{ width: '40%', maxWidth: 22, height: `${(m.disbursed / max) * 100}%`, minHeight: m.disbursed ? 4 : 0, borderRadius: '6px 6px 2px 2px', background: 'linear-gradient(180deg, #8e54e9, #6d4ee0)' }} />
              <span style={{ width: '40%', maxWidth: 22, height: `${(m.collected / max) * 100}%`, minHeight: m.collected ? 4 : 0, borderRadius: '6px 6px 2px 2px', background: 'linear-gradient(180deg, #fbb27a, #f59a4f)' }} />
              {on ? (
                <Tip
                  title={monthLabel(m.month)}
                  rows={[
                    { name: 'Paid out', value: formatPaise(m.disbursed), color: '#6d4ee0' },
                    { name: 'Collected', value: formatPaise(m.collected), color: '#f59a4f' },
                  ]}
                  note={m.efficiency !== undefined ? `Collected ${percent(m.efficiency)} of what fell due` : undefined}
                  style={tipPlace(top, i, last)}
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 14, marginTop: 8 }}>
        {data.months.map((m, i) => (
          <span key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: 14, color: at === i ? 'var(--g-ink)' : 'var(--g-muted)', fontWeight: at === i ? 800 : 500 }}>{monthName(m.month)}</span>
        ))}
      </div>
      {max <= 1 ? <p className="g-sub" style={{ textAlign: 'center' }}>No money has moved yet this year. It fills in as loans are paid out and repaid.</p> : null}
    </section>
  );
}

/** Of every rupee that fell due, how much members paid: the year, then each month. */
export function CollectionCard({ data, className = 'g-s4' }: { data: NetworkAnalytics; className?: string }) {
  const [at, setAt] = useState<number | undefined>(undefined);
  const drill = useDrill();
  const span = useMonthSpan();
  const rated = data.months.filter((m) => m.efficiency !== undefined);
  const due = rated.reduce((t, m) => t + m.due, 0);
  const paid = rated.reduce((t, m) => t + Math.min(m.collected, m.due), 0);
  const last = data.months.length - 1;
  const tone = (e: number | undefined) => (e === undefined ? 'var(--g-track)' : e >= 0.95 ? '#15803d' : e >= 0.8 ? '#f59a4f' : '#d63851');
  return (
    <section className={`g-card ${className} g-col`} aria-label="Collection efficiency">
      <span className="g-lbl">Collection efficiency</span>
      <DrillTarget
        label={`Collection efficiency this year: ${due > 0 ? percent(paid / due) : 'nothing fell due'}`}
        query={{ kind: 'COLLECTION', from: data.yearFrom, to: data.asOf, label: 'Collection this year' }}
      >
        <div className="g-big sm num">{due > 0 ? percent(paid / due) : '–'}</div>
      </DrillTarget>
      <div className="g-sub">Of every rupee that fell due this year, how much members paid</div>
      <div role="group" aria-label="Collection efficiency each month" className={at !== undefined ? 'g-dim' : undefined} style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 110, marginTop: 18 }} onMouseLeave={() => setAt(undefined)}>
        {data.months.map((m, i) => {
          const on = at === i;
          const h = Math.max(4, (m.efficiency ?? 0) * 100);
          return (
            <button
              key={m.month}
              type="button"
              className={`g-pick${on ? ' on' : ''}`}
              aria-label={`${monthLabel(m.month)}: ${m.efficiency === undefined ? 'nothing fell due' : `${percent(m.efficiency)} collected`}. Show what is behind it`}
              onMouseEnter={() => setAt(i)}
              onFocus={() => setAt(i)}
              onBlur={() => setAt(undefined)}
              onClick={() => drill({ kind: 'COLLECTION', ...span(m.month) })}
              style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}
            >
              <span style={{ width: '100%', borderRadius: 6, height: `${h}%`, background: tone(m.efficiency) }} />
              <span style={{ fontSize: 13, color: on ? 'var(--g-ink)' : 'var(--g-muted)', fontWeight: on ? 800 : 500 }}>{monthName(m.month).slice(0, 1)}</span>
              {on ? (
                <Tip
                  title={monthLabel(m.month)}
                  rows={[
                    { name: 'Fell due', value: formatPaise(m.due), color: '#f59a4f' },
                    { name: 'Collected', value: formatPaise(m.collected), color: '#15803d' },
                  ]}
                  note={m.efficiency === undefined ? 'Nothing fell due' : `${percent(m.efficiency)} collected`}
                  style={tipPlace(Math.min(h, 60), i, last)}
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="g-foot">
        <span>Societies’ repayments on time</span>
        <b className="g-strong">{data.remittancesOnTime.total ? `${data.remittancesOnTime.onTime} of ${data.remittancesOnTime.total}` : 'None due yet'}</b>
      </div>
    </section>
  );
}

const TYPE_COLOR = ['#e0580c', '#8e54e9', '#2f4fd0', '#1f9e6a'];

/** Each loan type as an upright column, with its amount above and its loans below. */
export function LoanTypeColumns({ byPurpose, className = 'g-s4' }: { byPurpose: NetworkAnalytics['byPurpose']; className?: string }) {
  const [at, setAt] = useState<number | undefined>(undefined);
  const drill = useDrill();
  // Every type offered today, even at nothing, so the columns compare like with like.
  const rows = [...byPurpose];
  for (const t of loanTypes) if (!rows.some((r) => r.purpose === t)) rows.push({ purpose: t, outstanding: 0, loans: 0 });
  const max = Math.max(1, ...rows.map((r) => r.outstanding));
  const total = rows.reduce((t, r) => t + r.outstanding, 0);
  return (
    <section className={`g-card ${className}`} aria-label="By loan type">
      <span className="g-lbl">By loan type</span>
      <div className="g-sub">Principal owed on each kind of loan</div>
      <div role="group" aria-label="Principal owed by loan type" className={at !== undefined ? 'g-dim' : undefined} style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', gap: 18, height: 210, marginTop: 18, padding: '0 8px', borderBottom: '2px solid var(--g-line)' }} onMouseLeave={() => setAt(undefined)}>
        {rows.map((r, i) => {
          const on = at === i;
          const color = TYPE_COLOR[i % TYPE_COLOR.length]!;
          return (
            <button
              key={r.purpose}
              type="button"
              className={`g-pick${on ? ' on' : ''}`}
              aria-label={`${PURPOSE_LABEL[r.purpose]}: ${formatPaise(r.outstanding)} owed on ${plural(r.loans, 'loan')}. Show what is behind it`}
              onMouseEnter={() => setAt(i)}
              onFocus={() => setAt(i)}
              onBlur={() => setAt(undefined)}
              onClick={() => drill({ kind: 'PURPOSE', purpose: r.purpose, label: PURPOSE_LABEL[r.purpose] })}
              style={{ position: 'relative', flex: '1 1 0', maxWidth: 96, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}
            >
              <b className="num" style={{ fontSize: 16 }}>{formatPaise(r.outstanding)}</b>
              <span
                style={{
                  width: '100%',
                  height: `${Math.max(r.outstanding > 0 ? 4 : 0, (r.outstanding / max) * 150)}px`,
                  borderRadius: '10px 10px 0 0',
                  background: `linear-gradient(180deg, ${color}cc, ${color})`,
                  transform: on ? 'scaleY(1.02)' : undefined,
                  transformOrigin: 'bottom',
                }}
              />
              {on ? (
                <Tip
                  title={PURPOSE_LABEL[r.purpose]}
                  rows={[{ name: 'Owed', value: formatPaise(r.outstanding), color }]}
                  note={`${plural(r.loans, 'loan')}${total ? ` · ${percent(r.outstanding / total)} of all owed` : ''}`}
                  style={{ bottom: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)' }}
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-around', gap: 18, padding: '8px 8px 0' }}>
        {rows.map((r) => (
          <span key={r.purpose} style={{ flex: '1 1 0', maxWidth: 96, textAlign: 'center', fontSize: 15 }}>
            <b style={{ display: 'block' }}>{PURPOSE_LABEL[r.purpose].replace(/ Loan$/, '')}</b>
            <span className="g-muted">
              {plural(r.loans, 'loan')}
              {total ? ` · ${percent(r.outstanding / total)}` : ''}
            </span>
          </span>
        ))}
      </div>
    </section>
  );
}

const AGE_COLORS = ['#1f9e6a', '#f5b041', '#f08a4b', '#e0583c', '#a3243b'];
const GAUGE = Math.PI * 60;

/**
 * Overdue and at risk: the share of principal past the grace period as a
 * gauge, and every rupee owed in one bar split by days past due. The gauge,
 * each part of the bar and each line of the key open the loans behind them.
 */
export function OverdueCard({ data, className = 'g-s4' }: { data: NetworkAnalytics; className?: string }) {
  const [at, setAt] = useState<number | undefined>(undefined);
  const drill = useDrill();
  const graceDays = useAppStore((s) => s.world.policy.graceDays);
  const owed = data.headline.outstanding;
  const risk = Math.min(1, data.headline.atRisk);
  const tone = risk < 0.05 ? '#1f9e6a' : risk < 0.1 ? '#f08a4b' : '#d63851';
  const loans = data.ageing.reduce((t, b) => t + b.loans, 0);
  const share = (v: number) => (owed > 0 ? v / owed : 0);
  const open = (i: number) => {
    const b = data.ageing[i]!;
    drill({ kind: 'AGE', ...AGE_BOUNDS[i]!, label: `Loans ${b.label.toLowerCase() === 'current' ? 'that are current' : `${b.label} late`}` });
  };
  // Where each part of the bar starts, for its hover card.
  const starts = data.ageing.map((_, i) => data.ageing.slice(0, i).reduce((t, b) => t + share(b.principal), 0));
  const hovered = at !== undefined ? data.ageing[at] : undefined;
  return (
    <section className={`g-card ${className}`} aria-label="Overdue and at risk">
      <span className="g-lbl">Overdue and at risk</span>
      <div className="g-sub">Principal owed, by days past due</div>
      <div className="g-overdue">
        <DrillTarget
          className="g-gauge"
          label={`Portfolio at risk: ${percent(risk, 1)}`}
          query={{ kind: 'OWED', minDaysLate: graceDays + 1, label: 'Portfolio at risk' }}
        >
          <svg viewBox="0 0 150 92" width="100%" aria-hidden>
            <path d="M15 80 A60 60 0 0 1 135 80" fill="none" stroke="#f1eef9" strokeWidth="14" strokeLinecap="round" />
            {risk > 0 ? (
              <path d="M15 80 A60 60 0 0 1 135 80" fill="none" stroke={tone} strokeWidth="14" strokeLinecap="round" strokeDasharray={`${Math.max(2, risk * GAUGE)} ${GAUGE}`} />
            ) : null}
            <text x="75" y="70" textAnchor="middle" style={{ fontFamily: 'Nunito, sans-serif', fontSize: 24, fontWeight: 800, fill: 'var(--g-ink)' }}>{percent(risk, 1)}</text>
            <text x="75" y="88" textAnchor="middle" style={{ fontSize: 12, fill: 'var(--g-muted)' }}>portfolio at risk</text>
          </svg>
          <span className="g-gauge-note">More than {plural(graceDays, 'day')} late</span>
        </DrillTarget>
        <div>
          <div className="g-ref" style={{ marginBottom: 8 }}>
            <b className="g-strong num">{formatPaise(owed)}</b> owed on {plural(loans, 'loan')}
          </div>
          <div style={{ position: 'relative' }} onMouseLeave={() => setAt(undefined)}>
            <div className={`g-agebar${at !== undefined ? ' g-dim' : ''}`}>
              {owed > 0 ? (
                data.ageing.map((b, i) =>
                  b.principal > 0 ? (
                    <button
                      key={b.label}
                      type="button"
                      className={`g-pick${at === i ? ' on' : ''}`}
                      aria-label={`${b.label}: ${formatPaise(b.principal)} on ${plural(b.loans, 'loan')}, ${percent(share(b.principal))}. Show what is behind it`}
                      onMouseEnter={() => setAt(i)}
                      onFocus={() => setAt(i)}
                      onBlur={() => setAt(undefined)}
                      onClick={() => open(i)}
                      style={{ width: `${share(b.principal) * 100}%`, background: AGE_COLORS[i] }}
                    />
                  ) : null,
                )
              ) : (
                <button
                  type="button"
                  className={`g-pick g-agebar-empty${at === 0 ? ' on' : ''}`}
                  aria-label="Nothing is owed yet. Show what is behind it"
                  onMouseEnter={() => setAt(0)}
                  onFocus={() => setAt(0)}
                  onBlur={() => setAt(undefined)}
                  onClick={() => open(0)}
                />
              )}
            </div>
            {hovered ? (
              <Tip
                title={owed > 0 ? hovered.label : 'Nothing owed yet'}
                rows={owed > 0 ? [{ name: 'Owed', value: formatPaise(hovered.principal), color: AGE_COLORS[at!]! }] : []}
                note={owed > 0 ? `${plural(hovered.loans, 'loan')} · ${percent(share(hovered.principal))} of all owed` : 'Fills in as loans are paid out'}
                style={{ bottom: 'calc(100% + 10px)', left: `clamp(90px, ${(owed > 0 ? starts[at!]! + share(hovered.principal) / 2 : 0.5) * 100}%, calc(100% - 90px))`, transform: 'translateX(-50%)' }}
              />
            ) : null}
          </div>
          <div className="g-agekey">
            {data.ageing.map((b, i) => (
              <button
                key={b.label}
                type="button"
                className={`g-pick${at === i ? ' on' : ''}`}
                aria-label={`${b.label}: ${formatPaise(b.principal)} on ${plural(b.loans, 'loan')}. Show what is behind it`}
                onMouseEnter={() => setAt(i)}
                onMouseLeave={() => setAt(undefined)}
                onFocus={() => setAt(i)}
                onBlur={() => setAt(undefined)}
                onClick={() => open(i)}
              >
                <i style={{ background: AGE_COLORS[i] }} />
                <span>{b.label.replace(' to ', '–').replace(' days', ' d').replace('Over 90 d', '90+ d')}</span>
                <b className="num">{owed > 0 ? percent(share(b.principal)) : '–'}</b>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const AGE_BOUNDS: ReadonlyArray<{ min: number; max: number | null }> = [
  { min: 0, max: 0 },
  { min: 1, max: 30 },
  { min: 31, max: 60 },
  { min: 61, max: 90 },
  { min: 91, max: null },
];

/** How late loans are, network-wide: one bar per step, each opening its loans. */
export function AgeingCard({ data, className = 'g-s4' }: { data: NetworkAnalytics; className?: string }) {
  const [at, setAt] = useState<number | undefined>(undefined);
  const drill = useDrill();
  const owed = data.headline.outstanding;
  return (
    <section className={`g-card ${className}`} aria-label="Loan ageing">
      <span className="g-lbl">How late loans are</span>
      <div className="g-sub">Principal owed, by days past due</div>
      <div role="group" aria-label="Principal owed by days past due" className={at !== undefined ? 'g-dim' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 12 }} onMouseLeave={() => setAt(undefined)}>
        {data.ageing.map((b, i) => {
          const share = owed > 0 ? b.principal / owed : 0;
          const color = ['#15803d', '#f59a4f', '#e0580c', '#d63851', '#9f1239'][i];
          const on = at === i;
          return (
            <button
              key={b.label}
              type="button"
              className={`g-pick${on ? ' on' : ''}`}
              aria-label={`${b.label}: ${formatPaise(b.principal)} on ${plural(b.loans, 'loan')}. Show what is behind it`}
              onMouseEnter={() => setAt(i)}
              onFocus={() => setAt(i)}
              onBlur={() => setAt(undefined)}
              onClick={() => drill({ kind: 'AGE', ...AGE_BOUNDS[i]!, label: `Loans ${b.label.toLowerCase() === 'current' ? 'that are current' : `${b.label} late`}` })}
              style={{ display: 'block', width: '100%', padding: '6px 8px', margin: '0 -8px', borderRadius: 10, background: on ? 'rgba(109, 78, 224, 0.07)' : undefined, boxSizing: 'content-box' }}
            >
              <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15 }}>
                <span>{b.label}</span>
                <b className="num">{formatPaise(b.principal)} <span className="g-muted" style={{ fontWeight: 500 }}>· {plural(b.loans, 'loan')}</span></b>
              </span>
              <span className="g-bar" style={{ display: 'block', marginTop: 6, height: on ? 12 : 10, transition: 'height .15s' }}>
                <span style={{ width: `${share * 100}%`, background: color }} />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * From applying to being paid out, this year, as rings: one ring a step, its
 * arc the share of the year's applications that reached it, the share paid
 * out in the middle. Each ring and each line of the key opens the
 * applications behind it.
 */
const RINGS = [74, 60, 46, 32];
export function FunnelCard({ data, className = 'g-s5' }: { data: NetworkAnalytics; className?: string }) {
  const [at, setAt] = useState<number | undefined>(undefined);
  const drill = useDrill();
  const steps = [
    { step: 'Applied', short: 'Applied', key: 'APPLIED', n: data.funnel.applied, color: '#8b7cf0' },
    { step: 'Visited by the field officer', short: 'Visited', key: 'VISITED', n: data.funnel.visited, color: '#6d4ee0' },
    { step: 'Approved', short: 'Approved', key: 'APPROVED', n: data.funnel.approved, color: '#3b82f6' },
    { step: 'Paid out', short: 'Paid out', key: 'PAID_OUT', n: data.funnel.paidOut, color: '#1e40af' },
  ] as const;
  const applied = data.funnel.applied;
  const share = (n: number) => (applied ? n / applied : 0);
  const shown = at ?? 3;
  const open = (i: number) => drill({ kind: 'FUNNEL', step: steps[i]!.key, label: steps[i]!.step });
  const handlers = (i: number) => ({
    onMouseEnter: () => setAt(i),
    onFocus: () => setAt(i),
    onBlur: () => setAt(undefined),
    onClick: () => open(i),
  });
  return (
    <section className={`g-card ${className}`} aria-label="From application to payout">
      <span className="g-lbl">From application to payout · this year</span>
      <div className="g-rings" onMouseLeave={() => setAt(undefined)}>
        <svg viewBox="0 0 170 170" className="g-rings-svg" role="group" aria-label="Each step as a share of this year's applications">
          {steps.map((s, i) => {
            const r = RINGS[i]!;
            const c = 2 * Math.PI * r;
            const on = at === i;
            const dim = at !== undefined && !on;
            return (
              <g
                key={s.key}
                className="g-pick"
                role="button"
                tabIndex={0}
                aria-label={`${s.step}: ${plural(s.n, 'application')}, ${applied ? percent(share(s.n)) : 'none yet'}. Show what is behind it`}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ' ? (e.preventDefault(), open(i)) : undefined)}
                {...handlers(i)}
                style={{ opacity: dim ? 0.35 : 1, transition: 'opacity .15s' }}
              >
                <circle cx="85" cy="85" r={r} fill="none" stroke="#f1eef9" strokeWidth={on ? 13 : 10} />
                {s.n > 0 ? (
                  <circle
                    cx="85"
                    cy="85"
                    r={r}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={on ? 13 : 10}
                    strokeLinecap="round"
                    strokeDasharray={`${Math.max(0.001, share(s.n)) * c} ${c}`}
                    transform="rotate(-90 85 85)"
                    style={{ transition: 'stroke-width .15s' }}
                  />
                ) : null}
              </g>
            );
          })}
          <text x="85" y="84" textAnchor="middle" className="g-rings-mid">{applied ? percent(share(steps[shown]!.n)) : '–'}</text>
          <text x="85" y="100" textAnchor="middle" className="g-rings-sub">{steps[shown]!.short.toLowerCase()}</text>
        </svg>
        <ul className="g-rings-key">
          {steps.map((s, i) => (
            <li key={s.key}>
              <button type="button" className={`g-pick${at === i ? ' on' : ''}`} aria-label={`${s.step}: ${plural(s.n, 'application')}. Show what is behind it`} {...handlers(i)} onMouseLeave={() => setAt(undefined)}>
                <i style={{ background: s.color }} />
                <span>{s.short}</span>
                <b className="num">{s.n}</b>
                <em className="num">{applied ? percent(share(s.n)) : '–'}</em>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="g-foot">
        <span>{plural(data.funnel.rejected, 'application')} turned down</span>
        <span>
          Decided in <b className="g-strong">{data.funnel.daysToDecide === undefined ? '–' : plural(Math.round(data.funnel.daysToDecide), 'day')}</b> · paid out{' '}
          <b className="g-strong">{data.funnel.daysToPay === undefined ? '–' : plural(Math.round(data.funnel.daysToPay), 'day')}</b> later
        </span>
      </div>
    </section>
  );
}

const HEALTH: Record<Health, { label: string; tone: 'good' | 'warn' | 'bad' }> = {
  GOOD: { label: 'Healthy', tone: 'good' },
  WATCH: { label: 'Watch', tone: 'warn' },
  RISK: { label: 'At risk', tone: 'bad' },
};

/** Every member society side by side, each opening its own page. */
export function LeagueTable({ data }: { data: NetworkAnalytics }) {
  return (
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
                <th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>
                  <Link to={`/apex/societies/${row.society.id}`} style={{ fontWeight: 800 }}>{row.society.name}</Link>
                  <span className="g-ref" style={{ display: 'block' }}>{row.society.district}</span>
                </th>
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
  );
}
