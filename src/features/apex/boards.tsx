import { useState, type ReactNode } from 'react';
import { PERIODS, type ByPeriod, type Period, type Span } from '@/domain/periods';
import type { Activity } from '@/domain/activity';
import { daysBetween } from '@/domain/dates';
import type { ISODate } from '@/domain/types';
import { formatDate } from '@/lib/format';
import { percent } from '@/lib/labels';

/**
 * The parts of the reference dashboard: a smooth two-series area chart, a
 * ring donut, the strip of round-icon figures, and the activity list. One
 * colour per meaning, set by the caller: purple for the societies' side,
 * orange for the federation's own, blue for cash, coral for late.
 */

export interface Series {
  readonly name: string;
  readonly color: string;
  readonly values: readonly number[];
}

/** A smooth line through the points, as SVG path commands after the first point. */
function smooth(points: ReadonlyArray<[number, number]>): string {
  if (points.length < 2) return '';
  let d = '';
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    // Control points stay between the two points they join, so the curve never
    // overshoots: no dip below zero after a flat stretch, no bump above a peak.
    const lo = Math.min(p1[1], p2[1]);
    const hi = Math.max(p1[1], p2[1]);
    const clamp = (v: number) => Math.min(hi, Math.max(lo, v));
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, clamp(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, clamp(p2[1] - (p3[1] - p1[1]) / 6)];
    d += ` C ${c1[0].toFixed(1)} ${c1[1].toFixed(1)}, ${c2[0].toFixed(1)} ${c2[1].toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

export function AreaTrend({
  labels,
  series,
  label,
  height = 230,
  format = (v: number) => String(v),
  empty = 'Nothing has come in yet. The lines fill in as payments arrive.',
  onPick,
}: {
  labels: readonly string[];
  series: readonly Series[];
  label: string;
  height?: number;
  format?: (v: number) => string;
  empty?: string;
  /** Called with the point clicked, to open what lies behind it. */
  onPick?: (index: number) => void;
}) {
  const W = 640;
  const H = 210;
  const top = 16;
  const base = H - 6;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const n = Math.max(1, labels.length - 1);
  const x = (i: number) => (labels.length === 1 ? W / 2 : (i / n) * W);
  const y = (v: number) => base - (v / max) * (base - top);
  const nothing = series.every((s) => s.values.every((v) => v === 0));
  // The point the reader is looking at: where the pointer is, or the latest.
  const [hover, setHover] = useState<number | undefined>(undefined);
  const at = hover ?? labels.length - 1;
  const left = (i: number) => `${(x(i) / W) * 100}%`;
  const topOf = (v: number) => (y(v) / H) * height;
  const pick = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const f = (e.clientX - box.left) / Math.max(1, box.width);
    setHover(Math.max(0, Math.min(labels.length - 1, Math.round(f * n))));
  };
  return (
    <div>
      <div
        style={{ position: 'relative', cursor: onPick ? 'pointer' : undefined }}
        onMouseMove={pick}
        onMouseLeave={() => setHover(undefined)}
        onClick={onPick ? () => onPick(at) : undefined}
      >
        <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} width="100%" height={height} preserveAspectRatio="none" style={{ display: 'block' }}>
          <defs>
            {series.map((s, k) => (
              <linearGradient key={s.name} id={`area-${k}-${s.color.slice(1)}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={s.color} stopOpacity="0.45" />
                <stop offset="1" stopColor={s.color} stopOpacity="0.03" />
              </linearGradient>
            ))}
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1="0" x2={W} y1={top + (base - top) * f} y2={top + (base - top) * f} stroke="#eceaf3" strokeDasharray="4 4" />
          ))}
          <line x1="0" x2={W} y1={base} y2={base} stroke="#eceaf3" />
          {hover !== undefined ? <line x1={x(at)} x2={x(at)} y1={top - 8} y2={base} stroke="#6d4ee0" strokeOpacity="0.35" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" /> : null}
          {series.map((s, k) => {
            const pts = s.values.map((v, i) => [x(i), y(v)] as [number, number]);
            if (pts.length === 0) return null;
            const line = `M ${pts[0]![0]} ${pts[0]![1]}${smooth(pts)}`;
            const last = pts[pts.length - 1]!;
            return (
              <g key={s.name}>
                <path d={`${line} L ${last[0]} ${base} L ${pts[0]![0]} ${base} Z`} fill={`url(#area-${k}-${s.color.slice(1)})`} />
                <path d={line} fill="none" stroke={s.color} strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            );
          })}
        </svg>
        {labels.length > 0 && (!nothing || hover !== undefined) ? (
          <>
            {series.map((s) => (
              <span
                key={s.name}
                aria-hidden
                style={{
                  position: 'absolute',
                  left: left(at),
                  top: topOf(s.values[at] ?? 0),
                  width: hover !== undefined ? 16 : 14,
                  height: hover !== undefined ? 16 : 14,
                  marginLeft: hover !== undefined ? -8 : -7,
                  marginTop: hover !== undefined ? -8 : -7,
                  borderRadius: '50%',
                  background: '#ffffff',
                  border: `3px solid ${s.color}`,
                  boxShadow: hover !== undefined ? `0 0 0 6px ${s.color}33` : undefined,
                  pointerEvents: 'none',
                  transition: 'box-shadow .15s',
                }}
              />
            ))}
            {hover !== undefined ? (
              <span aria-hidden className="g-tip" style={{ left: `clamp(100px, ${left(at)}, calc(100% - 100px))`, top: 2, transform: 'translate(-50%, 0)' }}>
                <b className="t">{labels[at]}</b>
                {series.map((s) => (
                  <span key={s.name} className="row">
                    <i style={{ background: s.color }} />
                    <span>{s.name}</span>
                    <b className="num">{format(s.values[at] ?? 0)}</b>
                  </span>
                ))}
                {onPick ? <span className="hint">Click for details</span> : null}
              </span>
            ) : null}
          </>
        ) : null}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: 'var(--g-muted)', marginTop: 6 }}>
        {labels.map((l, i) =>
          onPick ? (
            <button
              key={`${l}-${i}`}
              type="button"
              className="g-pick"
              aria-label={`${l}: show what is behind it`}
              onClick={() => onPick(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(undefined)}
              style={{ fontWeight: i === at ? 800 : 500, color: i === at ? 'var(--g-ink)' : undefined }}
            >
              {l}
            </button>
          ) : (
            <span key={`${l}-${i}`} style={{ fontWeight: i === at ? 800 : 500, color: i === at ? 'var(--g-ink)' : undefined }}>
              {l}
            </span>
          ),
        )}
      </div>
      {nothing ? <p className="g-sub" style={{ textAlign: 'center', marginTop: 8 }}>{empty}</p> : null}
    </div>
  );
}

export function Legend({ items }: { items: ReadonlyArray<{ name: string; color: string }> }) {
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 15, fontWeight: 600, color: 'var(--g-muted)' }}>
      {items.map((i) => (
        <span key={i.name} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: i.color }} />
          {i.name}
        </span>
      ))}
    </span>
  );
}

/** A font size that keeps a figure inside the donut's hole, which is about 130px wide. */
function fitInRing(text: ReactNode, largest: number): number {
  const n = typeof text === 'string' ? text.length : 6;
  return Math.max(15, Math.min(largest, Math.floor(210 / Math.max(1, n))));
}

export function RingDonut({
  parts,
  center,
  sub,
  label,
  onPick,
  format = (v: number) => String(v),
}: {
  parts: ReadonlyArray<{ name: string; value: number; color: string }>;
  center: ReactNode;
  sub: string;
  label: string;
  /** Called with the slice clicked, to open what lies behind it. */
  onPick?: (index: number) => void;
  format?: (v: number) => string;
}) {
  const total = parts.reduce((t, p) => t + p.value, 0);
  const [hover, setHover] = useState<number | undefined>(undefined);
  const r = 80;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const shown = hover !== undefined && hover >= 0 ? parts[hover] : undefined;
  // With nothing to show, the empty ring still answers a hover.
  const emptyOn = total === 0 && hover === -1;
  return (
    <div style={{ position: 'relative', width: 220, height: 220, margin: '14px auto 0' }}>
      <svg role={onPick ? 'group' : 'img'} aria-label={label} viewBox="0 0 220 220" width="220" height="220" style={{ overflow: 'visible' }}>
        <circle
          cx="110"
          cy="110"
          r={r}
          fill="none"
          stroke={emptyOn ? '#e4defa' : '#f1eef9'}
          strokeWidth={emptyOn ? 34 : 26}
          style={{ transition: 'stroke-width .15s, stroke .15s' }}
          onMouseEnter={total === 0 ? () => setHover(-1) : undefined}
          onMouseLeave={total === 0 ? () => setHover(undefined) : undefined}
        />
        {total > 0
          ? parts.map((p, i) => {
              const len = (p.value / total) * c;
              const on = hover === i;
              const el = (
                <circle
                  key={p.name}
                  cx="110"
                  cy="110"
                  r={r}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={on ? 34 : 26}
                  strokeDasharray={`${Math.max(0, len - (parts.length > 1 ? 3 : 0))} ${c}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 110 110)"
                  strokeLinecap="butt"
                  className={onPick ? 'g-pick' : undefined}
                  style={{ opacity: hover === undefined || on ? 1 : 0.35, transition: 'opacity .15s, stroke-width .15s', filter: on ? `drop-shadow(0 6px 12px ${p.color}66)` : undefined }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(undefined)}
                  {...(onPick
                    ? {
                        role: 'button',
                        tabIndex: 0,
                        'aria-label': `${p.name}: ${format(p.value)}, ${percent(p.value / total)}. Show what is behind it`,
                        onClick: () => onPick(i),
                        onFocus: () => setHover(i),
                        onBlur: () => setHover(undefined),
                        onKeyDown: (e: React.KeyboardEvent) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onPick(i);
                          }
                        },
                      }
                    : {})}
                />
              );
              offset += len;
              return el;
            })
          : null}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', pointerEvents: 'none', padding: '0 44px', lineHeight: 1.25 }}>
        {emptyOn ? (
          <>
            <b style={{ fontFamily: 'Nunito, sans-serif', fontSize: 20, fontWeight: 800 }}>Nothing yet</b>
            <span style={{ fontSize: 14, color: 'var(--g-muted)' }}>Fills in as money moves</span>
          </>
        ) : shown ? (
          <>
            <span style={{ fontSize: 14, fontWeight: 700, color: shown.color, lineHeight: 1.2 }}>{shown.name}</span>
            <b style={{ fontFamily: 'Nunito, sans-serif', fontSize: fitInRing(format(shown.value), 22), fontWeight: 800, whiteSpace: 'nowrap' }} className="num">{format(shown.value)}</b>
            <span style={{ fontSize: 14, color: 'var(--g-muted)' }}>{percent(shown.value / total)}{onPick ? ' · click for details' : ''}</span>
          </>
        ) : (
          <>
            <b style={{ fontFamily: 'Nunito, sans-serif', fontSize: fitInRing(center, 26), fontWeight: 800, whiteSpace: 'nowrap' }} className="num">{center}</b>
            <span style={{ fontSize: 15, color: 'var(--g-muted)' }}>{sub}</span>
          </>
        )}
      </div>
    </div>
  );
}

/** One round-icon figure in the strip under a chart: the label, then the value. */
export function MiniStat({ mark, color, label, value }: { mark: ReactNode; color: string; label: string; value: ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
      <span aria-hidden style={{ flexShrink: 0, width: 38, height: 38, borderRadius: '50%', background: color, color: '#ffffff', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 16 }}>{mark}</span>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.3, color: 'var(--g-muted)' }}>{label}</p>
        <p className="num" style={{ margin: '2px 0 0', fontSize: 17, fontWeight: 800, color: 'var(--g-ink)', whiteSpace: 'nowrap' }}>{value}</p>
      </div>
    </div>
  );
}

const PERIOD_NAME: Record<Period, string> = { WEEKLY: 'Weekly', MONTHLY: 'Monthly', YEARLY: 'Yearly' };
const PERIOD_EMPTY: Record<Period, string> = {
  WEEKLY: 'Nothing in the last eight weeks. The lines fill in as money moves.',
  MONTHLY: 'Nothing yet this year. The lines fill in as money moves.',
  YEARLY: 'Nothing in the last three years. The lines fill in as money moves.',
};

/**
 * The reference's chart card. On the left, the title, the headline figures
 * and the one action; above the chart, Weekly, Monthly or Yearly; along the
 * bottom, four figures that appear nowhere else on the page.
 */
export function TrendCard<K extends string>({
  title,
  sub,
  label,
  figures,
  action,
  series,
  data,
  chartLabel,
  format,
  stats,
  className = 'g-s8',
  onDrill,
  control,
}: {
  title: string;
  sub: string;
  /** A small choice right beside the title, such as what part of the money to show. */
  control?: ReactNode;
  /** The card's region name. */
  label: string;
  figures: ReactNode;
  action?: ReactNode;
  /** Which measure each line draws, and its colour. */
  series: ReadonlyArray<{ key: K; name: string; color: string }>;
  data: ByPeriod<K>;
  chartLabel: (period: string) => string;
  format: (v: number) => string;
  stats: ReactNode;
  className?: string;
  /** Called with the span clicked, to open what lies behind it. */
  onDrill?: (span: Span) => void;
}) {
  const [period, setPeriod] = useState<Period>('MONTHLY');
  const rows = data[period];
  return (
    <section className={`g-card flush ${className}`} aria-label={label}>
      <div className="g-board">
        <div className="g-board-side">
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{title}</h2>
            {control}
          </div>
          <span className="g-sub" style={{ marginTop: 0 }}>{sub}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 16 }}>{figures}</div>
          {action ? <div style={{ marginTop: 20 }}>{action}</div> : null}
        </div>
        <div className="g-board-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <div role="group" aria-label="Show by" className="g-period">
              {PERIODS.map((p) => (
                <button key={p} type="button" aria-pressed={p === period} onClick={() => setPeriod(p)}>
                  {PERIOD_NAME[p]}
                </button>
              ))}
            </div>
            <Legend items={series} />
          </div>
          <AreaTrend
            key={period}
            label={chartLabel(PERIOD_NAME[period].toLowerCase())}
            labels={rows.map((r) => r.label)}
            series={series.map((s) => ({ name: s.name, color: s.color, values: rows.map((r) => r[s.key]) }))}
            format={format}
            empty={PERIOD_EMPTY[period]}
            onPick={onDrill ? (i) => onDrill(rows[i]!) : undefined}
          />
        </div>
      </div>
      <div className="g-board-strip">{stats}</div>
    </section>
  );
}

/** A headline figure on the left of a chart card: the value large, its meaning under it. */
export function Headline({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column-reverse' }}>
      <p className="g-sub" style={{ margin: 0 }}>{label}</p>
      <p className="g-fig num" style={{ margin: 0, fontSize: 32, lineHeight: 1.15 }}>{value}</p>
    </div>
  );
}

const BADGE: Record<string, string> = { FO: '#e84393', SS: '#7c3aed', AO: '#2f4fd0', SM: '#8b5cf6', FM: '#3b82f6' };

function when(on: ISODate, today: ISODate): string {
  const days = daysBetween(on, today);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return formatDate(on);
}

export function ActivityList({ items, today, compact = false }: { items: readonly Activity[]; today: ISODate; compact?: boolean }) {
  if (items.length === 0) return <p className="g-sub">Nothing has happened yet. Applications, visits and payments appear here as they happen.</p>;
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
      {items.map((a, i) => (
        <li key={`${a.on}-${a.kind}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 0', borderTop: i ? '1px solid var(--g-line)' : 0 }}>
          {compact ? null : <span style={{ width: 86, flexShrink: 0, fontSize: 14, color: 'var(--g-muted)' }}>{when(a.on, today)}</span>}
          <span style={{ flexShrink: 0, width: 40, height: 40, borderRadius: '50%', background: BADGE[a.badge] ?? '#6d4ee0', color: '#ffffff', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 14 }}>{a.badge}</span>
          <span style={{ minWidth: 0 }}>
            <b style={{ display: 'block', fontSize: 17 }}>{a.title}</b>
            <span style={{ fontSize: 15, color: 'var(--g-muted)' }}>{a.text}</span>
            {compact ? <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#6d4ee0', marginTop: 2 }}>{when(a.on, today)}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}
