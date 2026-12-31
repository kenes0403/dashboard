import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  Bell,
  Bot,
  LayoutList,
  Lock,
  LogOut,
  Menu,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { UnauthorizedError } from "@/api/client";
import { accountName, useAccountSwitch } from "@/lib/accounts";
import { LOGIN_URL, useAccounts, useLock, useLogout, useMe } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { ClaudeConnectorDialog } from "@/components/layout/ClaudeConnectorDialog";
import { AccountAvatar } from "@/components/layout/AccountSwitcher";
import { FamilyDialog } from "@/components/layout/FamilyDialog";
import { SectionsDialog } from "@/components/layout/SectionsDialog";
import { useHousehold } from "@/api/household";
import { NotificationsDialog } from "@/components/layout/NotificationsDialog";
import { ProjectDock } from "@/components/layout/ProjectDock";
import { useDockHidden } from "@/lib/useDockHidden";
import { LoginPage } from "@/pages/LoginPage";

import { NAV_GROUPS, SHARED_SECTIONS, sectionKey } from "./nav";

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const household = useHousehold();
  const hidden = new Set(me.data?.hidden_sections ?? []);
  const family = (household.data?.people.length ?? 0) > 1;
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => !hidden.has(sectionKey(i.to))),
  })).filter((g) => g.items.length > 0);
  return (
    <nav className="flex flex-col gap-6">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground/70 uppercase">
            {group.label}
          </div>
          {group.items.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              onClick={onNavigate}
              activeOptions={{ exact: to === "/" }}
              className="group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/75 transition-all duration-200 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground"
            >
              <Icon className="size-[18px] text-muted-foreground transition-colors group-hover:text-sidebar-foreground group-data-[status=active]:text-primary" />
              {label}
              {family && SHARED_SECTIONS.has(sectionKey(to)) && (
                <Users
                  className="ml-auto size-3.5 text-muted-foreground/60"
                  aria-label="shared with family"
                />
              )}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

const WIDE_PAGES = new Set(["/tasks", "/calendar", "/interviews"]);
const isWide = (path: string) => WIDE_PAGES.has(path) || path.startsWith("/tasks/");

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-2">
      <div className="flex size-8 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[oklch(0.65_0.2_320)] text-primary-foreground shadow-soft">
        <Sparkles className="size-4" />
      </div>
      <span className="text-[17px] font-semibold tracking-tight">LifeOS</span>
    </div>
  );
}

function pageTitle(pathname: string): string {
  for (const g of NAV_GROUPS) {
    for (const i of g.items) {
      if (i.to === pathname || (i.to !== "/" && pathname.startsWith(i.to))) return i.label;
    }
  }
  return "";
}

export function AppLayout() {
  const me = useMe();
  const logout = useLogout();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [claudeOpen, setClaudeOpen] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const accounts = useAccounts();
  const others = (accounts.data ?? []).filter((a) => !a.current);
  const accountSwitch = useAccountSwitch();
  const lock = useLock();
  // boards use the whole screen width
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const wide = isWide(pathname);
  const [dockHidden, setDockHidden] = useDockHidden();

  if (me.isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center">
        <Skeleton className="h-8 w-40" />
      </div>
    );
  }
  if (me.error instanceof UnauthorizedError) return <LoginPage />;
  if (me.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4 text-muted-foreground">
        The API is unreachable. Check that the api container is running.
      </div>
    );
  }

  const user = me.data;
  const initials = (user.name ?? user.email).slice(0, 2).toUpperCase();

  return (
    <>
      <div className="flex min-h-svh bg-background">
        <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col gap-7 border-r border-sidebar-border bg-sidebar px-3 py-5 md:flex">
          <Brand />
          <NavLinks />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-2 border-b border-border/60 bg-background/80 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:px-8">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="md:hidden" aria-label="Menu">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="w-64 gap-7 bg-sidebar px-3 py-5 pt-[calc(1.25rem+env(safe-area-inset-top))]"
              >
                <SheetTitle asChild>
                  <div>
                    <Brand />
                  </div>
                </SheetTitle>
                <NavLinks onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>
            <span className="text-sm font-medium text-muted-foreground">{pageTitle(pathname)}</span>

            <div className="ml-auto flex items-center gap-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account">
                    <Avatar className="size-8">
                      {user.picture_url && <AvatarImage src={user.picture_url} alt="" />}
                      <AvatarFallback>{initials}</AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="font-normal">
                    <div className="font-medium">{user.name ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">{user.email}</div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {others.map((a) => (
                    <DropdownMenuItem key={a.id} onSelect={() => accountSwitch.start(a)}>
                      <AccountAvatar a={a} className="size-5" />
                      <span className="min-w-0 flex-1 truncate">Switch to {accountName(a)}</span>
                      {a.has_pin && <Lock className="text-muted-foreground" />}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuItem asChild>
                    <a href={LOGIN_URL}>
                      <UserPlus /> Add account
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setNotifOpen(true)}>
                    <Bell /> Notifications
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setSectionsOpen(true)}>
                    <LayoutList /> Sections
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setFamilyOpen(true)}>
                    <Users /> Family
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setClaudeOpen(true)}>
                    <Bot /> Claude connector
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => lock.mutate()}>
                    <ArrowLeftRight /> Switch user
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => logout.mutate()}>
                    <LogOut /> Sign out of this device
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main
            className={cn(
              "mx-auto w-full flex-1 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-8 md:py-7",
              !wide && "max-w-6xl",
              !dockHidden && "pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-24",
            )}
          >
            <div key={pathname} className="animate-fade-up">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      <ProjectDock hidden={dockHidden} onHide={setDockHidden} />
      <NotificationsDialog open={notifOpen} onOpenChange={setNotifOpen} />
      <ClaudeConnectorDialog open={claudeOpen} onOpenChange={setClaudeOpen} />
      <FamilyDialog open={familyOpen} onOpenChange={setFamilyOpen} />
      <SectionsDialog open={sectionsOpen} onOpenChange={setSectionsOpen} />
      {accountSwitch.dialog}
    </>
  );
}
