import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { forwardRef, Fragment, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { CrumbSlot } from '@/components/Breadcrumb';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { needsFieldVisit } from '@/domain/machines';
import { stageOf } from '@/domain/origination';
import { isFederationBook } from '@/domain/types';
import type { WorldState } from '@/domain/world';
import { Avatar } from '@/features/apex/glass';
import { useAppStore } from '@/store/context';
import { selectBookSocietyId, selectCurrentUser, selectRoleInfo } from '@/store/selectors';
import { NAV } from './nav';
import { NoticePopup } from './NoticePopup';
import type { Tier } from './roles';
import '@/features/apex/glass.css';

/**
 * The glass shell, for the federation and the society screens: a floating
 * sidebar and a top bar with the breadcrumb. The demo bar stays above it.
 * A page with its own Breadcrumb portals it into the top bar; otherwise the
 * crumb comes from where the path sits in the navigation.
 */

type Crumb = { label: string; to?: string };

function crumbsFor(pathname: string, tier: Tier, world: WorldState): Crumb[] {
  if (tier === 'apex') {
    const [, , section, id] = pathname.split('/');
    if (section === 'requests') {
      if (!id) return [{ label: 'Lending' }, { label: 'Funding requests' }];
      const pool = world.pools.find((p) => p.id === id);
      return [{ label: 'Funding requests', to: '/apex/requests' }, { label: pool?.reference ?? id }];
    }
    if (section === 'societies') {
      if (!id) return [{ label: 'Lending' }, { label: 'Societies' }];
      const society = world.societies.find((s) => s.id === id);
      return [{ label: 'Societies', to: '/apex/societies' }, { label: society?.name ?? id }];
    }
    if (section === 'direct') return [{ label: 'Funding requests', to: '/apex/requests' }, { label: id ?? 'Direct application' }];
    return [{ label: 'Dashboard' }];
  }
  // The longest nav path that prefixes this one names the section.
  let best: { group?: string; label: string; to: string } | undefined;
  for (const group of NAV[tier]) {
    for (const item of group.items) {
      const match = item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);
      if (match && (!best || item.to.length > best.to.length)) best = { group: group.label, label: item.label, to: item.to };
    }
  }
  if (!best) return [];
  return best.group ? [{ label: best.group }, { label: best.label }] : [{ label: best.label }];
}

function useWaiting(tier: Tier): Record<string, number> {
  const societyId = useAppStore(selectCurrentUser).societyId;
  // The books whose applications this person works: their society's, or the federation's own.
  const bookId = useAppStore(selectBookSocietyId);
  const requests = useAppStore(
    (s) => s.world.pools.filter((p) => p.status === 'SUBMITTED' || p.status === 'UNDER_APEX_REVIEW').length,
  );
  const applications = useAppStore(
    (s) =>
      s.world.applications.filter(
        (a) =>
          a.societyId === bookId &&
          (stageOf(a) === 'AWAITING_DECISION' ||
            (stageOf(a) === 'NEEDS_APPRAISAL' && !(needsFieldVisit(a.purpose, s.world.policy) && !a.fieldVisit)) ||
            (tier === 'apex' && a.status === 'APPROVED')),
      ).length,
  );
  // A sanction not yet drawn: the society's next step after the federation says yes.
  const toDraw = useAppStore(
    (s) =>
      Object.values(s.world.tranches).filter((t) => t.tranche.societyId === societyId && t.tranche.status === 'SANCTIONED')
        .length,
  );
  const visits = useAppStore(
    (s) =>
      s.world.applications.filter(
        (a) =>
          (a.societyId === societyId || isFederationBook(s.world.societies.find((x) => x.id === a.societyId))) &&
          a.status === 'SUBMITTED' &&
          !a.fieldVisit &&
          needsFieldVisit(a.purpose, s.world.policy),
      ).length,
  );
  // People asking to join the books this person heads.
  const joining = useAppStore((s) => s.world.joinRequests.filter((r) => r.societyId === bookId && r.status === 'PENDING').length);
  if (tier === 'field') return { '/visits': visits };
  return tier === 'apex'
    ? { '/apex/requests': requests, '/applications': applications, '/members': joining }
    : { '/members': joining, '/applications': applications, '/tranches': toDraw };
}

/** Where the open or closed sidebar is remembered, so it stays as the person left it. */
const SIDEBAR_KEY = 'tmp.sidebar.collapsed';

function useSidebarCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch {
      // A browser that keeps nothing simply opens the sidebar every time.
    }
  }, [collapsed]);
  return [collapsed, () => setCollapsed((c) => !c)];
}

function GlassSidebar({
  className,
  onNavigate,
  collapsed = false,
  onToggle,
}: {
  className?: string;
  onNavigate?: () => void;
  /** Closed to a rail of icons; each still names itself on hover and to screen readers. */
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const user = useAppStore(selectCurrentUser);
  const info = useAppStore(selectRoleInfo);
  const federation = useAppStore((s) => s.world.federation);
  const society = useAppStore((s) => s.world.societies.find((x) => x.id === user.societyId));
  const waiting = useWaiting(info.tier);
  // The federation's own book of direct members has its screens only where it keeps one.
  const hasBook = useAppStore((s) => s.world.societies.some((x) => isFederationBook(x)));
  const org =
    // A member of the federation itself belongs to the federation, not a society.
    info.tier === 'apex' || isFederationBook(society)
      ? { name: federation.name.replace(/ Credit Federation$/, ''), sub: `Credit federation · ${federation.shortName}` }
      : { name: society?.name.replace(/ Credit Society$/, '') ?? '', sub: `Credit society · ${society?.district ?? ''}` };
  const link = ({ isActive }: { isActive: boolean }) => (isActive ? 'on' : undefined);
  return (
    <aside className={`g-side g-blur ${className ?? ''}`}>
      <div className="g-org">
        <div className="g-logo" aria-hidden>
          {org.name[0]}
        </div>
        <div className="g-org-text">
          <b>{org.name}</b>
          <span>{org.sub}</span>
        </div>
        {onToggle ? (
          <button
            type="button"
            className="g-side-toggle"
            onClick={onToggle}
            aria-label={collapsed ? 'Open the menu' : 'Close the menu'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Open the menu' : 'Close the menu'}
          >
            {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
          </button>
        ) : null}
      </div>
      <nav className="g-nav" aria-label="Main">
        {NAV[info.tier].filter((group) => !group.hidden && (hasBook || !group.federationBook)).map((group, i) => (
          <Fragment key={group.label ?? i}>
            {group.label ? <div className="grp">{group.label}</div> : null}
            {group.items.filter((item) => !item.hidden && (!item.membersOnly || user.memberId)).map((item) => {
              const count = waiting[item.to] ?? 0;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={link}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                >
                  <item.icon aria-hidden /> <span className="g-nav-label">{item.label}</span>
                  {count > 0 ? <em aria-label={`${count} waiting`}>{count}</em> : null}
                </NavLink>
              );
            })}
          </Fragment>
        ))}
      </nav>
      <div className="g-me" title={collapsed ? `${user.name}, ${user.title}` : undefined}>
        <Avatar name={user.name} />
        <div className="g-me-text">
          <b>{user.name}</b>
          <span>
            {user.title}
            {info.readOnly ? <span className="g-pill neutral ml-1.5">Read only</span> : null}
          </span>
        </div>
      </div>
    </aside>
  );
}

export const GlassShell = forwardRef<HTMLElement>(function GlassShell(_props, mainRef) {
  const { pathname } = useLocation();
  const world = useAppStore((s) => s.world);
  const tier = useAppStore(selectRoleInfo).tier;
  const [menu, setMenu] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const crumbs = crumbsFor(pathname, tier, world);
  const [collapsed, toggle] = useSidebarCollapsed();
  // Asking to join comes before any login: a screen of its own, with no menu.
  if (pathname === '/join') {
    return (
      <div className="glass flex-1">
        <main id="main" ref={mainRef} tabIndex={-1} className="g-content g-join-screen">
          <Outlet />
        </main>
      </div>
    );
  }
  return (
    <div className="glass flex-1">
      <div className={collapsed ? 'g-app collapsed' : 'g-app'}>
        <GlassSidebar className="desktop" collapsed={collapsed} onToggle={toggle} />
        <div className="g-main">
          <header className="g-top g-blur">
            <Sheet open={menu} onOpenChange={setMenu}>
              <SheetTrigger asChild>
                <button type="button" className="g-btn sm g-menu">
                  <Menu aria-hidden /> Menu
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="glass max-w-72 border-0 bg-transparent p-3" aria-describedby={undefined}>
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <GlassSidebar onNavigate={() => setMenu(false)} />
              </SheetContent>
            </Sheet>
            <div ref={setSlot} className="g-crumb-slot" />
            <nav aria-label="Breadcrumb" className="g-crumb g-crumb-default">
              {crumbs.map((c, i) => (
                <Fragment key={c.label}>
                  {i > 0 ? <ChevronRight size={12} aria-hidden /> : null}
                  {c.to ? <Link to={c.to}>{c.label}</Link> : i === crumbs.length - 1 ? <b>{c.label}</b> : <span>{c.label}</span>}
                </Fragment>
              ))}
            </nav>
          </header>
          <main id="main" ref={mainRef} tabIndex={-1} className="g-content">
            <CrumbSlot.Provider value={slot}>
              <Outlet />
            </CrumbSlot.Provider>
          </main>
        </div>
      </div>
      <NoticePopup />
    </div>
  );
});
