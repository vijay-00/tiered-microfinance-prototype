import { describe, expect, it } from 'vitest';
import { createAppStore } from '@/store/appStore';
import { TOUR, type TourIds } from '@/features/demo/tourScript';
import { networkAnalytics } from '../analytics';

/**
 * The owners' analytics, on the demo after the automatic tour has run both
 * journeys: a society member's loan and a federation member's loan, each
 * paid out and with its first instalment paid.
 */
describe('the network analytics', () => {
  const store = createAppStore({ demo: { societyId: 'soc_1', members: 2 }, today: '2026-11-26' });
  let ids: TourIds = {};
  for (const scene of TOUR) {
    if (scene.userId) store.getState().switchUser(scene.userId);
    const found = scene.act?.(store, ids);
    if (found) ids = { ...ids, ...found };
  }
  const a = networkAnalytics(store.getState().world);

  it('adds up both lenders: what members owe, paid out and collected this year', () => {
    expect(a.headline.activeLoans).toBe(2);
    expect(a.headline.borrowers).toBe(2);
    expect(a.headline.disbursedYear).toBe(30_000_000 + 200_000_000);
    expect(a.byLender.societies + a.byLender.direct).toBe(a.headline.outstanding);
    expect(a.byLender.direct).toBeGreaterThan(a.byLender.societies);
    expect(a.headline.collectedYear).toBeGreaterThan(0);
    expect(a.headline.atRisk).toBe(0);
  });

  it('follows every application from applying to payout, and puts every loan in an ageing bucket', () => {
    expect(a.funnel).toMatchObject({ applied: 2, visited: 2, approved: 2, paidOut: 2, rejected: 0 });
    expect(a.ageing.reduce((t, b) => t + b.loans, 0)).toBe(2);
    expect(a.ageing[0]!.loans).toBe(2);
  });

  it('ranks the society, and counts the federation’s own income and funds', () => {
    // Metro Society lends; the map's other societies have members and nothing lent yet.
    expect(a.league.find((r) => r.society.id === 'soc_1')).toMatchObject({ health: 'GOOD' });
    expect(a.league.filter((r) => r.society.id !== 'soc_1').every((r) => r.outstanding === 0 && r.borrowers === 0)).toBe(true);
    expect(a.remittancesOnTime).toEqual({ onTime: 1, total: 1 });
    expect(a.income.fromSocieties).toBeGreaterThan(0);
    expect(a.income.fromDirect).toBeGreaterThan(0);
    expect(a.funds!.lent).toBe(a.byLender.direct);
  });
});
