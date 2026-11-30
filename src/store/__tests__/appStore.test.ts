import { describe, expect, it } from 'vitest';
import { rowInterestAt } from '@/domain/interest';
import { collectionsQueue } from '@/domain/servicing';
import { positionOf, remittanceDueFor, type WorldState } from '@/domain/world';
import { createAppStore } from '../appStore';
import { selectInvariantHealth, selectNextDueDateForViewer } from '../selectors';
import { STORAGE_KEY, STATE_VERSION, type StorageLike } from '../persistence';

class MemoryStorage implements StorageLike {
  readonly items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

describe('a fresh store', () => {
  const store = createAppStore();

  it('opens scenario A on the seed, as the society secretary', () => {
    const state = store.getState();
    expect(state.scenarioId).toBe('A');
    expect(state.world.clock).toBe('2026-10-29');
    expect(state.userEvents).toHaveLength(0);
    expect(state.session.userId).toBe('usr_secretary');
  });

  it('switches role to that role’s user in the demo society', () => {
    const s = createAppStore();
    s.getState().switchRole('APEX_OFFICER');
    expect(s.getState().session.userId).toBe('usr_apex');
    s.getState().switchRole('MEMBER');
    expect(s.getState().session.userId).toBe('usr_member');
  });

  it('changes the world only through the reducer, one event at a time', () => {
    const s = createAppStore();
    const before = s.getState().world;
    expect(s.getState().advanceClock('2026-11-15')).toEqual({ ok: true });
    expect(s.getState().world.clock).toBe('2026-11-15');
    expect(s.getState().world.eventCount).toBe(before.eventCount + 1);
    expect(s.getState().userEvents).toEqual([{ type: 'CLOCK_ADVANCED', to: '2026-11-15' }]);
  });

  it('refuses an invalid event, says why, and leaves the world untouched', () => {
    const s = createAppStore();
    const before = s.getState().world;
    const result = s.getState().advanceClock('2026-01-01');
    expect(result.ok).toBe(false);
    expect(s.getState().notice).toMatch(/only moves forward/);
    expect(s.getState().world).toBe(before);
    s.getState().dismissNotice();
    expect(s.getState().notice).toBeUndefined();
  });

  it('loads each prepared scenario, discarding what was done in the last', () => {
    const s = createAppStore();
    s.getState().advanceClock('2026-11-02');
    for (const id of ['B', 'C', 'A'] as const) {
      expect(s.getState().loadScenario(id).ok).toBe(true);
      expect(s.getState().scenarioId).toBe(id);
      expect(s.getState().userEvents).toHaveLength(0);
      expect(s.getState().world.clock).toBe('2026-10-29');
    }
  });

  it('resets to the seed', () => {
    const s = createAppStore();
    s.getState().advanceClock('2027-01-01');
    s.getState().reset();
    expect(s.getState().world).toBe(s.getState().seedWorld);
    expect(s.getState().userEvents).toHaveLength(0);
  });
});

describe('persistence', () => {
  it('saves what was done and replays it on the next load', () => {
    const storage = new MemoryStorage();
    const first = createAppStore({ storage });
    first.getState().advanceClock('2026-12-01');
    first.getState().switchRole('GENERAL_MANAGER');

    const second = createAppStore({ storage });
    expect(second.getState().world.clock).toBe('2026-12-01');
    expect(second.getState().world.users.find((u) => u.id === second.getState().session.userId)?.role).toBe('GENERAL_MANAGER');
    expect(second.getState().notice).toBeUndefined();
  });

  it('saves events, never the derived world', () => {
    const storage = new MemoryStorage();
    createAppStore({ storage }).getState().advanceClock('2026-12-01');
    const saved = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(Object.keys(saved).sort()).toEqual(['scenarioId', 'seedVersion', 'session', 'stateVersion', 'userEvents']);
  });

  it('starts fresh, and says so, when the seed has changed', () => {
    const storage = new MemoryStorage();
    const store = createAppStore({ storage });
    store.getState().advanceClock('2026-12-01');
    const saved = JSON.parse(storage.getItem(STORAGE_KEY)!);
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, seedVersion: 'deadbeef' }));

    const reloaded = createAppStore({ storage });
    expect(reloaded.getState().world.clock).toBe('2026-10-29');
    expect(reloaded.getState().notice).toMatch(/started fresh/);
  });

  it('starts fresh, and says so, when saved events no longer replay', () => {
    const storage = new MemoryStorage();
    const seedVersion = createAppStore().getState().seedVersion;
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        stateVersion: STATE_VERSION,
        seedVersion,
        scenarioId: 'A',
        session: { userId: 'usr_secretary' },
        userEvents: [{ type: 'CLOCK_ADVANCED', to: '2025-01-01' }],
      }),
    );
    const store = createAppStore({ storage });
    expect(store.getState().world.clock).toBe('2026-10-29');
    expect(store.getState().notice).toMatch(/no longer replay/);
  });

  it('ignores storage that is corrupt or throws', () => {
    const corrupt = new MemoryStorage();
    corrupt.setItem(STORAGE_KEY, '{not json');
    expect(createAppStore({ storage: corrupt }).getState().world.clock).toBe('2026-10-29');

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const store = createAppStore({ storage: throwing });
    expect(store.getState().advanceClock('2026-11-01').ok).toBe(true);
  });

  it('clears what was saved on reset', () => {
    const storage = new MemoryStorage();
    const store = createAppStore({ storage });
    store.getState().advanceClock('2026-12-01');
    store.getState().reset();
    expect(createAppStore({ storage }).getState().world.clock).toBe('2026-10-29');
  });
});

describe('the role a first visit opens as', () => {
  it('opens as the apex officer when the demo asks, and as the secretary by default', () => {
    const apex = createAppStore({ startAs: 'APEX_OFFICER' });
    expect(apex.getState().world.users.find((u) => u.id === apex.getState().session.userId)?.role).toBe('APEX_OFFICER');
    const plain = createAppStore();
    expect(plain.getState().world.users.find((u) => u.id === plain.getState().session.userId)?.role).toBe('SECRETARY');
  });
});

const DEMO = { societyId: 'soc_1', members: 2 };

describe('the demo’s clean start', () => {
  const store = createAppStore({ demo: DEMO, today: '2026-10-30' });
  const world = () => store.getState().world;

  it("opens on today with one society and the federation's own book, two society members and one federation member to log in as", () => {
    expect(store.getState().demo).toBe(true);
    expect(world().clock).toBe('2026-10-30');
    expect(world().societies.map((s) => s.name)).toEqual([
      'The Chennai Metropolitan Co-operative Housing Society Ltd No.900',
      'Tamil Nadu Co-operative Housing Federation (direct members)',
      // On the federation's map only: no one logs in as them.
      'Grama Valarchi Credit Society',
      'Sakthi Mahalir Credit Society',
      'Kovai Co-operative Housing Society Ltd',
      'Nellai Co-operative Housing Society Ltd',
    ]);
    const roles = world().users.map((u) => u.role);
    const memberLogins = world().users.filter((u) => u.role === 'MEMBER');
    expect(memberLogins.map((u) => u.societyId)).toEqual(['soc_1', 'soc_1', 'soc_fed']);
    expect(memberLogins.map((u) => u.name)).toEqual(['Veerappan Pandian', 'Vijaya Shanmugam', 'Rajeswari Natarajan']);
    // Each login is its own member, so each sees only their own loans.
    expect(new Set(memberLogins.map((u) => u.memberId)).size).toBe(3);
    // The auditor is hidden for now, so the clean start has no login for it.
    expect(roles.filter((r) => r !== 'MEMBER').sort()).toEqual(['APEX_OFFICER', 'GENERAL_MANAGER', 'LOAN_OFFICER', 'REGISTRAR', 'SECRETARY']);
  });

  it('has no loan, application or batch for anyone, and every figure at nothing', () => {
    expect(world().applications).toEqual([]);
    expect(world().pools).toEqual([]);
    expect(world().loans).toEqual({});
    expect(world().tranches).toEqual({});
    expect(selectInvariantHealth(world()).ok).toBe(true);
    // Nothing of a member's is due, so their Next due date has nowhere to go.
    store.getState().switchUser('usr_member');
    expect(selectNextDueDateForViewer(store.getState())).toBeUndefined();
  });

  it('stays on the clean start whatever scenario was saved', () => {
    const storage = new MemoryStorage();
    const full = createAppStore({ storage });
    full.getState().loadScenario('B');
    expect(createAppStore({ storage, demo: DEMO }).getState().scenarioId).toBe('A');
  });
});

describe('the demo member’s first loan', () => {
  it('falls due on the same day each month, with the broken period on the first instalment', () => {
    const store = createAppStore({ demo: DEMO });
    const { world, dispatch } = store.getState();
    const login = world.users.find((u) => u.role === 'MEMBER')!;
    const on = world.clock;
    expect(
      dispatch({
        type: 'APPLICATION_SUBMITTED', on, applicationId: 'app_900', memberId: login.memberId!,
        requestedAmount: 50_000_000, requestedTenureMonths: 24, purpose: 'TRADE', recordedBy: login.id,
      }),
    ).toEqual({ ok: true });
    expect(
      store.getState().dispatchMany([
        { type: 'APPLICATION_APPRAISED', on, applicationId: 'app_900', monthlyIncome: 30_000_000, existingObligations: 0, recommendedAmount: 50_000_000, notes: '', recordedBy: 'usr_secretary' },
        { type: 'APPLICATION_DECIDED', on, applicationId: 'app_900', outcome: 'APPROVED', sanctionedAmount: 50_000_000, tenureMonths: 24, recordedBy: 'usr_secretary' },
        { type: 'POOL_CREATED', on, poolId: 'pool_90', reference: 'MET/POOL/TEST/01', applicationIds: ['app_900'], recordedBy: 'usr_secretary' },
        { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'SUBMITTED', recordedBy: 'usr_secretary' },
        { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'UNDER_APEX_REVIEW', recordedBy: 'usr_apex' },
        { type: 'TRANCHE_SANCTIONED', on, trancheId: 'trn_90', poolId: 'pool_90', sanctionRef: 'TNCHF/SAN/TEST/01', sanctionedAmount: 50_000_000, wholesaleRateBps: 950, tenureMonths: 24, remarks: '', recordedBy: 'usr_apex' },
        { type: 'TRANCHE_DRAWN', on, trancheId: 'trn_90', amount: 50_000_000, recordedBy: 'usr_secretary' },
        { type: 'LOAN_DISBURSED', on, loanId: 'loan_900', applicationId: 'app_900', trancheId: 'trn_90', firstDueOn: '2026-12-01', recordedBy: 'usr_secretary' },
      ]),
    ).toEqual({ ok: true });

    // Paid out on 29 October, EMI on the 1st: three days of broken period ride on the first instalment.
    const loan = store.getState().world.loans.loan_900!;
    expect(loan.schedule[0]).toMatchObject({ dueOn: '2026-12-01', brokenPeriodDays: 3 });
    expect(loan.schedule[0]!.instalment).toBe(loan.loan.emi + loan.schedule[0]!.brokenPeriodInterest!);
    expect(loan.schedule[1]).toMatchObject({ dueOn: '2027-01-01', instalment: loan.loan.emi });

    // Viewed as the member, Next due date steps through his own date, the 1st, month by month.
    store.getState().switchUser(login.id);
    expect(selectNextDueDateForViewer(store.getState())).toBe('2026-12-01');
    store.getState().advanceClock('2026-12-01');
    expect(selectNextDueDateForViewer(store.getState())).toBe('2027-01-01');

    // He pays the first instalment, broken period and all; the society remits; the books stay whole.
    const position = positionOf(store.getState().world, 'loan_900');
    expect(position.totalDueNow).toBe(loan.schedule[0]!.instalment);
    store.getState().switchUser('usr_secretary');
    expect(
      store.getState().dispatch({
        type: 'PAYMENT_RECEIVED', on: '2026-12-01', paymentId: 'pay_900', loanId: 'loan_900', amount: position.totalDueNow,
        mode: 'CASH', receiptNo: 'MET/R/90001', source: 'CASH', electPrepayment: false, recordedBy: 'usr_secretary',
      }),
    ).toEqual({ ok: true });
    const due = remittanceDueFor(store.getState().world, 'trn_90', '2026-12-01');
    // The federation is paid its broken period too, for the same three days.
    expect(due.wholesaleInterest).toBe(rowInterestAt(loan.schedule[0]!, 950));
    expect(due.wholesaleVariance).toBe(0);
    expect(
      store.getState().dispatch({
        type: 'REMITTANCE_RECORDED', on: '2026-12-01', remittanceId: 'rem_900', trancheId: 'trn_90', dueOn: '2026-12-01',
        interestPaid: due.interestDue, principalPaid: due.principalDue, recordedBy: 'usr_secretary',
      }),
    ).toEqual({ ok: true });
    expect(selectInvariantHealth(store.getState().world).ok).toBe(true);
  });
});

describe.each(['A', 'B', 'C'] as const)('the demo on the real date, in scenario %s', (id) => {
  const atSeed = createAppStore();
  const store = createAppStore({ today: '2027-03-10' });
  if (id !== 'A') {
    atSeed.getState().loadScenario(id);
    store.getState().loadScenario(id);
  }
  const world = () => store.getState().world;
  const overdueIds = (w: WorldState) =>
    collectionsQueue(w, 'soc_1').overdue.map((r) => r.loanId).sort();

  it('opens on today, with the books whole and nothing done in the app yet', () => {
    expect(world().clock).toBe('2027-03-10');
    expect(store.getState().userEvents).toHaveLength(0);
    expect(selectInvariantHealth(world()).ok).toBe(true);
    expect(store.getState().seedVersion).toMatch(/@2027-03-10$/);
  });

  it('pays every current member on each due date and remits each month, so only the late stay late', () => {
    expect(overdueIds(world())).toEqual(overdueIds(atSeed.getState().world));
    const tranche = world().tranches.trn_01!;
    expect(tranche.remittances.at(-1)!.dueOn).toBe('2027-02-15');
  });
});

describe('the demo on the seed’s own day', () => {
  it('stays as the seed left it when today is not later', () => {
    const store = createAppStore({ today: '2026-10-01' });
    expect(store.getState().world.clock).toBe('2026-10-29');
  });

  it('only moves the calendar when no instalment falls due before today', () => {
    const store = createAppStore({ today: '2026-10-30' });
    const plain = createAppStore();
    expect(store.getState().world.clock).toBe('2026-10-30');
    expect(store.getState().world.eventCount).toBe(plain.getState().world.eventCount + 1);
  });
});
