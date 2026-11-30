import { ChevronRight, Landmark, MapPin, Users, X } from 'lucide-react';
import type { DrillQuery } from '@/domain/drilldown';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { formatPaise } from '@/domain/money';
import { plural } from '@/lib/format';
import { percent } from '@/lib/labels';
import { useAppStore } from '@/store/context';
import { DrillTarget } from './drill';
import {
  DISTRICTS,
  MAP_HEIGHT,
  MAP_WIDTH,
  REGION_SHAPES,
  districtShape,
  regionOf,
  regionShape,
  type Area,
  type MapPin as Pin,
  type PlaceFigures,
  type RegionMap,
} from '@/lib/tnmap';

/**
 * Tamil Nadu for the federation's dashboard, from the whole state down to one
 * society. It opens on the state's eleven regions, each in its own colour.
 * Touch a region and the map zooms into it, its districts shaded by what is
 * owed there (or how much of it is at risk, or how many members live there);
 * touch a district and it zooms again, its societies standing as pins; touch
 * a society and the dashboard shows that society alone. At every step the
 * dashboard below shows only what is picked, and the path above steps back.
 */

type Metric = 'OWED' | 'RISK' | 'MEMBERS';
const METRICS: Record<Metric, { name: string; of: (f: PlaceFigures) => number; show: (f: PlaceFigures) => string }> = {
  OWED: { name: 'Owed', of: (f) => f.owed, show: (f) => formatPaise(f.owed) },
  RISK: { name: 'At risk', of: (f) => (f.owed > 0 ? f.atRisk / f.owed : 0), show: (f) => percent(f.owed > 0 ? f.atRisk / f.owed : 0, 1) },
  MEMBERS: { name: 'Members', of: (f) => f.members, show: (f) => String(f.members) },
};
const NOTHING: PlaceFigures = { members: 0, borrowers: 0, loans: 0, owed: 0, atRisk: 0 };

type Box = readonly [number, number, number, number];
const WHOLE: Box = [-20, -20, MAP_WIDTH + 40, MAP_HEIGHT + 40];

/** A region's or district's box with room around it, never so small that a city fills the map. */
function around(box: { x: number; y: number; w: number; h: number } | undefined, least: number): Box {
  if (!box) return WHOLE;
  const size = Math.max(box.w, box.h, least);
  const pad = size * 0.2;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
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

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** A region's colour, from a faint tint (little) to the colour itself (most). */
function tint(color: string, t: number): string {
  const k = 0.14 + 0.86 * Math.max(0, Math.min(1, t)) ** 0.6;
  return `rgb(${hex(color).map((c) => Math.round(255 + (c - 255) * k)).join(',')})`;
}
/** Where a region name moves on the whole-state map, in pixels, so small neighbours do not overlap. */
const NUDGE: Record<string, readonly [number, number]> = { Chennai: [34, -26], Chengalpattu: [74, 12] };
const FADED = '#e6e2f1';
const SOCIETY = '#3c2a87';
const DIRECT = '#f08a24';

type Level = 'STATE' | 'REGION' | 'DISTRICT' | 'SOCIETY';
type Hover = { kind: 'region'; name: string } | { kind: 'district'; name: string } | { kind: 'pin'; key: string } | undefined;

export function TamilNaduMap({ map, area, onArea }: { map: RegionMap; area: Area; onArea: (next: Area) => void }) {
  const [metric, setMetric] = useState<Metric>(map.total.owed > 0 ? 'OWED' : 'MEMBERS');
  const [hover, setHover] = useState<Hover>(undefined);
  const [ref, size] = useSize();
  const m = METRICS[metric];

  const region = regionShape(area.region ?? regionOf(area.district));
  const picked = area.societyId ? map.pins.find((p) => p.societyId === area.societyId && (!area.district || p.district === area.district)) : undefined;
  const level: Level = picked ? 'SOCIETY' : area.district ? 'DISTRICT' : region ? 'REGION' : 'STATE';
  const target = useMemo(
    () => (area.district ? around(districtShape(area.district)?.box, 150) : region ? around(region.box, 260) : WHOLE),
    [area.district, region],
  );
  const box = useEasedBox(target);

  // How the viewBox lands in the card ("meet"): its scale and the margins around it.
  const scale = Math.min(size.w / box[2], size.h / box[3]);
  const offX = (size.w - box[2] * scale) / 2;
  const offY = (size.h - box[3] * scale) / 2;
  const upp = 1 / scale;
  const toScreen = (x: number, y: number) => [offX + (x - box[0]) * scale, offY + (y - box[1]) * scale] as const;

  // Shading within a region: each district against the busiest in that region.
  const top = (names: readonly string[]) => Math.max(...names.map((n) => (map.districts[n] ? m.of(map.districts[n]!) : 0)), metric === 'RISK' ? 0.15 : 1);
  const regionTop = region ? top(region.districts.map((d) => d.name)) : 1;

  // Pins sit round their district's middle, a fixed distance apart on screen.
  const pinsAt = useMemo(() => {
    const out = new Map<string, readonly [number, number]>();
    const byDistrict = new Map<string, Pin[]>();
    for (const p of map.pins) byDistrict.set(p.district, [...(byDistrict.get(p.district) ?? []), p]);
    for (const pins of byDistrict.values()) {
      pins.forEach((p, i) => {
        const angle = (i / pins.length) * Math.PI * 2 - Math.PI / 2;
        const r = pins.length === 1 ? 0 : 1;
        out.set(p.key, [Math.cos(angle) * r, Math.sin(angle) * r]);
      });
    }
    return out;
  }, [map.pins]);
  const spread = (level === 'STATE' ? 10 : level === 'REGION' ? 16 : 34) * upp;
  const pinXY = (p: Pin) => {
    const c = districtShape(p.district)?.centre ?? [MAP_WIDTH / 2, MAP_HEIGHT / 2];
    const at = pinsAt.get(p.key) ?? [0, 0];
    return [c[0] + at[0] * spread, c[1] + at[1] * spread] as const;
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
  const back = () =>
    choose(
      level === 'SOCIETY' ? { region: region?.name, district: area.district } : level === 'DISTRICT' ? { region: region?.name } : {},
    );
  /** Clicking a district: at the state, its region; inside a region, the district. */
  const clickDistrict = (name: string) => {
    const its = regionOf(name);
    if (level === 'STATE' || its !== region?.name) choose({ region: its });
    else choose({ region: its, district: name });
  };

  const hoveredRegion = hover?.kind === 'region' ? regionShape(hover.name) : undefined;
  const hoveredDistrict = hover?.kind === 'district' ? districtShape(hover.name) : undefined;
  const hoveredPin = hover?.kind === 'pin' ? map.pins.find((p) => p.key === hover.key) : undefined;
  const tipAt = hoveredRegion
    ? toScreen(...hoveredRegion.centre)
    : hoveredDistrict
      ? toScreen(...hoveredDistrict.centre)
      : hoveredPin
        ? toScreen(...pinXY(hoveredPin))
        : undefined;

  const here =
    (picked?.figures ?? (area.district ? map.districts[area.district] : region ? map.regions[region.name] : map.total)) ?? NOTHING;
  const inDistrict = map.pins.filter((p) => p.district === area.district);
  const graceDays = useAppStore((s) => s.world.policy.graceDays);
  const placeName = picked ? picked.short : area.district ?? (region ? `${region.name} region` : 'Tamil Nadu');
  const rankedRegions = [...REGION_SHAPES].sort((a, b) => m.of(map.regions[b.name] ?? NOTHING) - m.of(map.regions[a.name] ?? NOTHING) || a.name.localeCompare(b.name));
  const regionDistricts = region ? [...region.districts].sort((a, b) => m.of(map.districts[b.name] ?? NOTHING) - m.of(map.districts[a.name] ?? NOTHING) || a.name.localeCompare(b.name)) : [];
  // The state shows regions only; a region shows where its societies are; a district lets one be picked.
  const showPins = map.pins.filter((p) => (level === 'STATE' ? false : area.district ? p.district === area.district : regionOf(p.district) === region?.name));
  const pickable = level === 'DISTRICT' || level === 'SOCIETY';

  return (
    <section className="g-card g-s12 g-tnmap" aria-label="Tamil Nadu map">
      <div className="g-tnmap-bar">
        <nav aria-label="Map area" className="g-tnmap-path">
          <MapPin aria-hidden />
          <button type="button" className={level === 'STATE' ? 'on' : undefined} onClick={() => choose({})}>
            Tamil Nadu
          </button>
          {region ? (
            <>
              <ChevronRight aria-hidden />
              <button type="button" className={level === 'REGION' ? 'on' : undefined} onClick={() => choose({ region: region.name })}>
                <i className="g-tnmap-dot" style={{ background: region.color }} aria-hidden />
                {region.name} region
              </button>
            </>
          ) : null}
          {area.district ? (
            <>
              <ChevronRight aria-hidden />
              <button type="button" className={level === 'DISTRICT' ? 'on' : undefined} onClick={() => choose({ region: region?.name, district: area.district })}>
                {area.district}
              </button>
            </>
          ) : null}
          {picked ? (
            <>
              <ChevronRight aria-hidden />
              <span className="g-tnmap-here" aria-current="page">{picked.short}</span>
            </>
          ) : null}
          {level !== 'STATE' ? (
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
          onKeyDown={(e) => (e.key === 'Escape' && level !== 'STATE' ? back() : undefined)}
        >
          <svg
            viewBox={box.join(' ')}
            preserveAspectRatio="xMidYMid meet"
            width="100%"
            height="100%"
            role="group"
            aria-label={level === 'STATE' ? 'Tamil Nadu by region' : area.district ? `${area.district} district, with its societies` : `${region?.name} region, by district`}
          >
            <rect x={box[0]} y={box[1]} width={box[2]} height={box[3]} fill="transparent" onClick={level !== 'STATE' ? back : undefined} />
            {DISTRICTS.map((d) => {
              const its = regionShape(regionOf(d.name));
              const color = its?.color ?? '#9ca3af';
              const data = map.districts[d.name];
              const inRegion = its?.name === region?.name;
              const mine = area.district === d.name;
              let fill: string;
              let opacity = 1;
              let stroke = '#ffffff';
              let width = 1;
              if (level === 'STATE') {
                // Soft colours, so the region names stand out; the region under the pointer comes up stronger.
                const on = hover?.kind === 'region' && hover.name === its?.name;
                fill = tint(color, on ? 0.62 : 0.3);
                stroke = fill;
                width = 0.8;
              } else if (!inRegion) {
                fill = FADED;
                opacity = 0.55;
              } else {
                fill = tint(color, data ? m.of(data) / regionTop : 0);
                if (area.district && !mine) opacity = 0.45;
                const on = hover?.kind === 'district' && hover.name === d.name;
                if (on || mine) {
                  stroke = '#1f1b33';
                  width = 2.4;
                }
              }
              const label =
                level === 'STATE'
                  ? `${its?.name} region (${d.name}): ${plural(map.regions[its?.name ?? '']?.pins ?? 0, 'society', 'societies')}. Show this region`
                  : `${d.name}: ${data ? `${plural(data.pins, 'society', 'societies')}, ${m.name.toLowerCase()} ${m.show(data)}` : 'no society yet'}. ${inRegion ? 'Show this district' : `Show the ${its?.name} region`}`;
              return (
                <path
                  key={d.name}
                  d={d.path}
                  className="g-tnmap-district"
                  fill={fill}
                  opacity={opacity}
                  stroke={stroke}
                  strokeWidth={width}
                  vectorEffect="non-scaling-stroke"
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  onMouseEnter={() => setHover(level === 'STATE' || !inRegion ? { kind: 'region', name: its?.name ?? '' } : { kind: 'district', name: d.name })}
                  onFocus={() => setHover(level === 'STATE' || !inRegion ? { kind: 'region', name: its?.name ?? '' } : { kind: 'district', name: d.name })}
                  onBlur={() => setHover(undefined)}
                  onClick={() => clickDistrict(d.name)}
                  onKeyDown={keyed(() => clickDistrict(d.name))}
                />
              );
            })}

            {level === 'STATE'
              ? REGION_SHAPES.map((r) => (
                  <text key={r.name} x={r.centre[0] + (NUDGE[r.name]?.[0] ?? 0) * upp} y={r.centre[1] + (NUDGE[r.name]?.[1] ?? -14) * upp} textAnchor="middle" className="g-tnmap-region" style={{ fontSize: 17 * upp }}>
                    {r.name}
                  </text>
                ))
              : null}
            {level === 'REGION' && region
              ? region.districts.map((d) => (
                  <text key={d.name} x={d.centre[0]} y={d.centre[1] + 22 * upp} textAnchor="middle" className="g-tnmap-label" style={{ fontSize: 12 * upp }}>
                    {d.name}
                  </text>
                ))
              : null}
            {level !== 'STATE' ? (
              <text
                x={(area.district ? districtShape(area.district)!.box : region!.box).x + (area.district ? districtShape(area.district)!.box : region!.box).w / 2}
                y={(area.district ? districtShape(area.district)!.box : region!.box).y - 12 * upp}
                textAnchor="middle"
                className="g-tnmap-title"
                style={{ fontSize: 16 * upp, fill: region?.color }}
              >
                {area.district ?? `${region?.name} region`}
              </text>
            ) : null}

            {showPins.map((p) => {
              const [x, y] = pinXY(p);
              const chosen = picked?.key === p.key;
              const on = hover?.kind === 'pin' && hover.key === p.key;
              const r = (level === 'STATE' ? 5 : level === 'REGION' ? 7 : 11) * upp * (chosen || on ? 1.3 : 1);
              return (
                <g
                  key={p.key}
                  className="g-tnmap-pin"
                  {...(pickable
                    ? {
                        role: 'button',
                        tabIndex: 0,
                        'aria-label': `${p.short}, ${p.district}: ${plural(p.figures.members, 'member')}, ${formatPaise(p.figures.owed)} owed. Show this ${p.direct ? 'group' : 'society'}`,
                        onMouseEnter: () => setHover({ kind: 'pin', key: p.key }),
                        onFocus: () => setHover({ kind: 'pin', key: p.key }),
                        onBlur: () => setHover(undefined),
                        onClick: (e: React.MouseEvent) => {
                          e.stopPropagation();
                          choose({ region: regionOf(p.district), district: p.district, societyId: p.societyId });
                        },
                        onKeyDown: keyed(() => choose({ region: regionOf(p.district), district: p.district, societyId: p.societyId })),
                      }
                    : { 'aria-hidden': true, style: { pointerEvents: 'none' as const } })}
                >
                  {chosen ? <circle cx={x} cy={y} r={r * 2} fill={p.direct ? DIRECT : SOCIETY} opacity={0.2} /> : null}
                  <circle cx={x} cy={y} r={r} fill={p.direct ? DIRECT : SOCIETY} stroke="#ffffff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                  {level === 'DISTRICT' || level === 'SOCIETY' ? (
                    <text x={x + r + 6 * upp} y={y + 5 * upp} className="g-tnmap-label" style={{ fontSize: 14 * upp }}>
                      {p.short}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>

          {tipAt && (hoveredRegion || hoveredDistrict || hoveredPin) ? (
            <div className="g-tip g-tnmap-tip" style={{ left: Math.min(Math.max(tipAt[0], 110), size.w - 110), top: Math.max(tipAt[1] - 14, 10) }}>
              {hoveredRegion ? (
                <>
                  <b className="t">
                    <i className="g-tnmap-dot" style={{ background: hoveredRegion.color }} />
                    {hoveredRegion.name} region
                  </b>
                  <span className="g-muted" style={{ display: 'block', marginBottom: 4, whiteSpace: 'normal', maxWidth: 240 }}>
                    {hoveredRegion.districts.map((d) => d.name).join(', ')}
                  </span>
                  <Figures f={map.regions[hoveredRegion.name] ?? NOTHING} pins={map.regions[hoveredRegion.name]?.pins ?? 0} />
                  <span className="hint">{region?.name === hoveredRegion.name ? 'Showing this region' : 'Click to zoom in'}</span>
                </>
              ) : hoveredDistrict ? (
                <>
                  <b className="t">{hoveredDistrict.name}</b>
                  {map.districts[hoveredDistrict.name] ? (
                    <Figures f={map.districts[hoveredDistrict.name]!} pins={map.districts[hoveredDistrict.name]!.pins} />
                  ) : (
                    <span className="g-muted" style={{ display: 'block' }}>No society here yet</span>
                  )}
                  <span className="hint">{area.district === hoveredDistrict.name ? 'Showing this district' : 'Click to zoom in'}</span>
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
            {level === 'STATE' ? (
              <span>Each colour is a region</span>
            ) : (
              <>
                <span>{metric === 'MEMBERS' ? 'Fewer' : 'Less'}</span>
                <i style={{ background: `linear-gradient(90deg, ${tint(region?.color ?? '#6d4ee0', 0)}, ${tint(region?.color ?? '#6d4ee0', 1)})` }} />
                <span>More {m.name.toLowerCase()}</span>
              </>
            )}
            <span className="g-tnmap-key"><b style={{ background: SOCIETY }} />Society</span>
            <span className="g-tnmap-key"><b style={{ background: DIRECT }} />Federation members</span>
          </div>
        </div>

        <aside className="g-tnmap-side" aria-label="Picked on the map">
          <span className="g-lbl">{level === 'SOCIETY' ? (picked!.direct ? 'Federation members' : 'Society') : level === 'DISTRICT' ? 'District' : level === 'REGION' ? 'Region' : 'State'}</span>
          <h3 className="g-tnmap-name">{picked ? picked.name : area.district ?? (region ? `${region.name} region` : 'Tamil Nadu')}</h3>
          {/* Each figure opens who and what is behind it, within what is picked on the map. */}
          <div className="g-tnmap-figs">
            <Fig label="Members" value={String(here.members)} query={{ kind: 'MEMBERS', label: `Members of ${placeName}` }} />
            <Fig label="Borrowing" value={String(here.borrowers)} query={{ kind: 'MEMBERS', borrowing: true, label: `Borrowing in ${placeName}` }} />
            <Fig label="Owed" value={formatPaise(here.owed)} query={{ kind: 'OWED', label: `Owed in ${placeName}` }} />
            <Fig
              label="At risk"
              value={percent(here.owed > 0 ? here.atRisk / here.owed : 0, 1)}
              bad={here.atRisk > 0}
              query={{ kind: 'OWED', minDaysLate: graceDays + 1, label: `At risk in ${placeName}` }}
            />
          </div>

          {picked ? (
            <dl className="g-tnmap-facts">
              <div><dt>Region</dt><dd>{region?.name}</dd></div>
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
              <span className="g-lbl" style={{ marginTop: 14 }}>
                {level === 'DISTRICT' ? `In ${area.district}` : level === 'REGION' ? `Districts, by ${m.name.toLowerCase()}` : `Regions, by ${m.name.toLowerCase()}`}
              </span>
              <ul className="g-tnmap-list">
                {level === 'DISTRICT'
                  ? inDistrict.map((p) => (
                      <li key={p.key}>
                        <button type="button" onClick={() => choose({ region: region?.name, district: p.district, societyId: p.societyId })} onMouseEnter={() => setHover({ kind: 'pin', key: p.key })} onMouseLeave={() => setHover(undefined)}>
                          {p.direct ? <Landmark aria-hidden style={{ color: DIRECT }} /> : <Users aria-hidden style={{ color: SOCIETY }} />}
                          <span>{p.short}</span>
                          <b className="num">{m.show(p.figures)}</b>
                        </button>
                      </li>
                    ))
                  : level === 'REGION'
                    ? regionDistricts.map((d) => {
                        const f = map.districts[d.name];
                        return (
                          <li key={d.name}>
                            <button type="button" onClick={() => choose({ region: region?.name, district: d.name })} onMouseEnter={() => setHover({ kind: 'district', name: d.name })} onMouseLeave={() => setHover(undefined)}>
                              <i className="g-tnmap-dot" style={{ background: tint(region!.color, f ? m.of(f) / regionTop : 0) }} aria-hidden />
                              <span>{d.name} <small>· {f ? plural(f.pins, 'society', 'societies') : 'no society yet'}</small></span>
                              <b className="num">{f ? m.show(f) : '–'}</b>
                            </button>
                          </li>
                        );
                      })
                    : rankedRegions.map((r) => {
                        const f = map.regions[r.name];
                        return (
                          <li key={r.name}>
                            <button type="button" onClick={() => choose({ region: r.name })} onMouseEnter={() => setHover({ kind: 'region', name: r.name })} onMouseLeave={() => setHover(undefined)}>
                              <i className="g-tnmap-dot" style={{ background: r.color }} aria-hidden />
                              <span>{r.name} region <small>· {f ? plural(f.pins, 'society', 'societies') : 'no society yet'}</small></span>
                              <b className="num">{f ? m.show(f) : '–'}</b>
                            </button>
                          </li>
                        );
                      })}
                {level === 'DISTRICT' && inDistrict.length === 0 ? <li className="g-sub">No society in {area.district} yet.</li> : null}
              </ul>
            </>
          )}
          {level !== 'STATE' ? (
            <button type="button" className="g-btn sm g-tnmap-back" onClick={back}>
              {level === 'SOCIETY' ? `Back to ${area.district}` : level === 'DISTRICT' ? `Back to ${region?.name} region` : 'Back to Tamil Nadu'}
            </button>
          ) : (
            <p className="g-sub g-tnmap-hint">Touch a region to zoom in, then a district, then a society. The whole dashboard follows the map.</p>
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

function Fig({ label, value, bad, query }: { label: string; value: string; bad?: boolean; query: DrillQuery }) {
  return (
    <DrillTarget className="g-tnmap-fig" label={`${label}: ${value}`} query={query}>
      <span>{label}</span>
      <b className={`num${bad ? ' g-neg' : ''}`}>{value}</b>
    </DrillTarget>
  );
}
