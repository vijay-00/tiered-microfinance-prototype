import { z } from 'zod';
import {
  federationSchema,
  loanApplicationSchema,
  memberSchema,
  policySchema,
  poolSchema,
  societySchema,
  userSchema,
  type ID,
  type ISODate,
  type Member,
  type Role,
  type Society,
  type User,
} from '@/domain/types';
import { worldEventSchema, type WorldBase, type WorldEvent } from '@/domain/world';
import applicationsJson from './mock/applications.json';
import eventsJson from './mock/events.json';
import eventsBJson from './mock/events-b.json';
import eventsCJson from './mock/events-c.json';
import federationJson from './mock/federation.json';
import membersJson from './mock/members.json';
import policyJson from './mock/policy.json';
import poolsJson from './mock/pools.json';
import societiesJson from './mock/societies.json';
import usersJson from './mock/users.json';

/**
 * Loads the mock JSON, validates it against the same schemas the domain uses,
 * and checks the records refer to each other properly. A malformed seed fails
 * here, loudly, at boot, rather than as a blank screen three clicks later.
 */

export class SeedError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`the seed data is invalid:\n  ${problems.join('\n  ')}`);
    this.name = 'SeedError';
  }
}

export interface LoadedSeed {
  base: WorldBase;
  events: WorldEvent[];
  /** A content hash. Saved state from a different seed is discarded, not migrated. */
  version: string;
}

const eventsFileSchema = z.object({
  startsOn: z.string(),
  events: z.array(worldEventSchema),
});

/** 32-bit FNV-1a, enough to tell one seed from another. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function parseSeed(raw: {
  federation: unknown;
  policy: unknown;
  societies: unknown;
  users: unknown;
  members: unknown;
  applications: unknown;
  pools: unknown;
  events: unknown;
}): LoadedSeed {
  const problems: string[] = [];
  function parse<T>(schema: z.ZodType<T>, value: unknown, file: string): T | undefined {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    for (const issue of result.error.issues.slice(0, 5)) {
      problems.push(`${file} at ${issue.path.join('.') || '(root)'}: ${issue.message}`);
    }
    return undefined;
  }

  const federation = parse(federationSchema, raw.federation, 'federation.json');
  const policy = parse(policySchema, raw.policy, 'policy.json');
  const societies = parse(z.array(societySchema), raw.societies, 'societies.json');
  const users = parse(z.array(userSchema), raw.users, 'users.json');
  const members = parse(z.array(memberSchema), raw.members, 'members.json');
  const applications = parse(z.array(loanApplicationSchema), raw.applications, 'applications.json');
  const pools = parse(z.array(poolSchema), raw.pools, 'pools.json');
  const eventsFile = parse(eventsFileSchema, raw.events, 'events.json');

  if (!federation || !policy || !societies || !users || !members || !applications || !pools || !eventsFile) {
    throw new SeedError(problems);
  }

  // Referential integrity.
  const unique = (file: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`${file}: duplicate id ${id}`);
      seen.add(id);
    }
    return seen;
  };
  const societyIds = unique('societies.json', societies.map((s) => s.id));
  const memberIds = unique('members.json', members.map((m) => m.id));
  unique('users.json', users.map((u) => u.id));
  unique('applications.json', applications.map((a) => a.id));
  unique('pools.json', pools.map((p) => p.id));
  const memberSociety = new Map(members.map((m) => [m.id, m.societyId]));
  const applicationById = new Map(applications.map((a) => [a.id, a]));

  for (const s of societies) {
    if (s.federationId !== federation.id) problems.push(`society ${s.id} belongs to an unknown federation`);
  }
  for (const m of members) {
    if (!societyIds.has(m.societyId)) problems.push(`member ${m.id} belongs to unknown society ${m.societyId}`);
  }
  for (const u of users) {
    if (u.societyId && !societyIds.has(u.societyId)) problems.push(`user ${u.id} belongs to unknown society`);
    if (u.role === 'MEMBER' && (!u.memberId || !memberIds.has(u.memberId))) {
      problems.push(`member login ${u.id} is not linked to a member`);
    }
    if (u.role === 'APEX_OFFICER' && u.societyId) problems.push(`apex officer ${u.id} cannot belong to a society`);
    if (!['APEX_OFFICER', 'GENERAL_MANAGER', 'REGISTRAR'].includes(u.role) && !u.societyId) problems.push(`user ${u.id} needs a society`);
  }
  for (const a of applications) {
    if (memberSociety.get(a.memberId) !== a.societyId) {
      problems.push(`application ${a.id} is for a member outside its society`);
    }
    if (a.poolId && !pools.some((p) => p.id === a.poolId && p.applicationIds.includes(a.id))) {
      problems.push(`application ${a.id} names batch ${a.poolId}, which does not list it`);
    }
  }
  for (const p of pools) {
    if (!societyIds.has(p.societyId)) problems.push(`batch ${p.id} belongs to unknown society`);
    for (const id of p.applicationIds) {
      const a = applicationById.get(id);
      if (!a) problems.push(`batch ${p.id} lists unknown application ${id}`);
      else if (a.poolId !== p.id || a.societyId !== p.societyId) {
        problems.push(`batch ${p.id} lists ${id}, which belongs elsewhere`);
      }
    }
  }

  if (problems.length > 0) throw new SeedError(problems);

  const base: WorldBase = {
    clock: eventsFile.startsOn as ISODate,
    policy,
    federation,
    societies,
    users,
    members,
    applications,
    pools,
  };
  return {
    base,
    events: eventsFile.events,
    version: fnv1a(JSON.stringify({ base, events: eventsFile.events })),
  };
}

export type SeedScenario = 'A' | 'B' | 'C';

const EVENTS: Record<SeedScenario, unknown> = { A: eventsJson, B: eventsBJson, C: eventsCJson };
const cached = new Map<SeedScenario, LoadedSeed>();

/** A scenario: the shared base files and its own event log. Parsed once per session. */
export function loadSeed(id: SeedScenario): LoadedSeed {
  let seed = cached.get(id);
  if (!seed) {
    seed = parseSeed({
      federation: federationJson,
      policy: policyJson,
      societies: societiesJson,
      users: usersJson,
      members: membersJson,
      applications: applicationsJson,
      pools: poolsJson,
      events: EVENTS[id],
    });
    cached.set(id, seed);
  }
  return seed;
}

/** Scenario A, the state the app opens in. */
export const loadScenarioA = (): LoadedSeed => loadSeed('A');

/**
 * The federation's own book of direct members in the demo: the federation acts
 * as their society, lending its own funds. Rs 1,00,00,000 is set aside for it,
 * enough for its member to borrow the Rs 50,00,000 most a member may.
 */
export const FEDERATION_BOOK_ID = 'soc_fed';
const FEDERATION_BOOK_FUNDS = 1_000_000_000;

function federationBook(base: WorldBase, openedOn: ISODate): { book: Society; member: Member; login: User } {
  const book: Society = {
    id: FEDERATION_BOOK_ID,
    federationId: base.federation.id,
    name: `${base.federation.name} (direct members)`,
    code: 'PAC',
    district: base.federation.registeredOffice,
    registrationNo: `${base.federation.shortName}/DIRECT`,
    creditLimit: FEDERATION_BOOK_FUNDS,
    openedOn,
    kind: 'FEDERATION',
  };
  const member: Member = {
    id: 'mem_fed_001',
    societyId: book.id,
    membershipNo: `${base.federation.shortName}-D-0001`,
    name: 'Rajeswari Natarajan',
    village: 'Srirangam',
    phone: '+91 94431 27508',
    joinedOn: '2025-07-15',
    shareCapital: 1_000_000,
    occupation: 'Building contractor',
    internalScore: 712,
    status: 'ACTIVE',
  };
  const login: User = { id: 'usr_member_fed', name: member.name, role: 'MEMBER', title: 'Federation member', societyId: book.id, memberId: member.id };
  return { book, member, login };
}

/**
 * Societies elsewhere in Tamil Nadu, for the federation's map: their members
 * on the register and a credit limit, and nothing else. No one logs in as
 * them, so they appear on the map and the federation's pages but not in the
 * demo bar.
 */
const MAP_SOCIETIES: ReadonlyArray<{ society: Omit<Society, 'federationId'>; members: ReadonlyArray<Pick<Member, 'name' | 'village' | 'occupation'>> }> = [
  {
    society: {
      id: 'soc_4',
      name: 'Kovai Co-operative Housing Society Ltd',
      shortName: 'Kovai Society',
      code: 'KOV',
      district: 'Coimbatore',
      registrationNo: 'TN/CBE/HS/1998/0211',
      creditLimit: 150_000_000,
      openedOn: '1998-08-17',
    },
    members: [
      { name: 'Senthil Kumaran', village: 'Pollachi', occupation: 'Textile mill supervisor' },
      { name: 'Mythili Balaji', village: 'Mettupalayam', occupation: 'Tailor' },
      { name: 'Arjun Prakash', village: 'Sulur', occupation: 'Lathe operator' },
      { name: 'Revathi Sundar', village: 'Annur', occupation: 'Coconut trader' },
    ],
  },
  {
    society: {
      id: 'soc_5',
      name: 'Nellai Co-operative Housing Society Ltd',
      shortName: 'Nellai Society',
      code: 'NEL',
      district: 'Tirunelveli',
      registrationNo: 'TN/TVL/HS/2001/0094',
      creditLimit: 120_000_000,
      openedOn: '2001-03-05',
    },
    members: [
      { name: 'Muthu Lakshmi', village: 'Palayamkottai', occupation: 'Beedi roller' },
      { name: 'Ganesan Pillai', village: 'Ambasamudram', occupation: 'Paddy farmer' },
      { name: 'Jeyanthi Raja', village: 'Nanguneri', occupation: 'School cook' },
      { name: 'Paulraj Daniel', village: 'Cheranmahadevi', occupation: 'Bus conductor' },
    ],
  },
];
/** How many of each seed society's members the map shows. */
const MAP_MEMBERS = 6;

function mapSocieties(base: WorldBase, except: ID): { societies: Society[]; members: Member[] } {
  const fromSeed = base.societies.filter((s) => s.id !== except && s.kind !== 'FEDERATION');
  const seedMembers = fromSeed.flatMap((s) =>
    base.members
      .filter((m) => m.societyId === s.id)
      .slice(0, MAP_MEMBERS)
      .map((m) => ({ ...m, status: 'ACTIVE' as const })),
  );
  const extra = MAP_SOCIETIES.map((x) => ({ ...x.society, federationId: base.federation.id }));
  const extraMembers: Member[] = MAP_SOCIETIES.flatMap((x, s) =>
    x.members.map((m, i) => ({
      id: `mem_${x.society.code.toLowerCase()}_${String(i + 1).padStart(3, '0')}`,
      societyId: x.society.id,
      membershipNo: `${x.society.code}-M-${String(101 + i).padStart(4, '0')}`,
      name: m.name,
      village: m.village,
      phone: `+91 9${String(4430 + s * 7).padStart(4, '0')} ${String(31_000 + i * 1_117).padStart(5, '0')}`,
      joinedOn: x.society.openedOn,
      shareCapital: 100_000,
      occupation: m.occupation,
      internalScore: 640 + i * 23,
      status: 'ACTIVE' as const,
    })),
  );
  return { societies: [...fromSeed, ...extra], members: [...seedMembers, ...extraMembers] };
}

/**
 * The demo's world: one society on a clean start. Its first `memberCount`
 * members, every one active with nothing on file, each with a login of their
 * own; its secretary and auditor; the federation and its apex officer. No
 * application, pool, tranche or loan: the society's opening reserves and
 * nothing else, so every figure starts at zero and grows only from what is
 * done in the demo. The calendar starts where the seed's history ends.
 *
 * The member the seed logs in as comes first, under the same login.
 *
 * Beside the society, the federation's own book of direct members, with one
 * member who borrows from the federation itself and funds set aside to lend;
 * and, for the federation's map, societies across Tamil Nadu with members on
 * their registers and nothing else.
 */
export function cleanStart(
  seed: LoadedSeed,
  societyId: ID,
  memberCount: number,
  hidden: (role: Role) => boolean,
): LoadedSeed {
  const { base } = seed;
  const society = base.societies.find((s) => s.id === societyId);
  if (!society) throw new SeedError([`no society ${societyId} to start`]);
  const login = base.users.find((u) => u.role === 'MEMBER' && u.societyId === societyId);
  const ofSociety = base.members.filter((m) => m.societyId === societyId);
  const first = ofSociety.find((m) => m.id === login?.memberId);
  const members = [...(first ? [first] : []), ...ofSociety.filter((m) => m !== first)]
    .slice(0, memberCount)
    .map((m) => ({ ...m, status: 'ACTIVE' as const }));
  if (members.length < memberCount) throw new SeedError([`${society.name} has fewer than ${memberCount} members`]);

  const staff = base.users.filter(
    (u) => u.role !== 'MEMBER' && !hidden(u.role) && (u.societyId === societyId || !u.societyId),
  );
  const memberLogins: User[] = members.map((m, i) => ({
    id: i === 0 && login ? login.id : `usr_member_${i + 1}`,
    name: m.name,
    role: 'MEMBER',
    title: 'Member',
    societyId,
    memberId: m.id,
  }));

  // The society's opening reserves, on their day, with the federation's funds
  // for direct lending, then the calendar on to the last day of the seed's history.
  const events: WorldEvent[] = [];
  let opened: ISODate | undefined;
  for (const event of seed.events) {
    if (event.type === 'RESERVES_OPENED' && event.societyId === societyId) {
      opened = event.on;
      events.push(
        { type: 'CLOCK_ADVANCED', to: opened },
        event,
        { type: 'RESERVES_OPENED', on: opened, societyId: FEDERATION_BOOK_ID, amount: FEDERATION_BOOK_FUNDS },
      );
      break;
    }
  }
  const direct = federationBook(base, opened ?? base.clock);
  const map = mapSocieties(base, societyId);
  const lastDay = seed.events.reduce<ISODate | undefined>(
    (day, event) => (event.type === 'CLOCK_ADVANCED' ? event.to : day),
    undefined,
  );
  if (lastDay && (!opened || lastDay > opened)) events.push({ type: 'CLOCK_ADVANCED', to: lastDay });

  const clean: WorldBase = {
    ...base,
    // The demo runs the field visit before appraisal, which the seed's own
    // history predates, so it is switched on here and not in the policy. So
    // is the demo's larger loan, Rs 50,00,000, with a credit limit that lets
    // all five members borrow that much.
    policy: { ...base.policy, fieldVisitRequired: true, maxTicket: 500_000_000 },
    societies: [{ ...society, creditLimit: 2_500_000_000 }, direct.book, ...map.societies],
    users: [...staff, ...memberLogins, direct.login],
    members: [...members, direct.member, ...map.members],
    applications: [],
    pools: [],
  };
  return { base: clean, events, version: fnv1a(JSON.stringify({ base: clean, events })) };
}
