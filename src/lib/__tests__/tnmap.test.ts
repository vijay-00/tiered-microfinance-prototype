import { describe, expect, it } from 'vitest';
import { loadScenarioA } from '@/data/seed';
import { networkAnalytics } from '@/domain/analytics';
import { replay, createWorld } from '@/domain/world';
import { createAppStore } from '@/store/appStore';
import { DISTRICTS, REGIONS, areaPick, districtAt, memberDistrict, project, regionMap, regionOf, worldIn } from '../tnmap';

/**
 * The federation's map: Tamil Nadu's districts, where each society and each
 * of the federation's own members sits on it, and the network cut down to a
 * district or a society so every figure can be shown for that area alone.
 */

const seeded = () => {
  const seed = loadScenarioA();
  return replay(createWorld(seed.base), seed.events);
};

describe('the Tamil Nadu map', () => {
  it('has the 2019 districts, the newest among them', () => {
    expect(DISTRICTS).toHaveLength(37);
    const names = DISTRICTS.map((d) => d.name);
    for (const name of ['Chennai', 'Coimbatore', 'Tenkasi', 'Kallakurichi', 'Chengalpattu', 'Ranipet', 'Tirupathur', 'Thanjavur', 'Tirunelveli']) {
      expect(names).toContain(name);
    }
    // Every district can be drawn and labelled.
    expect(DISTRICTS.every((d) => d.path.startsWith('M') && d.box.w > 0 && d.box.h > 0)).toBe(true);
  });

  it('groups every district into exactly one of the eleven regions', () => {
    expect(REGIONS).toHaveLength(11);
    const listed = REGIONS.flatMap((r) => r.districts);
    expect([...listed].sort()).toEqual(DISTRICTS.map((d) => d.name).sort());
    expect(new Set(REGIONS.map((r) => r.color)).size).toBe(11);
    expect(regionOf('Kanniyakumari')).toBe('Tirunelveli');
    expect(regionOf('The Nilgiris')).toBe('Coimbatore');
    expect(regionOf('Nagapattinam')).toBe('Thanjavur');
  });

  it('puts real places in the right district', () => {
    expect(districtAt(...project(13.0827, 80.2707))).toBe('Chennai');
    expect(districtAt(...project(10.787, 79.1378))).toBe('Thanjavur');
    expect(districtAt(...project(9.9252, 78.1198))).toBe('Madurai');
    expect(districtAt(...project(11.0168, 76.9558))).toBe('Coimbatore');
    expect(districtAt(...project(8.7139, 77.7567))).toBe('Tirunelveli');
    // Out in the Bay of Bengal: no district.
    expect(districtAt(...project(12, 82))).toBeUndefined();
  });

  it('places the federation’s own members by their village', () => {
    const world = createAppStore({ demo: { societyId: 'soc_1', members: 2 } }).getState().world;
    const rajeswari = world.members.find((m) => m.name === 'Rajeswari Natarajan')!;
    expect(memberDistrict(world, rajeswari)).toBe('Tiruchirappalli');
    const metro = world.members.find((m) => m.societyId === 'soc_1')!;
    expect(memberDistrict(world, metro)).toBe('Chennai');
  });

  it('cuts the network down to a district, and the districts add up to the whole', () => {
    const world = seeded();
    const whole = networkAnalytics(world).headline;
    const districts = [...new Set(world.societies.map((s) => s.district))];
    const parts = districts.map((district) => networkAnalytics(worldIn(world, { district })).headline);
    expect(parts.reduce((t, p) => t + p.outstanding, 0)).toBe(whole.outstanding);
    expect(parts.reduce((t, p) => t + p.disbursedYear, 0)).toBe(whole.disbursedYear);
    expect(parts.every((p) => p.outstanding > 0)).toBe(true);

    const thanjavur = worldIn(world, { district: 'Thanjavur' });
    expect(thanjavur.societies.map((s) => s.id)).toEqual(['soc_2']);
    expect(Object.values(thanjavur.loans).every((l) => l.loan.societyId === 'soc_2')).toBe(true);
    expect(thanjavur.members.every((m) => m.societyId === 'soc_2')).toBe(true);
    // A society picked within its district is the same as the district, here.
    expect(networkAnalytics(worldIn(world, { district: 'Thanjavur', societyId: 'soc_2' })).headline).toEqual(networkAnalytics(thanjavur).headline);
    // A region is its districts together.
    const madurai = networkAnalytics(worldIn(world, { region: 'Madurai' })).headline;
    expect(madurai.outstanding).toBe(networkAnalytics(worldIn(world, { district: 'Dindigul' })).headline.outstanding);
    expect(networkAnalytics(worldIn(world, { region: 'Coimbatore' })).headline.outstanding).toBe(0);
    // Nothing picked: the whole network.
    expect(areaPick(world, {})).toBeUndefined();
    expect(worldIn(world, {})).toBe(world);
  });

  it('pins every society, and the districts’ figures add up to the state’s', () => {
    const world = seeded();
    const map = regionMap(world);
    expect(map.pins.map((p) => [p.short, p.district])).toEqual([
      ['Metro Society', 'Chennai'],
      ['Grama Valarchi', 'Thanjavur'],
      ['Sakthi Mahalir', 'Dindigul'],
    ]);
    expect(map.total.owed).toBe(networkAnalytics(world).headline.outstanding);
    expect(Object.values(map.districts).reduce((t, d) => t + d.owed, 0)).toBe(map.total.owed);
    expect(map.districts.Thanjavur).toMatchObject({ pins: 1, owed: networkAnalytics(worldIn(world, { district: 'Thanjavur' })).headline.outstanding });
    expect(Object.keys(map.regions).sort()).toEqual(['Chennai', 'Madurai', 'Thanjavur']);
    expect(Object.values(map.regions).reduce((t, r) => t + r.owed, 0)).toBe(map.total.owed);
  });

  it('pins the federation’s own members in each district they live in, apart from its societies', () => {
    const world = createAppStore({ demo: { societyId: 'soc_1', members: 2 } }).getState().world;
    const map = regionMap(world);
    expect(map.pins.filter((p) => p.direct).map((p) => [p.district, p.figures.members])).toEqual([['Tiruchirappalli', 1]]);
    expect(map.pins.filter((p) => !p.direct).map((p) => p.district)).toEqual(['Chennai', 'Thanjavur', 'Dindigul', 'Coimbatore', 'Tirunelveli']);
  });
});
