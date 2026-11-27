import { describe, expect, it } from 'vitest';
import { createAppStore } from '@/store/appStore';
import { selectInvariantHealth } from '@/store/selectors';
import { TOUR, type TourIds } from '../tourScript';

/**
 * The automatic tour plays every person's part itself. Played end to end on
 * the demo's clean start, every part must succeed, in order, and leave the
 * books whole: a society member's loan round the full circle, then a
 * federation member's loan from the federation's own funds.
 */
describe('the automatic tour', () => {
  it('plays every scene on the clean start, and leaves both journeys complete', () => {
    const store = createAppStore({ demo: { societyId: 'soc_1', members: 2 }, today: '2026-11-26' });
    let ids: TourIds = {};
    for (const scene of TOUR) {
      if (scene.userId) store.getState().switchUser(scene.userId);
      expect(scene.path(ids)).not.toContain('undefined');
      const found = scene.act?.(store, ids);
      if (found) ids = { ...ids, ...found };
      if (scene.after) expect(scene.after(ids)).not.toContain('undefined');
    }
    const world = store.getState().world;

    // Two new people joined, one to the society and one to the federation, each admitted by its head.
    const joined = world.joinRequests.map((r) => [r.name, r.societyId, r.status, world.users.find((u) => u.id === r.decidedBy)?.role]);
    expect(joined).toEqual([
      ['Murugan Arumugam', 'soc_1', 'ADMITTED', 'SECRETARY'],
      ['Lakshmi Ramasamy', 'soc_fed', 'ADMITTED', 'APEX_OFFICER'],
    ]);
    expect(world.users.filter((u) => u.joinRequestId).every((u) => u.memberId)).toBe(true);

    // The society member: batched, sanctioned, paid out by the society, repaid, remitted.
    const societyLoan = world.loans[ids.societyLoan!]!;
    expect(societyLoan.loan).toMatchObject({ societyId: 'soc_1', trancheId: ids.tranche });
    expect(societyLoan.receipts).toHaveLength(1);
    expect(world.tranches[ids.tranche!]!.remittances).toHaveLength(1);

    // The federation member: paid out from the federation's own funds, and repaid.
    const federationLoan = world.loans[ids.federationLoan!]!;
    expect(federationLoan.loan).toMatchObject({ societyId: 'soc_fed' });
    expect(federationLoan.loan.trancheId).toBeUndefined();
    expect(federationLoan.receipts[0]).toMatchObject({ mode: 'UPI', recordedBy: 'usr_member_fed' });

    expect(selectInvariantHealth(world).ok).toBe(true);
  });

  it('tells the story in order: the map, a society member, the map again, a federation member, the end', () => {
    const chapters = TOUR.map((s) => s.chapter).filter((c, i, all) => c !== all[i - 1]);
    expect(chapters).toEqual(['map', 'society', 'map', 'federation', 'end']);
  });
});
