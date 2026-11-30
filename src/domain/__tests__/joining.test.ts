import { describe, expect, it } from 'vitest';
import { loadScenarioA } from '@/data/seed';
import { admitEvent, applicationEvent, declineJoinEvent, joinRequestEvent } from '@/store/commands';
import { joinQueue, joinStatus } from '../joining';
import { noticesFor } from '../views';
import { applyEvent, createWorld, replay, WorldError, type WorldState } from '../world';

/**
 * Someone asks to join with a name, a phone number and their documents
 * (Aadhaar, PAN, ration card, passbook, income proof, photo). The head of the society admits them, completing the
 * register and keeping the papers on file, or turns them down. Only an
 * admitted member may apply for a loan.
 */

const seedWorld = (): WorldState => {
  const seed = loadScenarioA();
  return replay(createWorld(seed.base), seed.events);
};

const SECRETARY = 'usr_secretary';
const OTHER_SECRETARY = 'usr_secretary_2';
const KYC = ['Aadhaar card', 'PAN card', 'Ration card', 'Bank passbook', 'Income proof', 'Passport photo'].map((label) => ({ label, fileName: `${label}.pdf`, size: 200_000 }));
const ASK = { name: 'Murugan Arumugam', phone: '+91 98421 36570', societyId: 'soc_1', documents: KYC };
const REGISTER = { village: 'Ambattur', occupation: 'Vegetable vendor', shareCapital: 100_000 };

function asked(world = seedWorld()) {
  const { event, requestId, userId } = joinRequestEvent(world, ASK);
  return { world: applyEvent(world, event), requestId, userId };
}

describe('joining a society', () => {
  it('gives the person a login straight away, which is not a member until admitted', () => {
    const { world, requestId, userId } = asked();
    const login = world.users.find((u) => u.id === userId)!;
    expect(login).toMatchObject({ role: 'MEMBER', societyId: 'soc_1', joinRequestId: requestId, name: 'Murugan Arumugam' });
    expect(login.memberId).toBeUndefined();
    expect(joinQueue(world, 'soc_1')).toEqual([{ id: requestId, name: 'Murugan Arumugam', phone: '+91 98421 36570', requestedOn: world.clock, documents: KYC }]);
    expect(joinStatus(world, userId)).toMatchObject({ head: 'the Society Secretary', joining: 'The Chennai Metropolitan Co-operative Housing Society Ltd No.900', direct: false });
    // The society's head hears of it; nobody else does.
    expect(noticesFor(world, SECRETARY).map((n) => n.kind)).toContain('JOIN_REQUEST');
    expect(noticesFor(world, OTHER_SECRETARY).map((n) => n.kind)).not.toContain('JOIN_REQUEST');
  });

  it('admits them as a member with the next membership number, and then they may apply', () => {
    const { world, requestId, userId } = asked();
    const { event, memberId, membershipNo } = admitEvent(world, { requestId, ...REGISTER }, SECRETARY);
    const after = applyEvent(world, event);
    const member = after.members.find((m) => m.id === memberId)!;
    expect(member).toMatchObject({ name: 'Murugan Arumugam', phone: '+91 98421 36570', village: 'Ambattur', status: 'ACTIVE', joinedOn: after.clock });
    expect(membershipNo).toMatch(/^MET-M-\d{4}$/);
    expect(after.members.filter((m) => m.membershipNo === membershipNo)).toHaveLength(1);
    // On file with the member, so no loan asks for them again.
    expect(member.documents).toEqual(KYC);
    expect(after.users.find((u) => u.id === userId)!.memberId).toBe(memberId);
    expect(joinQueue(after, 'soc_1')).toEqual([]);
    expect(noticesFor(after, userId).map((n) => n.kind)).toContain('JOIN_ADMITTED');

    // The rest is the usual flow: the new member applies for themselves.
    const apply = applicationEvent(after, { memberId, requestedAmount: 5_000_000, requestedTenureMonths: 12, purpose: 'TRADE' }, userId);
    expect(applyEvent(after, apply).applications.at(-1)).toMatchObject({ memberId, status: 'SUBMITTED', selfApplied: true });
  });

  it('turns them down with a reason they see, and they are never a member', () => {
    const { world, requestId, userId } = asked();
    const after = applyEvent(world, declineJoinEvent(world, requestId, 'Lives outside the society’s area', SECRETARY));
    expect(joinStatus(after, userId)!.request).toMatchObject({ status: 'DECLINED', reason: 'Lives outside the society’s area', decidedBy: SECRETARY });
    expect(after.members.some((m) => m.name === 'Murugan Arumugam')).toBe(false);
    expect(noticesFor(after, userId).find((n) => n.kind === 'JOIN_DECLINED')).toMatchObject({ reason: 'Lives outside the society’s area' });
    // Decided once only.
    expect(() => applyEvent(after, admitEvent(after, { requestId, ...REGISTER }, SECRETARY).event)).toThrow(/already turned down/);
  });

  it('is decided only by the head of that society', () => {
    const { world, requestId } = asked();
    expect(() => applyEvent(world, admitEvent(world, { requestId, ...REGISTER }, OTHER_SECRETARY).event)).toThrow(WorldError);
    expect(() => applyEvent(world, admitEvent(world, { requestId, ...REGISTER }, 'usr_officer').event)).toThrow(/cannot admit/);
    expect(() => applyEvent(world, admitEvent(world, { requestId, ...REGISTER }, 'usr_apex').event)).toThrow(/cannot admit/);
  });

  it('refuses a number that is already a member’s, or already waiting', () => {
    const world = seedWorld();
    const member = world.members.find((m) => m.societyId === 'soc_1')!;
    expect(() => applyEvent(world, joinRequestEvent(world, { ...ASK, phone: member.phone }).event)).toThrow(/already the number of/);
    const { world: waiting } = asked(world);
    expect(() => applyEvent(waiting, joinRequestEvent(waiting, ASK).event)).toThrow(/already asked to join/);
  });

  it('does not let someone waiting to join apply for a loan', () => {
    const { world, userId } = asked();
    const someone = world.members.find((m) => m.societyId === 'soc_1')!;
    const apply = applicationEvent(world, { memberId: someone.id, requestedAmount: 5_000_000, requestedTenureMonths: 12, purpose: 'TRADE' }, userId);
    expect(() => applyEvent(world, apply)).toThrow(/only for themselves/);
  });
});
