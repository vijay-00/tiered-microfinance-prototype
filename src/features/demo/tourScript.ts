import { compareISO } from '@/domain/dates';
import { directPayoutPlan, disbursementPlan } from '@/domain/origination';
import { KYC_DOCUMENTS, LOAN_DOCUMENTS, type AttachedDocument, type ID, type ISODate } from '@/domain/types';
import type { Notice } from '@/domain/views';
import { nextRemittanceDate, positionOf, remittanceDueFor, type WorldEvent, type WorldState } from '@/domain/world';
import { demoLocation } from '@/lib/geo';
import type { AppStore } from '@/store/appStore';
import {
  appraisalEvent,
  applicationEvent,
  decisionEvent,
  directDisburseEvent,
  drawAndDisburseEvents,
  fieldVisitEvent,
  admitEvent,
  joinRequestEvent,
  paymentEvent,
  remittanceEvent,
  sanctionEvent,
  savePoolEvents,
} from '@/store/commands';
import { FEDERATION_BOOK_ID } from '@/data/seed';

/**
 * The automatic tour, for a presenter in front of a room. It plays by itself:
 * each scene opens the right person's screen, explains it in a sentence or
 * two, then does that person's part itself, so the room sees the result.
 * Paced for an audience that likes time to read; the presenter can pause,
 * go back or skip at any moment.
 *
 * It tells two stories, each a full circle up and down the ladder: a society
 * member's loan (member, field officer, society, federation, and the money
 * back down and the repayment back up), then a federation member's loan, where
 * the federation is the member's society and lends its own funds.
 */

/** A rung of the ladder, lit on the map as the story passes it. */
export type Rung = 'MEMBER' | 'FIELD' | 'SOCIETY' | 'FEDERATION';

export type Chapter = 'map' | 'society' | 'federation' | 'end';

/** What the tour has made so far, so later scenes can open it. */
export interface TourIds {
  /** Who asked to join, and their login: the society's new member, then the federation's. */
  societyJoin?: ID;
  societyJoiner?: ID;
  federationJoin?: ID;
  federationJoiner?: ID;
  societyApplication?: ID;
  pool?: ID;
  tranche?: ID;
  societyLoan?: ID;
  federationApplication?: ID;
  federationLoan?: ID;
}

/**
 * A part of the screen to light up, with what to say about it. `find` looks
 * for it on the page as it is now, and is tried again until the page has
 * loaded; nothing is lit if it never appears.
 */
export interface Spot {
  readonly find: () => Element | null | undefined;
  readonly say: string;
}

export interface TourScene {
  readonly chapter: Chapter;
  readonly title: string;
  readonly caption: string;
  /** Where the story is on the ladder, and which way it is moving. */
  readonly rung?: Rung;
  readonly direction?: 'up' | 'down';
  /** The person whose screen this is. */
  readonly userId?: ID;
  /**
   * The person whose screen it is once they have acted, when the act made
   * them: someone asking to join has a login only from then on.
   */
  readonly userAfter?: (ids: TourIds) => ID | undefined;
  /** The screen before the person acts. */
  readonly path: (ids: TourIds) => string;
  /** What the person does, in words, shown while the app does it. */
  readonly doing?: string;
  /** Does the person's part: returns any new ids, or throws to stop the tour. */
  readonly act?: (store: AppStore, ids: TourIds) => Partial<TourIds> | void;
  /** The screen after the person acts. */
  readonly after?: (ids: TourIds) => string;
  /** Show for longer than an ordinary scene. */
  readonly long?: true;
  /**
   * The person gets a message when they log in: shown first, as the app shows
   * it, with this said about it, before the screen and the action.
   */
  readonly message?: string;
  /** Which of the person's messages it is about: older ones are not this scene's story. */
  readonly messageKinds?: ReadonlyArray<Notice['kind']>;
  /** What to light up before the person acts, and after. */
  readonly spot?: Spot;
  readonly spotAfter?: Spot;
}

// Finding things on the page, for the spotlight. Run in the browser only.
const page = (): ParentNode => document.getElementById('main') ?? document.body;
const region = (name: string) => () => page().querySelector(`[aria-label="${name}"]`);
const regionStarting = (prefix: string) => () => page().querySelector(`[aria-label^="${prefix}"]`);
/** A button or link whose words include these. */
const button = (words: string) => () =>
  [...page().querySelectorAll('button, a')].find((el) => el.textContent?.replace(/\s+/g, ' ').includes(words));
/** The card or section holding these words. */
const cardWith = (words: string) => () => {
  const all = [...page().querySelectorAll('span, p, b, dt, h1, h2, h3, div')].filter((el) => el.textContent?.includes(words));
  const smallest = all.sort((a, b) => (a.textContent?.length ?? 0) - (b.textContent?.length ?? 0))[0];
  return smallest?.closest('section, [role=region], .ui-card, .g-card') ?? smallest;
};
/** The first row of the table whose caption says this. */
const firstRow = (caption: string) => () =>
  [...page().querySelectorAll('table')].find((t) => t.querySelector('caption')?.textContent?.includes(caption))?.querySelector('tbody tr');
const either =
  (...finders: Array<() => Element | null | undefined>) =>
  () =>
    finders.map((f) => f()).find(Boolean);

/** Seconds a scene stays up at each speed, before a long scene's extra half. */
export const SPEEDS = [
  { id: 'slow', label: 'Slow', seconds: 30 },
  { id: 'normal', label: 'Normal', seconds: 20 },
  { id: 'faster', label: 'Faster', seconds: 12 },
] as const;
export type SpeedId = (typeof SPEEDS)[number]['id'];

/** The share of a scene shown before the person acts, so the room sees the screen first. */
export const ACT_AT = 0.4;
/** With a message first: the message until this share of the scene, the person acts at ACT_AFTER_MESSAGE. */
export const MESSAGE_UNTIL = 0.25;
export const ACT_AFTER_MESSAGE = 0.5;

/** When in the scene the person acts. */
export function actAt(scene: TourScene): number {
  return scene.message ? ACT_AFTER_MESSAGE : ACT_AT;
}

const SOCIETY_MEMBER = { userId: 'usr_member', memberId: 'mem_001' };
const FEDERATION_MEMBER = { userId: 'usr_member_fed', memberId: 'mem_fed_001' };
const SECRETARY = 'usr_secretary';
const FIELD_OFFICER = 'usr_officer';
const APEX = 'usr_apex';

const asFiles = (labels: readonly string[]): AttachedDocument[] =>
  labels.map((label) => ({ label, fileName: `${label.toLowerCase().replace(/ /g, '-')}.pdf`, size: 240_000 }));
/** A member's pay slip, with each application: the rest is on file from joining. */
const DOCUMENTS = asFiles(LOAN_DOCUMENTS);
/** Aadhaar, PAN, ration card, passbook, income proof and photo, once, on asking to join. */
const KYC = asFiles(KYC_DOCUMENTS);

function dispatch(store: AppStore, events: WorldEvent[]): void {
  const result = store.getState().dispatchMany(events, { quiet: true });
  if (!result.ok) throw new Error(result.error);
}

const world = (store: AppStore): WorldState => store.getState().world;

function visit(store: AppStore, applicationId: ID): void {
  const w = world(store);
  const application = w.applications.find((a) => a.id === applicationId)!;
  const member = w.members.find((m) => m.id === application.memberId)!;
  dispatch(store, [
    fieldVisitEvent(
      w,
      {
        applicationId,
        ...demoLocation(member.village),
        locationSource: 'DEMO',
        notes: 'Met the member at home. The site and the documents are as stated.',
        documents: [{ label: 'Visit photo', fileName: 'visit-photo.jpg', size: 310_000 }],
      },
      FIELD_OFFICER,
    ),
  ]);
}

function appraiseAndApprove(store: AppStore, applicationId: ID, by: ID, monthlyIncome: number): void {
  const application = world(store).applications.find((a) => a.id === applicationId)!;
  dispatch(store, [
    appraisalEvent(
      world(store),
      {
        applicationId,
        monthlyIncome,
        existingObligations: 0,
        recommendedAmount: application.requestedAmount,
        notes: 'Income checked against the passbook. Repayments sit well within the cap.',
      },
      by,
    ),
  ]);
  dispatch(store, [
    decisionEvent(
      world(store),
      { applicationId, outcome: 'APPROVED', sanctionedAmount: application.requestedAmount, tenureMonths: application.requestedTenureMonths },
      by,
    ),
  ]);
}

/** Someone new asks to join, with a name and a phone number, and is logged in as themselves. */
function askToJoin(store: AppStore, input: { name: string; phone: string; societyId: ID }): { requestId: ID; userId: ID } {
  const { event, requestId, userId } = joinRequestEvent(world(store), { ...input, documents: KYC });
  dispatch(store, [event]);
  store.getState().switchUser(userId);
  return { requestId, userId };
}

function admit(store: AppStore, requestId: ID, by: ID, register: { village: string; occupation: string }): void {
  dispatch(store, [admitEvent(world(store), { requestId, ...register, shareCapital: 100_000 }, by).event]);
}

/** The clock on to the loan's first due date, and the member pays that instalment by UPI. */
function payFirstInstalment(store: AppStore, loanId: ID, member: { userId: ID }): void {
  const due: ISODate = world(store).loans[loanId]!.loan.firstDueOn;
  if (compareISO(due, world(store).clock) > 0) {
    const moved = store.getState().advanceClock(due);
    if (!moved.ok) throw new Error(moved.error);
  }
  const amount = positionOf(world(store), loanId).totalDueNow;
  if (amount <= 0) return;
  const upiRef = String(400_000_000_000 + Math.floor(Math.random() * 99_999_999_999));
  dispatch(store, [paymentEvent(world(store), { loanId, amount, mode: 'UPI', source: 'CASH', electPrepayment: false, upiRef }, member.userId)]);
}

export const TOUR: readonly TourScene[] = [
  {
    chapter: 'map',
    title: 'The tour map',
    caption:
      'This is how a loan moves. On the left, a member of a society: the request goes up from the member to the field officer, the society and the federation, then the money comes back down. On the right, a member of the federation itself: the federation acts as their society.',
    path: () => '/apex',
    long: true,
  },

  // A new member joins the society first; then a member's loan goes up the ladder, down, and back up again.
  {
    chapter: 'society',
    rung: 'MEMBER',
    direction: 'up',
    title: 'A new member asks to join',
    spot: { find: region('Join form'), say: 'Murugan gives his name and mobile number, attaches his documents, and picks The Chennai Metropolitan Co-operative Housing Society Ltd No.900' },
    spotAfter: { find: region('Your request to join'), say: 'Sent. He is logged in at once, and sees that the Society Secretary has his request' },
    caption:
      'Murugan Arumugam wants to join The Chennai Metropolitan Co-operative Housing Society Ltd No.900. On the sign-up screen he gives his name and mobile number, attaches his Aadhaar, PAN, ration card, bank passbook, income proof and photo, and picks the society. He gives these once: the society keeps them for every loan after. He gets a login straight away, so he can follow his request.',
    path: () => '/join',
    doing: 'Murugan asks to join the society',
    act: (store) => {
      const { requestId, userId } = askToJoin(store, { name: 'Murugan Arumugam', phone: '+91 98421 36570', societyId: 'soc_1' });
      return { societyJoin: requestId, societyJoiner: userId };
    },
    userAfter: (ids) => ids.societyJoiner,
    after: () => '/me',
  },
  {
    chapter: 'society',
    rung: 'SOCIETY',
    direction: 'up',
    title: 'The society admits the new member',
    message: 'When Society Secretary Meenakshi logs in, this message tells her Murugan asks to join',
    messageKinds: ['JOIN_REQUEST'],
    spot: { find: region('Waiting to join'), say: 'Society Secretary Meenakshi checks who Murugan is, then approves him' },
    spotAfter: { find: firstRow('Members of the society'), say: 'Murugan is on the register with his membership number. He can now apply for a loan, like every member' },
    caption:
      'Society Secretary Meenakshi Sundaram, the head of the society, sees Murugan’s request on the Members screen. She checks his documents, completes the register with his village and occupation, and approves him. He gets his membership number, and the rest works as for every member.',
    userId: SECRETARY,
    path: () => '/members',
    doing: 'Society Secretary Meenakshi approves Murugan',
    act: (store, ids) => admit(store, ids.societyJoin!, SECRETARY, { village: 'Ambattur', occupation: 'Vegetable vendor' }),
    after: () => '/members',
  },
  {
    chapter: 'society',
    rung: 'MEMBER',
    direction: 'up',
    title: 'A society member applies',
    spot: { find: region('Application form'), say: 'Society member Veerappan fills in the amount and loan type, sees his instalment, and attaches his pay slip' },
    spotAfter: { find: region('Your application'), say: 'Sent to his society. He can follow every step from here, from the visit to the payout' },
    caption:
      'This is Society member Veerappan Pandian, of The Chennai Metropolitan Co-operative Housing Society Ltd No.900, on his own phone. He asks for ₹3,00,000 to repair his house over 5 years. As he types, the app shows his monthly instalment. His other documents are on file from when he joined, so he attaches only his latest pay slip, and sends it to his society.',
    userId: SOCIETY_MEMBER.userId,
    path: () => '/me/apply',
    doing: 'Society member Veerappan sends his application',
    act: (store) => {
      const event = applicationEvent(
        world(store),
        { memberId: SOCIETY_MEMBER.memberId, requestedAmount: 30_000_000, requestedTenureMonths: 60, purpose: 'MORTGAGE', documents: DOCUMENTS },
        SOCIETY_MEMBER.userId,
      );
      dispatch(store, [event]);
      return { societyApplication: event.type === 'APPLICATION_SUBMITTED' ? event.applicationId : undefined };
    },
    after: () => '/me',
  },
  {
    chapter: 'society',
    rung: 'FIELD',
    direction: 'up',
    title: 'The field officer visits',
    message: 'When Field Officer Karthik logs in, this message pops up: a new loan proposal from Society member Veerappan, ready to visit',
    messageKinds: ['VISIT_DUE'],
    long: true,
    spot: { find: button('Start visit'), say: 'Field Officer Karthik’s list of members to visit. He opens Society member Veerappan’s visit from here' },
    spotAfter: { find: region('Visited'), say: 'Visit done: the location, photo and notes are saved and sent on to the society' },
    caption:
      'This is Field Officer Karthik Rajan. His list shows every member waiting for a visit. He goes to Society member Veerappan’s house, the app records the exact location, he adds a photo and notes, and the visit report goes to the society for its decision.',
    userId: FIELD_OFFICER,
    path: () => '/visits',
    doing: 'Field Officer Karthik records the visit',
    act: (store, ids) => visit(store, ids.societyApplication!),
    after: () => '/visits',
  },
  {
    chapter: 'society',
    rung: 'SOCIETY',
    direction: 'up',
    title: 'The society checks and approves',
    message: 'When Society Secretary Meenakshi logs in, this message tells her Field Officer Karthik’s visit is done',
    messageKinds: ['VISITED'],
    long: true,
    spot: { find: either(region('Appraisal'), region('Field visit')), say: 'Society Secretary Meenakshi enters Society member Veerappan’s income here. The app checks the repayment is within the safe limit' },
    spotAfter: { find: region('Decision'), say: 'Approved by the society: ₹3,00,000 over 5 years at 11.5%' },
    caption:
      'This is Society Secretary Meenakshi Sundaram, of Metro Society society. She sees Society member Veerappan’s documents and Field Officer Karthik’s visit, with its location on the map. She enters his monthly income, the app checks the instalment is affordable, and she approves the loan.',
    userId: SECRETARY,
    path: (ids) => `/applications/${ids.societyApplication}`,
    doing: 'Society Secretary Meenakshi appraises and approves',
    act: (store, ids) => appraiseAndApprove(store, ids.societyApplication!, SECRETARY, 4_500_000),
    after: (ids) => `/applications/${ids.societyApplication}`,
  },
  {
    chapter: 'society',
    rung: 'SOCIETY',
    direction: 'up',
    title: 'The society asks the federation for funds',
    spot: { find: either(button('Start a batch'), button('New batch')), say: 'Approved loans wait here. Society Secretary Meenakshi puts Society member Veerappan’s loan into a batch' },
    spotAfter: { find: either(region('Federation decision'), region('History')), say: 'The batch is sent to the federation and waits for its decision' },
    caption:
      'The society lends money it borrows from the federation. So Society Secretary Meenakshi puts approved loans into a batch, one member or many together, and sends the batch up to the federation, asking for the funds.',
    userId: SECRETARY,
    path: () => '/pools',
    doing: 'Society Secretary Meenakshi sends the batch to the federation',
    act: (store, ids) => {
      const { poolId, events } = savePoolEvents(world(store), { societyId: 'soc_1', applicationIds: [ids.societyApplication!] }, SECRETARY, true);
      dispatch(store, events);
      return { pool: poolId };
    },
    after: (ids) => `/pools/${ids.pool}`,
  },
  {
    chapter: 'society',
    rung: 'FEDERATION',
    direction: 'up',
    title: 'The federation sanctions',
    spot: { find: either(button('Begin review'), region('Terms')), say: 'Apex Officer Dr. Sudha opens Metro Society’s request to review it and sanction the funds' },
    spotAfter: { find: either(region('Decision'), region('The request')), say: 'Sanctioned. The money can now go down the ladder to the society' },
    caption:
      'This is Apex Officer Dr. Sudha Ramanathan, credit manager at TNCHF federation, the top of the ladder. Her list shows the batches societies have sent. She checks Metro Society’s repayment record, then sanctions the funds at the federation’s 9.5% rate.',
    userId: APEX,
    path: (ids) => `/apex/requests/${ids.pool}`,
    doing: 'Apex Officer Dr. Sudha sanctions the funds',
    act: (store, ids) => {
      const w = world(store);
      const pool = w.pools.find((p) => p.id === ids.pool)!;
      dispatch(store, [{ type: 'POOL_STATUS_CHANGED', on: w.clock, poolId: pool.id, to: 'UNDER_APEX_REVIEW', recordedBy: APEX }]);
      const event = sanctionEvent(
        world(store),
        {
          poolId: pool.id,
          sanctionedAmount: pool.requestedAmount,
          wholesaleRateBps: w.policy.wholesaleRateBps,
          tenureMonths: pool.requestedTenureMonths,
          remarks: 'Sanctioned in full. The society’s record is good.',
        },
        APEX,
      );
      dispatch(store, [event]);
      return { tranche: event.type === 'TRANCHE_SANCTIONED' ? event.trancheId : undefined };
    },
    after: (ids) => `/apex/requests/${ids.pool}`,
  },
  {
    chapter: 'society',
    rung: 'SOCIETY',
    direction: 'down',
    title: 'The money comes down: the society pays out',
    message: 'Back at the society, Society Secretary Meenakshi gets this message: the federation has sanctioned the batch',
    messageKinds: ['POOL_SANCTIONED'],
    long: true,
    spot: { find: either(region('Awaiting disbursement'), region('To date')), say: 'Society Secretary Meenakshi draws the funds and pays Society member Veerappan from here' },
    spotAfter: { find: region('Position'), say: 'Society member Veerappan’s loan has begun: the amount, what he owes and his monthly instalment' },
    caption:
      'Now the money comes down the ladder. Society Secretary Meenakshi draws the federation’s funds into the society and pays Society member Veerappan. His loan starts, with an instalment due on the 1st of every month.',
    userId: SECRETARY,
    path: (ids) => `/tranches/${ids.tranche}`,
    doing: 'Society Secretary Meenakshi pays out the loan',
    act: (store, ids) => {
      const plan = disbursementPlan(world(store), ids.tranche!);
      const { loanIds, events } = drawAndDisburseEvents(
        world(store),
        { trancheId: ids.tranche!, applicationIds: [ids.societyApplication!], firstDueOn: plan.suggestedFirstDueOn },
        SECRETARY,
      );
      dispatch(store, events);
      return { societyLoan: loanIds[0] };
    },
    after: (ids) => `/loans/${ids.societyLoan}`,
  },
  {
    chapter: 'society',
    rung: 'MEMBER',
    direction: 'down',
    title: 'Veerappan has his money',
    message: 'When Society member Veerappan opens the app, messages tell him his loan is approved and the money is paid',
    messageKinds: ['APPROVED', 'PAID_OUT'],
    long: true,
    spot: { find: regionStarting('Loan of'), say: 'Society member Veerappan’s loan: what he owes, his instalment and the next due date' },
    caption:
      'Back with Society member Veerappan. His screen shows his loan, what he still owes and when the next instalment is due. He never sees the federation’s rate: that is between the society and the federation.',
    userId: SOCIETY_MEMBER.userId,
    path: () => '/me',
  },
  {
    chapter: 'society',
    rung: 'MEMBER',
    direction: 'up',
    title: 'He repays from his phone',
    spot: { find: button('Pay now'), say: 'Society member Veerappan taps Pay now and pays by UPI' },
    spotAfter: { find: either(firstRow('Your repayment schedule'), firstRow('schedule')), say: 'Paid. His first instalment is marked paid in his schedule' },
    caption:
      'A month later his first instalment falls due. Society member Veerappan taps Pay now, pays by UPI from his phone, and gets a receipt with a UPI reference straight away. The money goes to his society.',
    userId: SOCIETY_MEMBER.userId,
    path: () => '/me',
    doing: 'A month later, Society member Veerappan pays by UPI',
    act: (store, ids) => payFirstInstalment(store, ids.societyLoan!, SOCIETY_MEMBER),
    after: (ids) => `/me/loans/${ids.societyLoan}`,
  },
  {
    chapter: 'society',
    rung: 'SOCIETY',
    direction: 'up',
    title: 'The society sees the payment',
    message: 'Society Secretary Meenakshi gets this message the moment Society member Veerappan pays by UPI',
    messageKinds: ['PAYMENT'],
    long: true,
    spot: { find: either(cardWith('Net interest income, this month'), cardWith('Cash and bank')), say: 'The society’s share of Society member Veerappan’s payment, already counted' },
    caption:
      'At the society, Society Secretary Meenakshi does not wait for paperwork. The payment is already on her dashboard, and the app has worked out the society’s own share, its margin, for her.',
    userId: SECRETARY,
    path: () => '/dashboard',
  },
  {
    chapter: 'society',
    rung: 'FEDERATION',
    direction: 'up',
    title: 'The society repays the federation',
    spot: { find: region('Next remittance'), say: 'What the society owes the federation this month, worked out by the app' },
    spotAfter: { find: either(cardWith('Remittance'), region('To date')), say: 'Paid to the federation, on the day and in full' },
    caption:
      'The society now passes the money up to the federation: the federation’s 9.5% interest and the principal Society member Veerappan repaid. The society keeps the 2% difference to run itself.',
    userId: SECRETARY,
    path: (ids) => `/tranches/${ids.tranche}`,
    doing: 'Society Secretary Meenakshi remits to the federation',
    act: (store, ids) => {
      const w0 = world(store);
      const dueOn = nextRemittanceDate(w0, ids.tranche!);
      if (!dueOn) return;
      if (compareISO(dueOn, w0.clock) > 0) {
        const moved = store.getState().advanceClock(dueOn);
        if (!moved.ok) throw new Error(moved.error);
      }
      const due = remittanceDueFor(world(store), ids.tranche!, dueOn);
      dispatch(store, [
        remittanceEvent(world(store), { trancheId: ids.tranche!, dueOn, interestPaid: due.interestDue, principalPaid: due.principalDue }, SECRETARY),
      ]);
    },
    after: (ids) => `/tranches/${ids.tranche}`,
  },
  {
    chapter: 'society',
    rung: 'FEDERATION',
    title: 'A full circle',
    spot: { find: either(region('Remittances'), region('Owed to the federation')), say: 'Metro Society’s payment to the federation, received on time' },
    caption:
      'At the federation, Apex Officer Dr. Sudha sees Metro Society’s payment arrive, on time and in full. The request went up the ladder, the money came down, and the repayment came back up: a full circle.',
    userId: APEX,
    path: () => '/apex/societies/soc_1',
    long: true,
  },

  // A federation member's loan: the federation is the member's society.
  {
    chapter: 'map',
    title: 'The tour map: the federation’s own member',
    caption:
      'Now a different member. Some members belong to the federation itself. For them the federation acts as their society: it decides, pays from its own funds and collects. There is no society and no batch in between.',
    path: () => '/apex',
    long: true,
  },
  {
    chapter: 'federation',
    rung: 'MEMBER',
    direction: 'up',
    title: 'A new member asks to join the federation',
    spot: { find: region('Join form'), say: 'Lakshmi gives her name and mobile number, attaches her documents, and picks the federation itself' },
    spotAfter: { find: region('Your request to join'), say: 'Sent to the federation. The Apex Officer decides, as a society’s secretary would' },
    caption:
      'Lakshmi Ramasamy wants to borrow from the federation directly, with no society in between. On the same sign-up screen she gives her name and mobile number, attaches her Aadhaar, PAN, ration card, bank passbook, income proof and photo, and picks the federation.',
    path: () => '/join',
    doing: 'Lakshmi asks to join the federation',
    act: (store) => {
      const { requestId, userId } = askToJoin(store, { name: 'Lakshmi Ramasamy', phone: '+91 94862 51730', societyId: FEDERATION_BOOK_ID });
      return { federationJoin: requestId, federationJoiner: userId };
    },
    userAfter: (ids) => ids.federationJoiner,
    after: () => '/me',
  },
  {
    chapter: 'federation',
    rung: 'FEDERATION',
    direction: 'up',
    title: 'The federation admits the new member',
    message: 'When Apex Officer Dr. Sudha logs in, this message tells her Lakshmi asks to join the federation',
    messageKinds: ['JOIN_REQUEST'],
    spot: { find: region('Waiting to join'), say: 'For its own members the federation is the head: Apex Officer Dr. Sudha approves Lakshmi' },
    spotAfter: { find: firstRow('Members of the society'), say: 'Lakshmi is now a direct member of the federation, with her own membership number' },
    caption:
      'For the federation’s own members, Apex Officer Dr. Sudha does what a society’s secretary does. She completes the register and approves Lakshmi, who becomes a direct member of the federation.',
    userId: APEX,
    path: () => '/members',
    doing: 'Apex Officer Dr. Sudha approves Lakshmi',
    act: (store, ids) => admit(store, ids.federationJoin!, APEX, { village: 'Tiruchirappalli', occupation: 'Tailor' }),
    after: () => '/members',
  },
  {
    chapter: 'federation',
    rung: 'MEMBER',
    direction: 'up',
    title: 'A federation member applies',
    spot: { find: region('Application form'), say: 'Federation member Rajeswari applies. Her lender is already fixed: the federation' },
    spotAfter: { find: region('Your application'), say: 'Sent to the federation. No society, no batch' },
    caption:
      'This is Federation member Rajeswari Natarajan, a member of the federation itself. She asks for ₹20,00,000 to build her house over 10 years. Her lender is already set to the federation, so her application goes straight there.',
    userId: FEDERATION_MEMBER.userId,
    path: () => '/me/apply',
    doing: 'Federation member Rajeswari sends her application',
    act: (store) => {
      const event = applicationEvent(
        world(store),
        { memberId: FEDERATION_MEMBER.memberId, requestedAmount: 200_000_000, requestedTenureMonths: 120, purpose: 'CONSTRUCTION', documents: DOCUMENTS },
        FEDERATION_MEMBER.userId,
      );
      dispatch(store, [event]);
      return { federationApplication: event.type === 'APPLICATION_SUBMITTED' ? event.applicationId : undefined };
    },
    after: () => '/me',
  },
  {
    chapter: 'federation',
    rung: 'FIELD',
    direction: 'up',
    title: 'The same field officer visits',
    message: 'Field Officer Karthik’s message says Federation member Rajeswari belongs to the federation itself, not to a society',
    messageKinds: ['VISIT_DUE'],
    long: true,
    spot: { find: button('Start visit'), say: 'Field Officer Karthik sees Rajeswari marked Federation member, and opens her visit' },
    spotAfter: { find: region('Visited'), say: 'Visit done. This report goes to the federation' },
    caption:
      'The same Field Officer, Karthik, visits Federation member Rajeswari’s building site in Srirangam. Because she is a federation member, his visit report goes to the federation, not to the society.',
    userId: FIELD_OFFICER,
    path: () => '/visits',
    doing: 'Field Officer Karthik records the visit',
    act: (store, ids) => visit(store, ids.federationApplication!),
    after: () => '/visits',
  },
  {
    chapter: 'federation',
    rung: 'FEDERATION',
    direction: 'up',
    title: 'The federation checks and approves',
    message: 'When Apex Officer Dr. Sudha logs in, this message tells her Federation member Rajeswari’s visit is done',
    messageKinds: ['VISITED'],
    long: true,
    spot: { find: either(region('Appraisal'), region('Field visit')), say: 'Apex Officer Dr. Sudha enters Federation member Rajeswari’s income, just as a society secretary would' },
    spotAfter: { find: region('Decision'), say: 'Approved by the federation: ₹20,00,000 over 10 years' },
    caption:
      'For its own members the federation does the secretary’s work. Apex Officer Dr. Sudha sees Federation member Rajeswari’s documents and Field Officer Karthik’s visit, enters her income, and approves the loan.',
    userId: APEX,
    path: (ids) => `/applications/${ids.federationApplication}`,
    doing: 'Apex Officer Dr. Sudha appraises and approves',
    act: (store, ids) => appraiseAndApprove(store, ids.federationApplication!, APEX, 15_000_000),
    after: (ids) => `/applications/${ids.federationApplication}`,
  },
  {
    chapter: 'federation',
    rung: 'FEDERATION',
    direction: 'down',
    title: 'The federation pays out from its own funds',
    spot: { find: region('Pay out'), say: 'Apex Officer Dr. Sudha pays Federation member Rajeswari from the federation’s own funds, in one step' },
    spotAfter: { find: region('Position'), say: 'Federation member Rajeswari’s loan has begun, with no batch and no tranche' },
    caption:
      'No batch and no sanction are needed. Apex Officer Dr. Sudha pays Federation member Rajeswari straight from the funds the federation set aside for its own members. Her instalments fall on the 1st of every month.',
    userId: APEX,
    path: (ids) => `/applications/${ids.federationApplication}`,
    doing: 'Apex Officer Dr. Sudha pays out the loan',
    act: (store, ids) => {
      const { loanId, event } = directDisburseEvent(
        world(store),
        { applicationId: ids.federationApplication!, firstDueOn: directPayoutPlan(world(store), ids.federationApplication!)!.firstDueOn },
        APEX,
      );
      dispatch(store, [event]);
      return { federationLoan: loanId };
    },
    after: (ids) => `/loans/${ids.federationLoan}`,
  },
  {
    chapter: 'federation',
    rung: 'MEMBER',
    direction: 'down',
    title: 'Rajeswari has her money',
    message: 'When Federation member Rajeswari opens the app, messages tell her the loan is approved and paid',
    messageKinds: ['APPROVED', 'PAID_OUT'],
    long: true,
    spot: { find: regionStarting('Loan of'), say: 'Federation member Rajeswari’s loan from the federation' },
    caption:
      'Federation member Rajeswari sees her loan, what she owes and her next instalment, all from the federation.',
    userId: FEDERATION_MEMBER.userId,
    path: () => '/me',
  },
  {
    chapter: 'federation',
    rung: 'MEMBER',
    direction: 'up',
    title: 'She repays the federation from her phone',
    spot: { find: button('Pay now'), say: 'Federation member Rajeswari taps Pay now and pays the federation by UPI' },
    spotAfter: { find: either(firstRow('Your repayment schedule'), firstRow('schedule')), say: 'Paid. Her first instalment is marked paid' },
    caption:
      'When her instalment falls due she taps Pay now and pays by UPI. The money goes straight to the federation, and she gets her receipt.',
    userId: FEDERATION_MEMBER.userId,
    path: () => '/me',
    doing: 'Federation member Rajeswari pays by UPI',
    act: (store, ids) => payFirstInstalment(store, ids.federationLoan!, FEDERATION_MEMBER),
    after: (ids) => `/me/loans/${ids.federationLoan}`,
  },
  {
    chapter: 'federation',
    rung: 'FEDERATION',
    direction: 'up',
    title: 'The federation’s own books',
    message: 'Apex Officer Dr. Sudha gets this message as soon as Federation member Rajeswari pays',
    messageKinds: ['PAYMENT'],
    long: true,
    spot: { find: region('Balance sheet'), say: 'The federation’s own books for its direct members' },
    caption:
      'Federation member Rajeswari’s payment lands in the federation’s own books for its direct members, kept apart from what the societies owe. All the interest is the federation’s, because it lent its own money.',
    userId: APEX,
    path: () => '/ledger/statements',
  },
  {
    chapter: 'end',
    title: 'Both journeys, complete',
    caption:
      'A society member borrows through his society, which borrows from the federation. A federation member borrows from the federation directly. Every step is recorded, and every figure adds up.',
    userId: APEX,
    path: () => '/apex',
    long: true,
  },
];

