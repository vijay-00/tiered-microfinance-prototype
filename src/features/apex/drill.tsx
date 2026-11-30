import * as Primitive from '@radix-ui/react-dialog';
import { Building2, CalendarClock, ChevronRight, FileText, HandCoins, Landmark, Layers, Percent, Sigma, Wallet, X, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Drill, DrillQuery } from '@/domain/drilldown';
import { formatDate } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { areaKey, useArea } from './area';

/**
 * Click any chart to see what lies behind it. One window for every chart:
 * the bar, slice or point picked, its headline figures, and the loans,
 * payments or applications that make it up, each opening its own page.
 */

const DrillContext = createContext<(query: DrillQuery) => void>(() => {});

/**
 * Any figure on a dashboard that opens what lies behind it: a tile, a
 * headline amount, a figure in a strip. The label says what it is and what
 * a click does.
 */
export function DrillTarget({
  query,
  label,
  className,
  style,
  children,
}: {
  query: DrillQuery;
  label: string;
  className?: string;
  style?: React.CSSProperties;
  children: ReactNode;
}) {
  const drill = useDrill();
  return (
    <button type="button" className={`g-drillable ${className ?? 'plain'}`} style={style} aria-label={`${label}. Show what is behind it`} title="Click for details" onClick={() => drill(query)}>
      {children}
    </button>
  );
}

/** Opens the drill-down window for a chart's bar, slice or point. */
export function useDrill(): (query: DrillQuery) => void {
  return useContext(DrillContext);
}

export function DrillProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState<DrillQuery>();
  const open = useCallback((q: DrillQuery) => setQuery(q), []);
  return (
    <DrillContext.Provider value={open}>
      {children}
      <Primitive.Root open={!!query} onOpenChange={(o) => (o ? null : setQuery(undefined))}>
        {query ? <DrillWindow query={query} onClose={() => setQuery(undefined)} /> : null}
      </Primitive.Root>
    </DrillContext.Provider>
  );
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Soft tint, solid icon, mid label, deep figure: one set per card, in order. */
const FIGURE_TONE = [
  { tone: '#7c3aed', tint: '#f1ecff', mid: '#5b3fb8', deep: '#3c2a87' },
  { tone: '#e0580c', tint: '#fff1e6', mid: '#a3470f', deep: '#712b13' },
  { tone: '#2f4fd0', tint: '#e9f0ff', mid: '#2a46b8', deep: '#0c2c7c' },
  { tone: '#15803d', tint: '#e8f6ee', mid: '#1c6b3b', deep: '#0f4527' },
];

/** An icon that says what the figure is. */
function iconFor(label: string): LucideIcon {
  const l = label.toLowerCase();
  if (l.includes('federation')) return Landmark;
  if (l.includes('societ')) return Building2;
  if (l.includes('in all') || l.includes('kept')) return Sigma;
  if (l.includes('due')) return CalendarClock;
  if (l.includes('collected') || l.includes('paid') || l.includes('from members') || l.includes('received')) return HandCoins;
  if (l.includes('owed') || l.includes('lent') || l.includes('drawn') || l.includes('asked')) return Wallet;
  return FileText;
}

function DrillWindow({ query, onClose }: { query: DrillQuery; onClose: () => void }) {
  const repositories = useRepositories();
  const version = useAppStore((s) => s.world.eventCount);
  const navigate = useNavigate();
  // Within the area picked on the federation's map, when one is.
  const [area] = useArea();
  const { data, error } = useQuery(`drill:${JSON.stringify(query)}:${version}:${areaKey(area)}`, () => repositories.reports.getDrill(query, area));
  const go = (href: string) => {
    onClose();
    navigate(href);
  };
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="g-drill-overlay fixed inset-0 z-40" />
      <Primitive.Content className="g-drill fixed top-1/2 left-1/2 z-50 flex max-h-[86vh] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[24px] bg-white outline-none">
        <header className="g-drill-head">
          <span className="g-drill-icon">
            <Layers aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="g-drill-kicker">Drill down</p>
            <Primitive.Title className="g-drill-title">{data?.title ?? 'Loading…'}</Primitive.Title>
            <Primitive.Description className="g-drill-sub">{data?.sub ?? 'What lies behind this figure'}</Primitive.Description>
          </div>
          <Primitive.Close className="g-drill-close" aria-label="Close">
            <X aria-hidden />
          </Primitive.Close>
        </header>
        <div className="flex-1 overflow-y-auto px-7 pt-5 pb-7">
          {error ? <p className="text-[var(--g-bad,#d63851)]">The details could not be loaded: {error}</p> : null}
          {data ? <DrillBody data={data} go={go} /> : <p className="py-10 text-center text-[#5d5a70]">Loading the details…</p>}
        </div>
      </Primitive.Content>
    </Primitive.Portal>
  );
}

function DrillBody({ data, go }: { data: Drill; go: (href: string) => void }) {
  return (
    <>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(4, data.figures.length)}, minmax(0, 1fr))` }}>
        {data.figures.map((f, i) => (
          <FigureCard key={f.label} label={f.label} value={f.value} at={i} />
        ))}
      </div>
      {data.sections.map((s) => (
        <section key={s.title} className="mt-6" aria-label={s.title}>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h3 className="text-[17px] font-extrabold text-[#1f1b33]">{s.title}</h3>
            {s.total ? <span className="text-[15px] text-[#5d5a70]">{s.total}</span> : <span className="text-[15px] text-[#5d5a70]">{s.rows.length === 1 ? '1 row' : `${s.rows.length} rows`}</span>}
          </div>
          {s.rows.length === 0 ? (
            <p className="rounded-2xl bg-[#f4f2fa] px-4 py-5 text-center text-[15px] text-[#5d5a70]">{s.empty}</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#eceaf3]">
              <table className="g-drill-table">
                <thead>
                  <tr>
                    {s.columns.map((c) => (
                      <th key={c.label} scope="col" className={c.right ? 'r' : undefined}>
                        {c.label}
                      </th>
                    ))}
                    <th aria-hidden className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {s.rows.map((r, i) => (
                    <tr
                      key={i}
                      className={r.href ? 'go' : undefined}
                      onClick={r.href ? () => go(r.href!) : undefined}
                      onKeyDown={r.href ? (e) => (e.key === 'Enter' || e.key === ' ' ? (e.preventDefault(), go(r.href!)) : null) : undefined}
                      tabIndex={r.href ? 0 : undefined}
                      aria-label={r.href ? `${r.cells.join(', ')}. Open` : undefined}
                    >
                      {r.cells.map((cell, k) => (
                        <td key={k} className={s.columns[k]?.right ? 'r num' : k === (ISO.test(r.cells[0] ?? '') ? 1 : 0) ? 'strong' : undefined}>
                          {ISO.test(cell) ? formatDate(cell) : cell}
                        </td>
                      ))}
                      <td aria-hidden className="w-8 text-[#a09cb5]">{r.href ? <ChevronRight className="size-4" /> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </>
  );
}

function FigureCard({ label, value, at }: { label: string; value: string; at: number }) {
  const t = FIGURE_TONE[at % FIGURE_TONE.length]!;
  const Icon = /%$/.test(value) ? Percent : iconFor(label);
  return (
    <div className="g-drill-fig" style={{ ['--tone' as string]: t.tone, ['--tint' as string]: t.tint, ['--mid' as string]: t.mid, ['--deep' as string]: t.deep }}>
      <span className="ic" aria-hidden>
        <Icon />
      </span>
      <span className="l">{label}</span>
      <b className="num">{value}</b>
    </div>
  );
}
