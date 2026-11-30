import {
  BookOpen,
  Building2,
  FileBarChart,
  FilePlus2,
  FileText,
  HandCoins,
  Inbox,
  Landmark,
  Layers,
  LayoutDashboard,
  MapPin,
  Scale,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/domain/types';
import type { Tier } from './roles';

/** The federation's owners, who for now see only the dashboard. */
const OWNERS: readonly Role[] = ['GENERAL_MANAGER', 'REGISTRAR'];

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Match the path exactly, for an item whose path prefixes another's. */
  end?: boolean;
  /** Kept out of the menu for now; its page still opens from links. */
  hidden?: true;
  /** Only for a member: not for someone still waiting to be admitted. */
  membersOnly?: true;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
  /** Shown only where the federation keeps its own book of direct members. */
  federationBook?: true;
  /** Kept out of the menu for now; its pages still open from links. */
  hidden?: true;
  /** Kept out of these roles' menu for now; the pages still open from links. */
  hiddenFor?: readonly Role[];
}

export const NAV: Record<Tier, NavGroup[]> = {
  society: [
    { items: [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }] },
    {
      label: 'Origination',
      items: [
        { to: '/members', label: 'Members', icon: Users },
        { to: '/applications', label: 'Applications', icon: FileText },
        { to: '/pools', label: 'Batches', icon: Layers },
      ],
    },
    {
      label: 'Servicing',
      items: [
        { to: '/tranches', label: 'Funding', icon: Landmark },
        { to: '/collections', label: 'Collections', icon: HandCoins },
      ],
    },
    {
      label: 'Books',
      hidden: true,
      items: [
        { to: '/ledger', label: 'Ledger', icon: BookOpen, end: true },
        { to: '/ledger/statements', label: 'Statements', icon: Scale },
        { to: '/reports', label: 'Reports', icon: FileBarChart },
      ],
    },
    { label: 'Admin', items: [{ to: '/settings', label: 'Settings', icon: Settings }] },
  ],
  apex: [
    {
      items: [
        { to: '/apex', label: 'Dashboard', icon: LayoutDashboard, end: true },
      ],
    },
    {
      label: 'Lending',
      hiddenFor: OWNERS,
      items: [
        { to: '/apex/requests', label: 'Society requests', icon: Inbox },
        { to: '/apex/societies', label: 'Societies', icon: Building2 },
      ],
    },
    {
      // The federation's own book: members it lends to directly, as their society.
      label: 'Direct members',
      federationBook: true,
      hiddenFor: OWNERS,
      items: [
        { to: '/members', label: 'Members', icon: Users },
        { to: '/applications', label: 'Applications', icon: FileText },
        { to: '/collections', label: 'Collections', icon: HandCoins },
        { to: '/ledger', label: 'Ledger', icon: BookOpen, end: true, hidden: true },
        { to: '/ledger/statements', label: 'Statements', icon: Scale, hidden: true },
      ],
    },
  ],
  field: [{ items: [{ to: '/visits', label: 'Field visits', icon: MapPin }] }],
  member: [
    {
      items: [
        { to: '/me', label: 'My loans', icon: Wallet, end: true },
        { to: '/me/apply', label: 'Apply for a loan', icon: FilePlus2, membersOnly: true },
      ],
    },
  ],
};
