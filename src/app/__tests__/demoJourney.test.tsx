import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ACCOUNTS } from '@/domain/ledger';
import { fundingRequests } from '@/domain/origination';
import { memberLoanDetail, remittancePreview } from '@/domain/servicing';
import { balanceOf } from '@/domain/statements';
import { advanceToRemit, applyEvent, journalOf, WorldError, type WorldEvent } from '@/domain/world';
import type { LoanPurpose } from '@/domain/types';
import { fieldVisits, noticesFor } from '@/domain/views';
import { advanceEvent, paymentEvent, remittanceEvent } from '@/store/commands';
import { selectInvariantHealth } from '@/store/selectors';
import { renderApp } from '@/test/renderApp';

/**
 * The real demo, as main.tsx starts it: one society and the federation's own
 * book of direct members, one member in each, nothing on file. The federation
 * member applies to the federation: documents, the field officer's geo-tagged
 * visit, then the federation appraises, approves and pays out from its own
 * funds, with the General Manager and the Assistant Registrar watching, and a
 * UPI payment reaches the federation. The society member applies only to the
 * society.
 */

const DEMO = { demo: { societyId: 'soc_1', members: 2 }, startAs: 'APEX_OFFICER' as const };
const demoBar = () => screen.getByRole('region', { name: 'Demo controls' });
const sidebar = () => screen.getByRole('navigation', { name: 'Main' });
type Ui = ReturnType<typeof renderApp>['user'];
const viewAs = (user: Ui, role: string) => user.selectOptions(within(demoBar()).getByRole('combobox'), role);

/** Closes whatever pop-ups are showing, for the steps that are not about them. */
async function closePopups(user: Ui) {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 30));
    const dialog = screen.queryByRole('dialog');
    if (!dialog) return;
    await user.click(within(dialog).getByRole('button', { name: /^(Close|Later)$/ }));
  }
}

describe('the demo, every rung of the ladder', () => {
  it('takes a federation member from documents to a payout from the federation’s own funds and a UPI payment', async () => {
    const { user, store, router } = renderApp('/', undefined, DEMO);
    const world = () => store.getState().world;
    await waitFor(() => expect(router.state.location.pathname).toBe('/apex'));

    // Three members: two of the society, one of the federation itself.
    expect(world().users.filter((u) => u.role === 'MEMBER').map((u) => u.name)).toEqual(['Veerappan Pandian', 'Vijaya Shanmugam', 'Rajeswari Natarajan']);

    // The federation member applies, with no lender to choose: theirs is the federation.
    await viewAs(user, 'Member');
    act(() => store.getState().switchUser('usr_member_fed'));
    await user.click(within(sidebar()).getByRole('link', { name: 'Apply for a loan' }));
    expect(await screen.findByLabelText('Lender: Tamil Nadu Co-operative Housing Federation')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^The federation/ })).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('Loan type')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Construction Loan · 11.5% a year', 'Mortgage Loan · 11.5% a year']);
    await user.selectOptions(screen.getByLabelText('Loan type'), 'MORTGAGE');
    expect(screen.getByText('A field officer visits you for this loan.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('How much do you need? (₹)'), '150000');
    await user.click(screen.getByRole('button', { name: 'Send application' }));
    expect(await screen.findByText('Attach your latest pay slip to send the application.')).toBeInTheDocument();
    expect(world().applications).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Use sample files' }));
    await user.click(screen.getByRole('button', { name: 'Send application' }));
    expect(await screen.findByRole('region', { name: 'Your application' })).toHaveTextContent('From the federation');
    expect(world().applications[0]).toMatchObject({ societyId: 'soc_fed', memberId: 'mem_fed_001', selfApplied: true });
    expect(world().applications[0]!.documents!.map((d) => d.label)).toEqual(['Pay slip']);

    // The society hears nothing: the federation member is not the society's.
    await viewAs(user, 'Society Secretary');
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(within(sidebar()).getByRole('link', { name: /^Applications/ }));
    expect(await screen.findByRole('heading', { name: 'Applications' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Rajeswari Natarajan' })).not.toBeInTheDocument();

    // The federation cannot appraise before the visit.
    await viewAs(user, 'Apex Officer');
    await closePopups(user);
    await user.click(within(sidebar()).getByRole('link', { name: /^Applications/ }));
    expect(await screen.findByRole('heading', { name: "Direct members' applications" })).toBeInTheDocument();
    await user.click(await screen.findByRole('link', { name: 'Rajeswari Natarajan' }));
    expect(await screen.findByText('Waiting for the field officer to visit the member.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record appraisal' })).not.toBeInTheDocument();

    // The same field officer is told, goes, captures the geo-tag and adds a photo.
    await viewAs(user, 'Field Officer');
    await waitFor(() => expect(router.state.location.pathname).toBe('/visits'));
    const proposal = await screen.findByRole('dialog', { name: 'New loan proposal' });
    expect(proposal).toHaveTextContent('a member of the federation itself');
    await user.click(within(proposal).getByRole('button', { name: 'Start the visit' }));
    await user.click(await screen.findByRole('button', { name: 'Capture location' }));
    expect(await screen.findByText('Demo location')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add a sample photo' }));
    await user.type(screen.getByLabelText('3 · What you saw'), 'House plot as stated');
    await user.click(screen.getByRole('button', { name: 'Complete visit' }));
    await waitFor(() => expect(world().applications[0]!.fieldVisit).toBeDefined());
    expect(world().applications[0]!.fieldVisit).toMatchObject({ officerId: 'usr_officer', locationSource: 'DEMO' });

    // The secretary still hears nothing.
    await viewAs(user, 'Society Secretary');
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // The federation is told, sees the visit, appraises and approves: no batch, no tranche.
    await viewAs(user, 'Apex Officer');
    const visited = await screen.findByRole('dialog', { name: 'Field visit done' });
    await user.click(within(visited).getByRole('button', { name: 'Open the proposal' }));
    expect(await screen.findByRole('region', { name: 'Field visit' })).toHaveTextContent('House plot as stated');
    // The pay slip with the application; the rest on file since she joined.
    expect(screen.getByRole('region', { name: 'Documents' })).toHaveTextContent(/Pay slip.*On file since joining.*Aadhaar card.*PAN card.*Ration card.*Bank passbook.*Income proof.*Passport photo/);
    await user.type(await screen.findByLabelText('Monthly income (₹)'), '80000');
    await user.click(screen.getByRole('button', { name: 'Record appraisal' }));
    const decision = await screen.findByRole('region', { name: 'Decision' });
    await user.click(within(decision).getByRole('button', { name: /^Approve ₹1,50,000$/ }));
    const payout = await screen.findByRole('region', { name: 'Pay out' });
    expect(world().pools).toHaveLength(0);
    expect(fundingRequests(world())).toHaveLength(0);

    // The General Manager and the Assistant Registrar see it and can change nothing.
    for (const role of ['General Manager', 'Assistant Registrar']) {
      await viewAs(user, role);
      expect(await within(sidebar().parentElement!).findByText('Read only')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Pay out' })).not.toBeInTheDocument());
      expect(await screen.findByText(/Waiting for the apex officer to pay it out/)).toBeInTheDocument();
    }

    // The apex officer pays it out from the federation's own funds.
    await viewAs(user, 'Apex Officer');
    await closePopups(user);
    await user.click(within(await screen.findByRole('region', { name: 'Pay out' })).getByRole('button', { name: /^Pay out ₹1,50,000$/ }));
    expect(payout).toBeDefined();
    await waitFor(() => expect(Object.values(world().loans)).toHaveLength(1));
    const loan = Object.values(world().loans)[0]!.loan;
    expect(loan).toMatchObject({ societyId: 'soc_fed', principal: 15_000_000 });
    expect(loan.trancheId).toBeUndefined();
    expect(Object.values(world().tranches)).toHaveLength(0);
    expect(await screen.findByText(/from the federation’s own funds|from the federation's own funds/)).toBeInTheDocument();

    // The member pays by UPI, to the federation: payment successful, a real receipt.
    await viewAs(user, 'Member');
    act(() => store.getState().switchUser('usr_member_fed'));
    await closePopups(user);
    await user.click(await screen.findByRole('button', { name: 'Pay now' }));
    const pay = await screen.findByRole('dialog', { name: 'Make a payment' });
    await user.click(within(pay).getByRole('button', { name: 'Continue' }));
    const upi = await screen.findByRole('dialog', { name: 'Pay by UPI' });
    expect(upi).toHaveTextContent('Tamil Nadu Co-operative Housing Federation');
    await user.click(within(upi).getByRole('button', { name: /^Pay ₹/ }));
    const done = await screen.findByRole('dialog', { name: 'Payment successful' });
    expect(done).toHaveTextContent('UPI reference');
    await user.click(within(done).getByRole('button', { name: 'Done' }));
    const receipt = Object.values(world().loans)[0]!.receipts[0]!;
    expect(receipt).toMatchObject({ mode: 'UPI', recordedBy: 'usr_member_fed' });

    // The federation hears at once, the society does not, and the books hold.
    await viewAs(user, 'Apex Officer');
    const paid = await screen.findByRole('dialog', { name: 'Payment received by UPI' });
    expect(paid).toHaveTextContent('Rajeswari Natarajan paid');
    await closePopups(user);
    await viewAs(user, 'Society Secretary');
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(balanceOf(journalOf(world(), 'soc_fed'), ACCOUNTS.LOANS_RECEIVABLE)).toBe(15_000_000);
    expect(balanceOf(journalOf(world(), 'soc_fed'), ACCOUNTS.FEDERATION_PAYABLE)).toBe(0);
    expect(selectInvariantHealth(world()).ok).toBe(true);
  }, 60_000);

  it('offers the society member no way to apply to the federation', async () => {
    const { user, store } = renderApp('/me/apply', (s) => s.getState().switchUser('usr_member'), DEMO);
    expect(await screen.findByLabelText('Lender: The Chennai Metropolitan Co-operative Housing Society Ltd No.900')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^The federation/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use sample files' }));
    await user.type(screen.getByLabelText('How much do you need? (₹)'), '40000');
    await user.click(screen.getByRole('button', { name: 'Send application' }));
    await waitFor(() => expect(store.getState().world.applications).toHaveLength(1));
    expect(store.getState().world.applications[0]).toMatchObject({ societyId: 'soc_1', memberId: 'mem_001' });
  });

  it('leaves a society’s batch with the secretary until it is submitted', async () => {
    const { store, user } = renderApp('/applications/app_900', (s) => {
      const on = s.getState().world.clock;
      s.getState().dispatchMany([
        { type: 'APPLICATION_SUBMITTED', on, applicationId: 'app_900', memberId: 'mem_001', requestedAmount: 4_000_000, requestedTenureMonths: 24, purpose: 'MORTGAGE', recordedBy: 'usr_member' },
        { type: 'FIELD_VISIT_RECORDED', on, applicationId: 'app_900', lat: 10, lng: 78, accuracyMetres: 12, locationSource: 'DEMO', notes: '', documents: [], recordedBy: 'usr_officer' },
        { type: 'APPLICATION_APPRAISED', on, applicationId: 'app_900', monthlyIncome: 6_000_000, existingObligations: 0, recommendedAmount: 4_000_000, notes: '', recordedBy: 'usr_secretary' },
      ]);
      s.getState().switchUser('usr_secretary');
    }, DEMO);
    await closePopups(user);
    const decision = await screen.findByRole('region', { name: 'Decision' });
    await user.click(within(decision).getByRole('button', { name: /^Approve ₹40,000$/ }));
    await waitFor(() => expect(store.getState().world.applications.at(-1)!.status).toBe('APPROVED'));
    expect(store.getState().world.pools).toHaveLength(0);
    expect(fundingRequests(store.getState().world)).toHaveLength(0);
  });
});

/** The first of the month after next, a date an instalment can fall due. */
const remittancePreviewDate = (on: string) => {
  const d = new Date(`${on}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 1)).toISOString().slice(0, 10);
};

describe('the ladder’s rules, in the reducer', () => {
  const start = (purpose: LoanPurpose = 'MORTGAGE', requestedAmount = 4_000_000, member: 'SOCIETY' | 'FEDERATION' = 'SOCIETY') => {
    const { store } = renderApp('/', undefined, DEMO);
    const on = store.getState().world.clock;
    const apply: WorldEvent = {
      type: 'APPLICATION_SUBMITTED', on, applicationId: 'app_900',
      ...(member === 'FEDERATION' ? { memberId: 'mem_fed_001', recordedBy: 'usr_member_fed' } : { memberId: 'mem_001', recordedBy: 'usr_member' }),
      requestedAmount, requestedTenureMonths: 24, purpose,
    };
    return { store, on, world: applyEvent(store.getState().world, apply) };
  };
  const appraise = (on: string, recordedBy: string): WorldEvent => ({
    type: 'APPLICATION_APPRAISED', on, applicationId: 'app_900', monthlyIncome: 6_000_000,
    existingObligations: 0, recommendedAmount: 4_000_000, notes: '', recordedBy,
  });
  const visit = (on: string, recordedBy: string): WorldEvent => ({
    type: 'FIELD_VISIT_RECORDED', on, applicationId: 'app_900', lat: 10, lng: 78, accuracyMetres: 12,
    locationSource: 'DEMO', notes: '', documents: [], recordedBy,
  });

  it('holds the appraisal until the field officer has visited', () => {
    const { world, on } = start();
    expect(() => applyEvent(world, appraise(on, 'usr_secretary'))).toThrow(/must visit the member/);
    expect(applyEvent(applyEvent(world, visit(on, 'usr_officer')), appraise(on, 'usr_secretary')).applications.at(-1)!.status).toBe('UNDER_APPRAISAL');
  });

  it.each(['JEWEL', 'FD'] as const)('sends a %s loan straight to appraisal, with no visit', (purpose) => {
    const { world, on } = start(purpose);
    expect(applyEvent(world, appraise(on, 'usr_secretary')).applications.at(-1)!.status).toBe('UNDER_APPRAISAL');
    expect(() => applyEvent(world, visit(on, 'usr_officer'))).toThrow(/only construction and mortgage/);
    expect(fieldVisits(world, 'soc_1').due).toHaveLength(0);
    expect(noticesFor(world, 'usr_officer')).toHaveLength(0);
    expect(noticesFor(world, 'usr_secretary').map((n) => n.kind)).toEqual(['PROPOSAL']);
  });

  it.each(['CONSTRUCTION', 'MORTGAGE'] as const)('requires a visit for a %s loan', (purpose) => {
    const { world, on } = start(purpose);
    expect(() => applyEvent(world, appraise(on, 'usr_secretary'))).toThrow(/must visit the member/);
    expect(fieldVisits(world, 'soc_1').due).toHaveLength(1);
    expect(noticesFor(world, 'usr_officer').map((n) => n.kind)).toEqual(['VISIT_DUE']);
    expect(noticesFor(world, 'usr_secretary')).toHaveLength(0);
  });

  it('takes a loan of the full Rs 50,00,000 from application to payout, and no more', () => {
    const MAX = 500_000_000;
    const { world, on } = start('CONSTRUCTION', MAX);
    expect(world.policy.maxTicket).toBe(MAX);
    const steps: WorldEvent[] = [
      visit(on, 'usr_officer'),
      { type: 'APPLICATION_APPRAISED', on, applicationId: 'app_900', monthlyIncome: 800_000_000, existingObligations: 0, recommendedAmount: MAX, notes: '', recordedBy: 'usr_secretary' },
      { type: 'APPLICATION_DECIDED', on, applicationId: 'app_900', outcome: 'APPROVED', sanctionedAmount: MAX, tenureMonths: 24, recordedBy: 'usr_secretary' },
      { type: 'POOL_CREATED', on, poolId: 'pool_90', reference: 'MET/BATCH/TEST/01', applicationIds: ['app_900'], recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'SUBMITTED', recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'UNDER_APEX_REVIEW', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_SANCTIONED', on, trancheId: 'trn_90', poolId: 'pool_90', sanctionRef: 'TNCHF/SAN/TEST/01', sanctionedAmount: MAX, wholesaleRateBps: 950, tenureMonths: 24, remarks: '', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_DRAWN', on, trancheId: 'trn_90', amount: MAX, recordedBy: 'usr_secretary' },
      { type: 'LOAN_DISBURSED', on, loanId: 'loan_900', applicationId: 'app_900', trancheId: 'trn_90', firstDueOn: '2027-01-01', recordedBy: 'usr_secretary' },
    ];
    const paidOut = steps.reduce(applyEvent, world);
    expect(paidOut.loans.loan_900!.loan.principal).toBe(MAX);
    expect(() => start('CONSTRUCTION', MAX + 100)).toThrow(/a loan must be between ₹5,000 and ₹50,00,000/);
  });

  it('gives a federation member\'s application to the federation alone, and the same field officer the visit', () => {
    const { world, on } = start('MORTGAGE', 4_000_000, 'FEDERATION');
    expect(noticesFor(world, 'usr_officer').map((n) => n.kind)).toEqual(['VISIT_DUE']);
    expect(fieldVisits(world, 'soc_1').due.map((r) => r.lender)).toEqual(['FEDERATION']);
    expect(noticesFor(world, 'usr_apex')).toHaveLength(0);
    expect(noticesFor(world, 'usr_secretary')).toHaveLength(0);
    const visited = applyEvent(world, visit(on, 'usr_officer'));
    expect(noticesFor(visited, 'usr_apex').map((n) => n.kind)).toEqual(['VISITED']);
    expect(noticesFor(visited, 'usr_secretary')).toHaveLength(0);
    expect(() => applyEvent(visited, appraise(on, 'usr_secretary'))).toThrow(WorldError);
    expect(() => applyEvent(visited, appraise(on, 'usr_gm'))).toThrow(WorldError);
    expect(applyEvent(visited, appraise(on, 'usr_apex')).applications.at(-1)!.status).toBe('UNDER_APPRAISAL');
  });

  it('lets the federation pay out its own member from its own funds, with no batch or tranche', () => {
    const { world, on } = start('MORTGAGE', 4_000_000, 'FEDERATION');
    const approved = [
      visit(on, 'usr_officer'),
      appraise(on, 'usr_apex'),
      { type: 'APPLICATION_DECIDED', on, applicationId: 'app_900', outcome: 'APPROVED', sanctionedAmount: 4_000_000, tenureMonths: 24, recordedBy: 'usr_apex' } as WorldEvent,
    ].reduce(applyEvent, world);
    const payout = (recordedBy: string, extra: Partial<WorldEvent> = {}): WorldEvent =>
      ({ type: 'LOAN_DISBURSED', on, loanId: 'loan_900', applicationId: 'app_900', firstDueOn: remittancePreviewDate(on), recordedBy, ...extra }) as WorldEvent;
    // Nobody but the federation pays out, and never out of a tranche.
    expect(() => applyEvent(approved, payout('usr_secretary'))).toThrow(WorldError);
    expect(() => applyEvent(approved, payout('usr_gm'))).toThrow(WorldError);
    expect(() => applyEvent(approved, payout('usr_apex', { trancheId: 'trn_01' } as Partial<WorldEvent>))).toThrow(/own funds/);
    // No batch for the federation's own members.
    expect(() =>
      applyEvent(approved, { type: 'POOL_CREATED', on, poolId: 'pool_90', reference: 'X/1', applicationIds: ['app_900'], recordedBy: 'usr_apex' }),
    ).toThrow(WorldError);
    const paid = applyEvent(approved, payout('usr_apex'));
    expect(paid.loans.loan_900!.loan).toMatchObject({ societyId: 'soc_fed', principal: 4_000_000 });
    expect(paid.loans.loan_900!.loan.trancheId).toBeUndefined();
    expect(balanceOf(journalOf(paid, 'soc_fed'), ACCOUNTS.LOANS_RECEIVABLE)).toBe(4_000_000);
    expect(balanceOf(journalOf(paid, 'soc_fed'), ACCOUNTS.CASH)).toBe(1_000_000_000 - 4_000_000);
    // Its member pays it by UPI, and all the interest is the federation's.
    const upi = paymentEvent(paid, { loanId: 'loan_900', amount: 200_000, mode: 'UPI', source: 'CASH', electPrepayment: false }, 'usr_member_fed');
    const repaid = applyEvent(paid, { ...upi, upiRef: '123456789012' } as WorldEvent);
    expect(repaid.loans.loan_900!.receipts[0]!.reconciliation.federation.wholesaleInterestShare).toBe(0);
    expect(noticesFor(repaid, 'usr_apex').map((n) => n.kind)).toContain('PAYMENT');
    expect(noticesFor(repaid, 'usr_secretary')).toHaveLength(0);
  });

  it('keeps the apex officer out of an application addressed to the society', () => {
    const { world, on } = start();
    expect(() => applyEvent(applyEvent(world, visit(on, 'usr_officer')), appraise(on, 'usr_apex'))).toThrow(WorldError);
  });

  it('sends members’ advances to the federation, and the next remittance falls by that much', () => {
    const { store, on, world: applied } = start('MORTGAGE', 4_000_000);
    const state = () => store.getState().world;
    store.getState().dispatch({ type: 'APPLICATION_SUBMITTED', on, applicationId: 'app_900', memberId: 'mem_001', requestedAmount: 4_000_000, requestedTenureMonths: 24, purpose: 'MORTGAGE', recordedBy: 'usr_member' });
    expect(state().applications).toHaveLength(applied.applications.length);
    const loaned = store.getState().dispatchMany([
      visit(on, 'usr_officer'),
      appraise(on, 'usr_secretary'),
      { type: 'APPLICATION_DECIDED', on, applicationId: 'app_900', outcome: 'APPROVED', sanctionedAmount: 4_000_000, tenureMonths: 24, recordedBy: 'usr_secretary' },
      { type: 'POOL_CREATED', on, poolId: 'pool_90', reference: 'MET/BATCH/TEST/01', applicationIds: ['app_900'], recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'SUBMITTED', recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'UNDER_APEX_REVIEW', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_SANCTIONED', on, trancheId: 'trn_90', poolId: 'pool_90', sanctionRef: 'TNCHF/SAN/TEST/01', sanctionedAmount: 4_000_000, wholesaleRateBps: 950, tenureMonths: 24, remarks: '', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_DRAWN', on, trancheId: 'trn_90', amount: 4_000_000, recordedBy: 'usr_secretary' },
      { type: 'LOAN_DISBURSED', on, loanId: 'loan_900', applicationId: 'app_900', trancheId: 'trn_90', firstDueOn: remittancePreviewDate(on), recordedBy: 'usr_secretary' },
    ]);
    expect(loaned).toEqual({ ok: true });

    // A member pays the first instalment, broken period and all, before it falls due.
    const emi = state().loans.loan_900!.schedule[0]!.instalment;
    const pay = paymentEvent(state(), { loanId: 'loan_900', amount: emi, mode: 'UPI', source: 'CASH', electPrepayment: false }, 'usr_member');
    expect(store.getState().dispatch(pay)).toEqual({ ok: true });
    expect(advanceToRemit(state(), 'trn_90')).toBe(emi);
    const first = memberLoanDetail(state(), 'loan_900', 'mem_001').schedule[0]!;
    expect(first).toMatchObject({ status: 'PAID', paid: first.row.instalment, inAdvance: first.row.instalment, unpaid: 0 });

    // No more than is held, and only the secretary.
    const cash = () => balanceOf(journalOf(state(), 'soc_1'), ACCOUNTS.CASH);
    const held = () => balanceOf(journalOf(state(), 'soc_1'), ACCOUNTS.ADVANCE_TO_FEDERATION);
    expect(store.getState().dispatch(advanceEvent(state(), { trancheId: 'trn_90', amount: emi + 1 }, 'usr_secretary')).ok).toBe(false);
    expect(store.getState().dispatch(advanceEvent(state(), { trancheId: 'trn_90', amount: emi }, 'usr_apex')).ok).toBe(false);

    const cashBefore = cash();
    expect(store.getState().dispatch(advanceEvent(state(), { trancheId: 'trn_90', amount: emi }, 'usr_secretary'))).toEqual({ ok: true });
    expect(cash()).toBe(cashBefore - emi);
    expect(held()).toBe(emi);
    expect(advanceToRemit(state(), 'trn_90')).toBe(0);
    expect(memberLoanDetail(state(), 'loan_900', 'mem_001').schedule[0]!.status).toBe('PAID');

    // On the date the society pays only what is left.
    const preview = remittancePreview(state(), 'trn_90')!;
    expect(preview.advancePaid).toBe(emi);
    expect(preview.payNow).toBe(Math.max(0, preview.due.totalDue - emi));
    expect(store.getState().advanceClock(preview.dueOn)).toEqual({ ok: true });
    const due = remittancePreview(state(), 'trn_90')!;
    // The member paid early, so the instalment is simply met on its day.
    const onTheDay = memberLoanDetail(state(), 'loan_900', 'mem_001');
    expect(onTheDay.schedule[0]).toMatchObject({ status: 'PAID', inAdvance: 0, unpaid: 0 });
    expect(onTheDay.dueNow).toBe(0);
    expect(onTheDay.payments).toHaveLength(1);
    expect(due.fromReserves).toBe(0);
    const cashOnTheDay = cash();
    const remit = remittanceEvent(state(), { trancheId: 'trn_90', dueOn: due.dueOn, interestPaid: due.due.interestDue, principalPaid: due.due.principalDue }, 'usr_secretary');
    expect(store.getState().dispatch(remit)).toEqual({ ok: true });
    const fromAdvance = Math.min(emi, due.due.totalDue);
    expect(cash()).toBe(cashOnTheDay - (due.due.totalDue - fromAdvance));
    expect(held()).toBe(emi - fromAdvance);
    expect(state().tranches.trn_90!.advancePaid).toBe(emi - fromAdvance);
    expect(advanceToRemit(state(), 'trn_90')).toBe(0);
    expect(selectInvariantHealth(state()).ok).toBe(true);
  });

  it('carries the largest, longest loan from application to the first remittance', () => {
    const { store, on } = start();
    const state = () => store.getState().world;
    const amount = 500_000_000;
    const events: WorldEvent[] = [
      { type: 'APPLICATION_SUBMITTED', on, applicationId: 'app_900', memberId: 'mem_001', requestedAmount: amount, requestedTenureMonths: 180, purpose: 'CONSTRUCTION', recordedBy: 'usr_member' },
      visit(on, 'usr_officer'),
      appraise(on, 'usr_secretary'),
      { type: 'APPLICATION_DECIDED', on, applicationId: 'app_900', outcome: 'APPROVED', sanctionedAmount: amount, tenureMonths: 180, recordedBy: 'usr_secretary' },
      { type: 'POOL_CREATED', on, poolId: 'pool_90', reference: 'MET/BATCH/TEST/01', applicationIds: ['app_900'], recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'SUBMITTED', recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'UNDER_APEX_REVIEW', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_SANCTIONED', on, trancheId: 'trn_90', poolId: 'pool_90', sanctionRef: 'TNCHF/SAN/TEST/01', sanctionedAmount: amount, wholesaleRateBps: 950, tenureMonths: 180, remarks: '', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_DRAWN', on, trancheId: 'trn_90', amount, recordedBy: 'usr_secretary' },
      { type: 'LOAN_DISBURSED', on, loanId: 'loan_900', applicationId: 'app_900', trancheId: 'trn_90', firstDueOn: remittancePreviewDate(on), recordedBy: 'usr_secretary' },
    ];
    expect(store.getState().dispatchMany(events)).toEqual({ ok: true });

    const schedule = state().loans.loan_900!.schedule;
    expect(schedule).toHaveLength(180);
    expect(schedule.at(-1)!.closing).toBe(0);
    expect(schedule[1]!.instalment % 100).toBe(0);

    const first = schedule[0]!.instalment;
    store.getState().dispatch(paymentEvent(state(), { loanId: 'loan_900', amount: first, mode: 'UPI', source: 'CASH', electPrepayment: false }, 'usr_member'));
    const dueOn = remittancePreview(state(), 'trn_90')!.dueOn;
    expect(store.getState().advanceClock(dueOn)).toEqual({ ok: true });
    const due = remittancePreview(state(), 'trn_90')!.due;
    expect(store.getState().dispatch(remittanceEvent(state(), { trancheId: 'trn_90', dueOn, interestPaid: due.interestDue, principalPaid: due.principalDue }, 'usr_secretary'))).toEqual({ ok: true });
    expect(selectInvariantHealth(state()).ok).toBe(true);
  });

  it('never lets the same advance go to the federation twice', () => {
    const { store, on } = start();
    const state = () => store.getState().world;
    const events: WorldEvent[] = [
      { type: 'APPLICATION_SUBMITTED', on, applicationId: 'app_900', memberId: 'mem_001', requestedAmount: 4_000_000, requestedTenureMonths: 24, purpose: 'MORTGAGE', recordedBy: 'usr_member' },
      visit(on, 'usr_officer'),
      appraise(on, 'usr_secretary'),
      { type: 'APPLICATION_DECIDED', on, applicationId: 'app_900', outcome: 'APPROVED', sanctionedAmount: 4_000_000, tenureMonths: 24, recordedBy: 'usr_secretary' },
      { type: 'POOL_CREATED', on, poolId: 'pool_90', reference: 'MET/BATCH/TEST/01', applicationIds: ['app_900'], recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'SUBMITTED', recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'UNDER_APEX_REVIEW', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_SANCTIONED', on, trancheId: 'trn_90', poolId: 'pool_90', sanctionRef: 'TNCHF/SAN/TEST/01', sanctionedAmount: 4_000_000, wholesaleRateBps: 950, tenureMonths: 24, remarks: '', recordedBy: 'usr_apex' },
      { type: 'TRANCHE_DRAWN', on, trancheId: 'trn_90', amount: 4_000_000, recordedBy: 'usr_secretary' },
      { type: 'LOAN_DISBURSED', on, loanId: 'loan_900', applicationId: 'app_900', trancheId: 'trn_90', firstDueOn: remittancePreviewDate(on), recordedBy: 'usr_secretary' },
    ];
    expect(store.getState().dispatchMany(events)).toEqual({ ok: true });
    const paying = state().loans.loan_900!.schedule[0]!.instalment;
    store.getState().dispatch(paymentEvent(state(), { loanId: 'loan_900', amount: paying, mode: 'UPI', source: 'CASH', electPrepayment: false }, 'usr_member'));
    store.getState().dispatch(advanceEvent(state(), { trancheId: 'trn_90', amount: paying }, 'usr_secretary'));

    // Even with the advance not yet applied, and the remittance using it up.
    const dueOn = remittancePreview(state(), 'trn_90')!.dueOn;
    store.getState().dispatch({ type: 'CLOCK_ADVANCED', to: dueOn });
    const due = remittancePreview(state(), 'trn_90')!.due;
    store.getState().dispatch(remittanceEvent(state(), { trancheId: 'trn_90', dueOn, interestPaid: due.interestDue, principalPaid: due.principalDue }, 'usr_secretary'));
    expect(advanceToRemit(state(), 'trn_90')).toBe(0);
    expect(store.getState().dispatch(advanceEvent(state(), { trancheId: 'trn_90', amount: 100 }, 'usr_secretary')).ok).toBe(false);
    expect(selectInvariantHealth(state()).ok).toBe(true);
  });

  it('lets only the apex officer sanction, at any amount', () => {
    const { world, on } = start('MORTGAGE', 4_000_000);
    const ready = ([
      visit(on, 'usr_officer'),
      appraise(on, 'usr_secretary'),
      { type: 'APPLICATION_DECIDED', on, applicationId: 'app_900', outcome: 'APPROVED', sanctionedAmount: 4_000_000, tenureMonths: 24, recordedBy: 'usr_secretary' },
      { type: 'POOL_CREATED', on, poolId: 'pool_90', reference: 'MET/BATCH/TEST/01', applicationIds: ['app_900'], recordedBy: 'usr_secretary' },
      { type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'SUBMITTED', recordedBy: 'usr_secretary' },
    ] as WorldEvent[]).reduce(applyEvent, world);
    const review = (recordedBy: string): WorldEvent => ({ type: 'POOL_STATUS_CHANGED', on, poolId: 'pool_90', to: 'UNDER_APEX_REVIEW', recordedBy });
    expect(() => applyEvent(ready, review('usr_gm'))).toThrow(/cannot review a batch/);
    expect(() => applyEvent(ready, review('usr_registrar'))).toThrow(WorldError);
    const reviewing = applyEvent(ready, review('usr_apex'));
    const sanction = (recordedBy: string): WorldEvent => ({ type: 'TRANCHE_SANCTIONED', on, trancheId: 'trn_90', poolId: 'pool_90', sanctionRef: 'TNCHF/SAN/TEST/01', sanctionedAmount: 4_000_000, wholesaleRateBps: 950, tenureMonths: 24, remarks: '', recordedBy });
    expect(() => applyEvent(reviewing, sanction('usr_gm'))).toThrow(/cannot review a batch/);
    expect(applyEvent(reviewing, sanction('usr_apex')).tranches.trn_90).toBeDefined();
    // Nobody at the federation gets a pop-up for what they just did.
    expect(noticesFor(applyEvent(reviewing, sanction('usr_apex')), 'usr_apex')).toHaveLength(0);
    expect(noticesFor(applyEvent(reviewing, sanction('usr_apex')), 'usr_gm')).toHaveLength(0);
  });

  it('keeps the field officer to the visit, and the visit to the field officer', () => {
    const { world, on } = start();
    const visited = applyEvent(world, visit(on, 'usr_officer'));
    expect(() => applyEvent(visited, appraise(on, 'usr_officer'))).toThrow(/visits members in the field/);
    expect(() => applyEvent(world, visit(on, 'usr_secretary'))).toThrow(WorldError);
    expect(() => applyEvent(visited, visit(on, 'usr_officer'))).toThrow(/already been visited/);
  });
});
