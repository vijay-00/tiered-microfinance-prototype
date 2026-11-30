import { ChevronRight, Landmark, MapPin, Users, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { formatPaise } from '@/domain/money';
import { plural } from '@/lib/format';
import { percent } from '@/lib/labels';
import { DISTRICTS, MAP_HEIGHT, MAP_WIDTH, districtShape, type Area, type MapPin as Pin, type PlaceFigures, type RegionMap } from '@/lib/tnmap';

/**
 * Tamil Nadu, district by district, for the federation's dashboard. It opens
 * on the whole state, each district shaded by what is owed there (or how much
 * of it is at risk, or how many members live there). Touch a district and the
 * map zooms into it, its societies standing as pins, and the dashboard below
 * shows that district alone; touch a society and it shows that society alone.
 * The path above the map steps back out.
 */

type Metric = 'OWED' | 'RISK' | 'MEMBERS';
const METRICS: Record<Metric, { name: string; of: (f: PlaceFigures) => number; show: (f: PlaceFigures) => string }> = {
  OWED: { name: 'Owed', of: (f) => f.owed, show: (f) => formatPaise(f.owed) },
  RISK: { name: 'At risk', of: (f) => (f.owed > 0 ? f.atRisk / f.owed : 0), show: (f) => percent(f.owed > 0 ? f.atRisk / f.owed : 0, 1) },
  MEMBERS: { name: 'Members', of: (f) => f.members, show: (f) => String(f.members) },
};

type Box = readonly [number, number, number, number];
const WHOLE: Box = [-20, -20, MAP_WIDTH + 40, MAP_HEIGHT + 40];

/** A district's box with room around it, never so small that a city fills the map. */
function around(name: string | undefined): Box {
  const d = districtShape(name);
  if (!d) return WHOLE;
  const size = Math.max(d.box.w, d.box.h, 150);
  const pad = size * 0.28;
  const cx = d.box.x + d.box.w / 2;
  const cy = d.box.y + d.box.h / 2;
  return [cx - size / 2 - pad, cy - size / 2 - pad, size + 2 * pad, size + 2 * pad];
}

/** The viewBox, easing from where it is to where it should be. */
function useEasedBox(target: Box): Box {
  const [box, setBox] = useState<Box>(target);
  const now = useRef<Box>(target);
  useEffect(() => {
    const from = now.current;
    const still = typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still) {
      now.current = target;
      setBox(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      const e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
      const next = from.map((f, i) => f + (target[i]! - f) * e) as unknown as Box;
      now.current = next;
      setBox(next);
      if (p < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.join(',')]);
  return box;
}

/** The card's size, for placing hover cards and keeping pins the same size on screen. */
function useSize(): [React.RefObject<HTMLDivElement>, { w: number; h: number }] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 640, h: 480 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setSize({ w: e.contentRect.width || 640, h: e.contentRect.height || 480 });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

const LOW = [236, 231, 253];
const HIGH = [75, 47, 196];
function shade(t: number): string {
  const k = Math.max(0, Math.min(1, t)) ** 0.6;
  return `rgb(${LOW.map((l, i) => Math.round(l + (HIGH[i]! - l) * k)).join(',')})`;
}
const EMPTY = '#e6e2f1';
const SOCIETY = '#6d4ee0';
const DIRECT = '#f08a24';

type Hover = { kind: 'district'; name: string } | { kind: 'pin'; key: string } | undefined;

export function TamilNaduMap({ map, area, onArea }: { map: RegionMap; area: Area; onArea: (next: Area) => void }) {
  const [metric, setMetric] = useState<Metric>(map.total.owed > 0 ? 'OWED' : 'MEMBERS');
  const [hover, setHover] = useState<Hover>(undefined);
  const [ref, size] = useSize();
  const box = useEasedBox(useMemo(() => around(area.district), [area.district]));
  const m = METRICS[metric];

  // How the viewBox lands in the card ("meet"): its scale and the margins around it.
  const scale = Math.min(size.w / box[2], size.h / box[3]);
  const offX = (size.w - box[2] * scale) / 2;
  const offY = (size.h - box[3] * scale) / 2;
  const upp = 1 / scale;
  const toScreen = (x: number, y: number) => [offX + (x - box[0]) * scale, offY + (y - box[1]) * scale] as const;

  const values = DISTRICTS.map((d) => (map.districts[d.name] ? m.of(map.districts[d.name]!) : 0));
  const top = Math.max(...values, metric === 'RISK' ? 0.15 : 1);
  const zoomed = !!area.district;
  const picked = area.societyId ? map.pins.find((p) => p.societyId === area.societyId && (!area.district || p.district === area.district)) : undefined;

  // Pins sit round their district's middle, a fixed distance apart on screen.
  const pinsAt = useMemo(() => {
    const out = new Map<string, readonly [number, number]>();
    const byDistrict = new Map<string, Pin[]>();
    for (const p of map.pins) byDistrict.set(p.district, [...(byDistrict.get(p.district) ?? []), p]);
    for (const [district, pins] of byDistrict) {
      const c = districtShape(district)?.centre ?? [MAP_WIDTH / 2, MAP_HEIGHT / 2];
      pins.forEach((p, i) => {
        const angle = (i / pins.length) * Math.PI * 2 - Math.PI / 2;
        const r = pins.length === 1 ? 0 : 1;
        out.set(p.key, [c[0] + Math.cos(angle) * r, c[1] + Math.sin(angle) * r]);
      });
    }
    return out;
  }, [map.pins]);
  const spread = (zoomed ? 34 : 12) * upp;
  const pinXY = (p: Pin) => {
    const at = pinsAt.get(p.key)!;
    const c = districtShape(p.district)?.centre ?? at;
    return [c[0] + (at[0] - c[0]) * spread, c[1] + (at[1] - c[1]) * spread] as const;
  };

  const choose = (next: Area) => {
    setHover(undefined);
    onArea(next);
  };
  const keyed = (go: () => void) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  };
  const back = () => choose(area.societyId ? { district: area.district } : {});

  const hovered = hover?.kind === 'district' ? districtShape(hover.name) : undefined;
  const hoveredPin = hover?.kind === 'pin' ? map.pins.find((p) => p.key === hover.key) : undefined;
  const tipAt = hovered ? toScreen(hovered.centre[0], hovered.centre[1]) : hoveredPin ? toScreen(...pinXY(hoveredPin)) : undefined;

  const here = picked?.figures ?? (area.district ? map.districts[area.district] : map.total) ?? { members: 0, borrowers: 0, loans: 0, owed: 0, atRisk: 0 };
  const inDistrict = map.pins.filter((p) => p.district === area.district);
  const ranked = Object.entries(map.districts).sort((a, b) => m.of(b[1]) - m.of(a[1]) || a[0].localeCompare(b[0]));

  return (
    <section className="g-card g-s12 g-tnmap" aria-label="Tamil Nadu map">
      <div className="g-tnmap-bar">
        <nav aria-label="Map area" className="g-tnmap-path">
          <MapPin aria-hidden />
          <button type="button" className={!zoomed && !area.societyId ? 'on' : undefined} onClick={() => choose({})}>
            Tamil Nadu
          </button>
          {area.district ? (
            <>
              <ChevronRight aria-hidden />
              <button type="button" className={!area.societyId ? 'on' : undefined} onClick={() => choose({ district: area.district })}>
                {area.district}
              </button>
            </>
          ) : null}
          {picked ? (
            <>
              <ChevronRight aria-hidden />
              <button type="button" className="on" onClick={() => undefined} aria-current="page">
                {picked.short}
              </button>
            </>
          ) : null}
          {zoomed || area.societyId ? (
            <button type="button" className="g-tnmap-clear" onClick={() => choose({})} aria-label="Show all of Tamil Nadu">
              <X aria-hidden />
            </button>
          ) : null}
        </nav>
        <div className="g-seg" role="group" aria-label="Shade the map by">
          {(Object.keys(METRICS) as Metric[]).map((k) => (
            <button key={k} type="button" aria-pressed={k === metric} onClick={() => setMetric(k)}>
              {METRICS[k].name}
            </button>
          ))}
        </div>
      </div>

      <div className="g-tnmap-body">
        <div
          ref={ref}
          className="g-tnmap-map"
          onMouseLeave={() => setHover(undefined)}
          onKeyDown={(e) => (e.key === 'Escape' && (zoomed || area.societyId) ? back() : undefined)}
        >
          <svg
            viewBox={box.join(' ')}
            preserveAspectRatio="xMidYMid meet"
            width="100%"
            height="100%"
            role="group"
            aria-label={zoomed ? `${area.district} district, with its societies` : 'Tamil Nadu by district'}
          >
            <rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill="transparent" onClick={zoomed ? back : undefined} />
            {DISTRICTS.map((d, i) => {
              const data = map.districts[d.name];
              const on = hover?.kind === 'district' && hover.name === d.name;
              const mine = area.district === d.name;
              return (
                <path
                  key={d.name}
                  d={d.path}
                  className="g-tnmap-district"
                  fill={data && values[i]! > 0 ? shade(values[i]! / top) : data ? '#d6cdf5' : EMPTY}
                  stroke={on || mine ? '#3c2a87' : '#ffffff'}
                  strokeWidth={on || mine ? 2.4 : 1}
                  vectorEffect="non-scaling-stroke"
                  opacity={zoomed && !mine ? 0.32 : 1}
                  role="button"
                  tabIndex={0}
                  aria-label={`${d.name}: ${data ? `${plural(data.pins, 'society', 'societies')}, ${m.name.toLowerCase()} ${m.show(data)}` : 'no society yet'}. Show this district`}
                  onMouseEnter={() => setHover({ kind: 'district', name: d.name })}
                  onFocus={() => setHover({ kind: 'district', name: d.name })}
                  onBlur={() => setHover(undefined)}
                  onClick={() => choose({ district: d.name })}
                  onKeyDown={keyed(() => choose({ district: d.name }))}
                />
              );
            })}
            {zoomed ? (
              <text
                x={districtShape(area.district)!.box.x + districtShape(area.district)!.box.w / 2}
                y={districtShape(area.district)!.box.y - 10 * upp}
                textAnchor="middle"
                className="g-tnmap-title"
                style={{ fontSize: 15 * upp }}
              >
                {area.district}
              </text>
            ) : null}
            {map.pins
              .filter((p) => !zoomed || p.district === area.district)
              .map((p) => {
                const [x, y] = pinXY(p);
                const chosen = picked?.key === p.key;
                const on = hover?.kind === 'pin' && hover.key === p.key;
                const r = (zoomed ? 11 : 6) * upp * (chosen || on ? 1.25 : 1);
                return (
                  <g
                    key={p.key}
                    className="g-tnmap-pin"
                    role="button"
                    tabIndex={0}
                    aria-label={`${p.short}, ${p.district}: ${plural(p.figures.members, 'member')}, ${formatPaise(p.figures.owed)} owed. Show this ${p.direct ? 'group' : 'society'}`}
                    onMouseEnter={() => setHover({ kind: 'pin', key: p.key })}
                    onFocus={() => setHover({ kind: 'pin', key: p.key })}
                    onBlur={() => setHover(undefined)}
                    onClick={(e) => {
                      e.stopPropagation();
                      choose({ district: p.district, societyId: p.societyId });
                    }}
                    onKeyDown={keyed(() => choose({ district: p.district, societyId: p.societyId }))}
                  >
                    {chosen ? <circle cx={x} cy={y} r={r * 2} fill={p.direct ? DIRECT : SOCIETY} opacity={0.18} /> : null}
                    <circle cx={x} cy={y} r={r} fill={p.direct ? DIRECT : SOCIETY} stroke="#ffffff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                    {zoomed ? (
                      <text x={x + r + 6 * upp} y={y + 5 * upp} className="g-tnmap-label" style={{ fontSize: 14 * upp }}>
                        {p.short}
                      </text>
                    ) : null}
                  </g>
                );
              })}
          </svg>

          {tipAt && (hovered || hoveredPin) ? (
            <div className="g-tip g-tnmap-tip" style={{ left: Math.min(Math.max(tipAt[0], 110), size.w - 110), top: Math.max(tipAt[1] - 14, 10) }}>
              {hovered ? (
                <>
                  <b className="t">{hovered.name}</b>
                  {map.districts[hovered.name] ? (
                    <Figures f={map.districts[hovered.name]!} pins={map.districts[hovered.name]!.pins} />
                  ) : (
                    <span className="g-muted" style={{ display: 'block' }}>No society here yet</span>
                  )}
                  <span className="hint">{area.district === hovered.name ? 'Showing this district' : 'Click to zoom in'}</span>
                </>
              ) : hoveredPin ? (
                <>
                  <b className="t">{hoveredPin.short}</b>
                  <span className="g-muted" style={{ display: 'block', marginBottom: 4 }}>{hoveredPin.direct ? 'The federation’s own members' : hoveredPin.district}</span>
                  <Figures f={hoveredPin.figures} />
                  <span className="hint">{picked?.key === hoveredPin.key ? 'Showing this one' : 'Click to show only this'}</span>
                </>
              ) : null}
            </div>
          ) : null}

          <div className="g-tnmap-legend" aria-hidden>
            <span>{metric === 'MEMBERS' ? 'Fewer' : 'Less'}</span>
            <i style={{ background: `linear-gradient(90deg, ${shade(0)}, ${shade(1)})` }} />
            <span>More</span>
            <span className="g-tnmap-key"><b style={{ background: SOCIETY }} />Society</span>
            <span className="g-tnmap-key"><b style={{ background: DIRECT }} />Federation members</span>
          </div>
        </div>

        <aside className="g-tnmap-side" aria-label="Picked on the map">
          <span className="g-lbl">{picked ? (picked.direct ? 'Federation members' : 'Society') : area.district ? 'District' : 'State'}</span>
          <h3 className="g-tnmap-name">{picked ? picked.name : area.district ?? 'Tamil Nadu'}</h3>
          <div className="g-tnmap-figs">
            <Fig label="Members" value={String(here.members)} />
            <Fig label="Borrowing" value={String(here.borrowers)} />
            <Fig label="Owed" value={formatPaise(here.owed)} />
            <Fig label="At risk" value={percent(here.owed > 0 ? here.atRisk / here.owed : 0, 1)} bad={here.atRisk > 0} />
          </div>

          {picked ? (
            <dl className="g-tnmap-facts">
              <div><dt>District</dt><dd>{picked.district}</dd></div>
              {picked.direct ? (
                <div><dt>Lends</dt><dd>From the federation’s own funds</dd></div>
              ) : (
                <>
                  <div><dt>Code</dt><dd>{picked.code}</dd></div>
                  <div><dt>Registration</dt><dd>{picked.registrationNo}</dd></div>
                  <div><dt>Credit limit</dt><dd className="num">{formatPaise(picked.creditLimit)}</dd></div>
                </>
              )}
            </dl>
          ) : (
            <>
              <span className="g-lbl" style={{ marginTop: 14 }}>{area.district ? `In ${area.district}` : `Districts, by ${m.name.toLowerCase()}`}</span>
              <ul className="g-tnmap-list">
                {area.district
                  ? inDistrict.map((p) => (
                      <li key={p.key}>
                        <button type="button" onClick={() => choose({ district: p.district, societyId: p.societyId })} onMouseEnter={() => setHover({ kind: 'pin', key: p.key })} onMouseLeave={() => setHover(undefined)}>
                          {p.direct ? <Landmark aria-hidden style={{ color: DIRECT }} /> : <Users aria-hidden style={{ color: SOCIETY }} />}
                          <span>{p.short}</span>
                          <b className="num">{m.show(p.figures)}</b>
                        </button>
                      </li>
                    ))
                  : ranked.map(([name, f]) => (
                      <li key={name}>
                        <button type="button" onClick={() => choose({ district: name })} onMouseEnter={() => setHover({ kind: 'district', name })} onMouseLeave={() => setHover(undefined)}>
                          <MapPin aria-hidden />
                          <span>{name} <small>· {plural(f.pins, 'society', 'societies').replace(/^1 society$/, '1 society')}</small></span>
                          <b className="num">{m.show(f)}</b>
                        </button>
                      </li>
                    ))}
                {area.district && inDistrict.length === 0 ? <li className="g-sub">No society in {area.district} yet.</li> : null}
              </ul>
            </>
          )}
          {zoomed || area.societyId ? (
            <button type="button" className="g-btn sm g-tnmap-back" onClick={back}>
              {area.societyId ? `Back to ${area.district ?? 'Tamil Nadu'}` : 'Back to Tamil Nadu'}
            </button>
          ) : (
            <p className="g-sub g-tnmap-hint">Touch a district to zoom in. The whole dashboard follows the map.</p>
          )}
        </aside>
      </div>
      <p className="g-tnmap-credit">District borders: Guneet Narula, indian-district-boundaries (MIT), as recognised in 2019.</p>
    </section>
  );
}

function Figures({ f, pins }: { f: PlaceFigures; pins?: number }) {
  return (
    <>
      {pins !== undefined ? (
        <span className="row"><span>Societies</span><b className="num">{pins}</b></span>
      ) : null}
      <span className="row"><span>Members</span><b className="num">{f.members}</b></span>
      <span className="row"><span>Owed</span><b className="num">{formatPaise(f.owed)}</b></span>
      <span className="row"><span>At risk</span><b className="num">{percent(f.owed > 0 ? f.atRisk / f.owed : 0, 1)}</b></span>
    </>
  );
}

function Fig({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="g-tnmap-fig">
      <span>{label}</span>
      <b className={`num${bad ? ' g-neg' : ''}`}>{value}</b>
    </div>
  );
}
