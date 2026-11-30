import mapJson from '@/data/map/tamilnadu.json';
import { networkAnalytics } from '@/domain/analytics';
import { scopeWorld, type AreaPick } from '@/domain/area';
import { isFederationBook, societyShortName, type ID, type Member, type Society } from '@/domain/types';
import type { WorldState } from '@/domain/world';
import { placeOf } from './geo';

/**
 * Tamil Nadu's eleven regions and their districts, drawn from the bundled map
 * (see src/data/map), and where the network's societies and members sit on
 * it. The federation's map picks an area with these; every figure on its
 * dashboard is then worked out on the world cut down to that area.
 */

/** What the map has picked: a region, a district in it, and a society in that. */
export interface Area {
  readonly region?: string;
  readonly district?: string;
  readonly societyId?: ID;
}

/**
 * The federation's eleven regions, each a group of districts, with its own
 * colour on the map: eleven different colour families, and no two neighbours
 * alike. Mayiladuthurai, formed in 2020, is drawn as part of
 * Nagapattinam, so the Thanjavur region covers it.
 */
export const REGIONS: ReadonlyArray<{ readonly name: string; readonly color: string; readonly districts: readonly string[] }> = [
  { name: 'Chennai', color: '#7c3aed', districts: ['Chennai'] },
  { name: 'Chengalpattu', color: '#2563eb', districts: ['Chengalpattu', 'Kancheepuram', 'Thiruvallur'] },
  { name: 'Vellore', color: '#f59e0b', districts: ['Vellore', 'Ranipet', 'Tirupathur', 'Tiruvannamalai', 'Krishnagiri', 'Dharmapuri'] },
  { name: 'Cuddalore', color: '#16a34a', districts: ['Cuddalore', 'Viluppuram', 'Kallakurichi'] },
  { name: 'Thanjavur', color: '#dc2626', districts: ['Thanjavur', 'Thiruvarur', 'Nagapattinam'] },
  { name: 'Trichy', color: '#0ea5e9', districts: ['Tiruchirappalli', 'Karur', 'Perambalur', 'Ariyalur', 'Pudukkottai'] },
  { name: 'Salem', color: '#db2777', districts: ['Salem', 'Namakkal', 'Erode', 'Tiruppur'] },
  { name: 'Coimbatore', color: '#84cc16', districts: ['Coimbatore', 'The Nilgiris'] },
  { name: 'Madurai', color: '#92400e', districts: ['Madurai', 'Dindigul', 'Theni'] },
  { name: 'Virudhunagar', color: '#ea580c', districts: ['Virudhunagar', 'Sivaganga', 'Ramanathapuram'] },
  { name: 'Tirunelveli', color: '#0d9488', districts: ['Tirunelveli', 'Tenkasi', 'Thoothukkudi', 'Kanniyakumari'] },
];
const REGION_OF = new Map(REGIONS.flatMap((r) => r.districts.map((d) => [d, r.name] as const)));
/** The region a district belongs to. */
export const regionOf = (district: string | undefined) => (district ? REGION_OF.get(district) : undefined);
export const regionInfo = (name: string | undefined) => REGIONS.find((r) => r.name === name);

export interface DistrictShape {
  readonly name: string;
  /** SVG path data, in map units. */
  readonly path: string;
  readonly rings: readonly (readonly number[])[];
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Where its label and pins go: the middle of its largest piece. */
  readonly centre: readonly [number, number];
}

interface MapFile {
  width: number;
  height: number;
  projection: { minLng: number; maxLat: number; kx: number; k: number };
  districts: { name: string; rings: number[][] }[];
}
const file = mapJson as MapFile;

function ringArea(r: readonly number[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length;
    a += r[i]! * r[j + 1]! - r[j]! * r[i + 1]!;
  }
  return a / 2;
}

function ringCentre(r: readonly number[]): [number, number] {
  const a = ringArea(r) || 1;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length;
    const f = r[i]! * r[j + 1]! - r[j]! * r[i + 1]!;
    cx += (r[i]! + r[j]!) * f;
    cy += (r[i + 1]! + r[j + 1]!) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

function inside(r: readonly number[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export const MAP_WIDTH = file.width;
export const MAP_HEIGHT = file.height;

export const DISTRICTS: readonly DistrictShape[] = file.districts.map((d) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of d.rings)
    for (let i = 0; i < r.length; i += 2) {
      minX = Math.min(minX, r[i]!); maxX = Math.max(maxX, r[i]!);
      minY = Math.min(minY, r[i + 1]!); maxY = Math.max(maxY, r[i + 1]!);
    }
  const largest = [...d.rings].sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0]!;
  let centre = ringCentre(largest);
  // A crescent's centre can fall outside it: then the middle of its box, or its first point.
  if (!inside(largest, centre[0], centre[1])) centre = inside(largest, (minX + maxX) / 2, (minY + maxY) / 2) ? [(minX + maxX) / 2, (minY + maxY) / 2] : [largest[0]!, largest[1]!];
  return {
    name: d.name,
    rings: d.rings,
    path: d.rings.map((r) => `M${r.slice(0, 2).join(' ')}L${r.slice(2).join(' ')}Z`).join(''),
    box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
    centre,
  };
});

const BY_NAME = new Map(DISTRICTS.map((d) => [d.name, d]));
export const districtShape = (name: string | undefined) => (name ? BY_NAME.get(name) : undefined);

export interface RegionShape {
  readonly name: string;
  readonly color: string;
  readonly districts: readonly DistrictShape[];
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Where its name goes: the middle of its districts, weighted by their size. */
  readonly centre: readonly [number, number];
}

export const REGION_SHAPES: readonly RegionShape[] = REGIONS.map((r) => {
  const districts = r.districts.map((d) => BY_NAME.get(d)).filter((d): d is DistrictShape => !!d);
  const x = Math.min(...districts.map((d) => d.box.x));
  const y = Math.min(...districts.map((d) => d.box.y));
  const w = Math.max(...districts.map((d) => d.box.x + d.box.w)) - x;
  const h = Math.max(...districts.map((d) => d.box.y + d.box.h)) - y;
  const weights = districts.map((d) => d.box.w * d.box.h);
  const total = weights.reduce((t, v) => t + v, 0) || 1;
  const centre: [number, number] = [
    districts.reduce((t, d, i) => t + d.centre[0] * weights[i]!, 0) / total,
    districts.reduce((t, d, i) => t + d.centre[1] * weights[i]!, 0) / total,
  ];
  return { name: r.name, color: r.color, districts, box: { x, y, w, h }, centre };
});
export const regionShape = (name: string | undefined) => REGION_SHAPES.find((r) => r.name === name);

/** Longitude and latitude to map units. */
export function project(lat: number, lng: number): [number, number] {
  const { minLng, maxLat, kx, k } = file.projection;
  return [(lng - minLng) * kx * k, (maxLat - lat) * k];
}

/** The district a point on the map falls in. */
export function districtAt(x: number, y: number): string | undefined {
  return DISTRICTS.find((d) => d.rings.some((r) => inside(r, x, y)))?.name;
}

/**
 * Where a member lives, by district: a society's members by their society's
 * district; the federation's own members by their village, when the demo
 * knows where it is, otherwise by the federation's registered office.
 */
export function memberDistrict(world: WorldState, m: Member): string {
  const society = world.societies.find((s) => s.id === m.societyId);
  if (society && !isFederationBook(society)) return society.district;
  const at = placeOf(m.village);
  return (at && districtAt(...project(at[0], at[1]))) ?? world.federation.registeredOffice;
}

/** The societies and members within an area; undefined for the whole of Tamil Nadu. */
export function areaPick(world: WorldState, area: Area): AreaPick | undefined {
  if (!area.region && !area.district && !area.societyId) return undefined;
  // A place is in the area if it is in the district picked, or failing one, the region.
  const placed = !!(area.district || area.region);
  const inArea = (district: string) => (area.district ? district === area.district : area.region ? regionOf(district) === area.region : true);
  const societies = new Set<ID>();
  const members = new Set<ID>();
  for (const s of world.societies) {
    if (area.societyId && area.societyId !== s.id) continue;
    if (isFederationBook(s)) {
      const theirs = world.members.filter((m) => m.societyId === s.id && inArea(memberDistrict(world, m)));
      if (theirs.length === 0 && placed) continue;
      societies.add(s.id);
      for (const m of theirs) members.add(m.id);
    } else if (inArea(s.district)) {
      societies.add(s.id);
    }
  }
  return { societies, members };
}

/** The world within an area: the whole world when nothing is picked. */
export function worldIn(world: WorldState, area: Area | undefined): WorldState {
  const pick = area ? areaPick(world, area) : undefined;
  return pick ? scopeWorld(world, pick) : world;
}

export interface PlaceFigures {
  readonly members: number;
  readonly borrowers: number;
  readonly loans: number;
  /** Principal still owed. */
  readonly owed: number;
  /** Of it, principal past the grace period. */
  readonly atRisk: number;
}

/** A pin on the map: a society, or the federation's own members in one district. */
export interface MapPin {
  readonly key: string;
  readonly societyId: ID;
  readonly district: string;
  readonly name: string;
  readonly short: string;
  readonly direct: boolean;
  readonly code: string;
  readonly registrationNo: string;
  readonly creditLimit: number;
  readonly figures: PlaceFigures;
}

export interface RegionMap {
  readonly total: PlaceFigures;
  readonly regions: Readonly<Record<string, PlaceFigures & { readonly pins: number }>>;
  readonly districts: Readonly<Record<string, PlaceFigures & { readonly pins: number }>>;
  readonly pins: readonly MapPin[];
}

const NONE: PlaceFigures = { members: 0, borrowers: 0, loans: 0, owed: 0, atRisk: 0 };
const add = (a: PlaceFigures, b: PlaceFigures): PlaceFigures => ({
  members: a.members + b.members,
  borrowers: a.borrowers + b.borrowers,
  loans: a.loans + b.loans,
  owed: a.owed + b.owed,
  atRisk: a.atRisk + b.atRisk,
});

function figuresOf(world: WorldState): PlaceFigures {
  const h = networkAnalytics(world).headline;
  return {
    members: world.members.filter((m) => m.status === 'ACTIVE').length,
    borrowers: h.borrowers,
    loans: h.activeLoans,
    owed: h.outstanding,
    atRisk: Math.round(h.atRisk * h.outstanding),
  };
}

/** Every society and the federation's own members on the map, with what each owes and how late. */
export function regionMap(world: WorldState): RegionMap {
  const pins: MapPin[] = [];
  const pin = (s: Society, district: string, direct: boolean) => {
    const pick = areaPick(world, { district: direct ? district : undefined, societyId: s.id })!;
    pins.push({
      key: direct ? `${s.id}:${district}` : s.id,
      societyId: s.id,
      district,
      name: direct ? `${world.federation.name}, its own members` : s.name,
      short: direct ? `${world.federation.shortName} members` : societyShortName(s),
      direct,
      code: s.code,
      registrationNo: s.registrationNo,
      creditLimit: s.creditLimit,
      figures: figuresOf(scopeWorld(world, pick)),
    });
  };
  for (const s of world.societies) {
    if (!isFederationBook(s)) {
      pin(s, s.district, false);
      continue;
    }
    const where = new Set(world.members.filter((m) => m.societyId === s.id).map((m) => memberDistrict(world, m)));
    for (const district of where) pin(s, district, true);
  }
  const districts: Record<string, PlaceFigures & { pins: number }> = {};
  const regions: Record<string, PlaceFigures & { pins: number }> = {};
  for (const p of pins) {
    const was = districts[p.district] ?? { ...NONE, pins: 0 };
    districts[p.district] = { ...add(was, p.figures), pins: was.pins + 1 };
    const region = regionOf(p.district);
    if (region) {
      const r = regions[region] ?? { ...NONE, pins: 0 };
      regions[region] = { ...add(r, p.figures), pins: r.pins + 1 };
    }
  }
  return { total: pins.reduce((t, p) => add(t, p.figures), NONE), regions, districts, pins };
}
