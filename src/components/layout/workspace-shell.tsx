"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, LogOut, Menu, X } from "lucide-react";
import { BrandMark } from "@/components/layout/brand-mark";
import { WorkspaceSearch } from "@/components/layout/workspace-search";
import {
  NAV_ICONS,
  type NavItemConfig,
} from "@/components/layout/nav-icons";
import { logoutAction } from "@/lib/actions/auth";
import {
  getNotificationsAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/lib/actions/notifications";
import { formatRelativeTime } from "@/lib/admin/format";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn, initials } from "@/lib/utils";

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: string;
};

const NOTIFICATIONS_POLL_MS = 30000;

export type NavItem = NavItemConfig;

export function WorkspaceShell({
  role,
  userName,
  nav,
  children,
}: {
  role: "admin" | "student" | "interviewer";
  userName: string;
  nav: NavItemConfig[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const confirmSignOut = () => {
    startTransition(async () => {
      await logoutAction();
    });
  };

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const notifRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = () => {
    void (async () => {
      const result = await getNotificationsAction();
      if ("notifications" in result) {
        setNotifications(result.notifications as NotificationItem[]);
        setUnreadCount(result.unreadCount);
      }
    })();
  };

  useEffect(() => {
    loadNotifications();
    const timer = window.setInterval(loadNotifications, NOTIFICATIONS_POLL_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!notifOpen) return;
    const onClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [notifOpen]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prev;
    };
  }, [mobileNavOpen]);

  const handleToggleNotifications = () => {
    const opening = !notifOpen;
    setNotifOpen(opening);
    if (opening) loadNotifications();
  };

  const handleNotificationClick = (item: NotificationItem) => {
    setNotifOpen(false);
    if (!item.read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      void markNotificationReadAction(item.id);
    }
    if (
      item.link &&
      item.link.startsWith("/") &&
      !item.link.startsWith("//") &&
      !item.link.includes("://")
    ) {
      router.push(item.link);
    }
  };

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    void markAllNotificationsReadAction();
  };

  const renderNav = useCallback(
    (onNavigate?: () => void) =>
      nav.map((item) => {
        const active =
          pathname === item.href ||
          (item.href !== `/${role}` && pathname.startsWith(item.href));
        const Icon = NAV_ICONS[item.icon];
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 min-h-11",
              active
                ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[0_0_0_1px_var(--sidebar-accent)]"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="min-w-0">{item.label}</span>
          </Link>
        );
      }),
    [nav, pathname, role],
  );

  return (
    <div className="flex min-h-screen w-full min-w-0 bg-background">
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center gap-2 border-b border-border">
          <BrandMark href={`/${role}`} />
        </div>
        <div className="flex-1 p-3 space-y-1 overflow-y-auto min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold px-3 py-2">
            {role} Workspace
          </div>
          {renderNav()}
        </div>
        <div className="p-3 border-t border-border">
          <button
            type="button"
            onClick={() => setSignOutOpen(true)}
            className="w-full cursor-pointer flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground min-h-11"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </aside>

      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="presentation">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <div
            ref={drawerRef}
            className="relative flex h-full w-[min(320px,88vw)] max-w-full flex-col border-r border-sidebar-border bg-sidebar shadow-elevated"
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
          >
            <div className="flex h-16 items-center justify-between gap-2 border-b border-border px-4">
              <BrandMark compact href={`/${role}`} />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto p-3 min-w-0">
              <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {role} Workspace
              </div>
              {renderNav(() => setMobileNavOpen(false))}
            </div>
            <div className="border-t border-border p-3">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setSignOutOpen(true);
                }}
                className="flex w-full min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-card/80 backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 sm:px-4 lg:gap-4 lg:px-8 lg:py-0 lg:min-h-16">
            <button
              type="button"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted lg:hidden"
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu className="h-5 w-5 text-muted-foreground" />
            </button>
            <div className="lg:hidden shrink-0">
              <BrandMark compact href={`/${role}`} />
            </div>
            <div className="order-last min-w-0 basis-full lg:order-none lg:basis-auto lg:flex-1">
              <WorkspaceSearch role={role} />
            </div>
            <div className="relative ml-auto shrink-0" ref={notifRef}>
              <button
                type="button"
                onClick={handleToggleNotifications}
                aria-label={
                  unreadCount > 0
                    ? `Notifications, ${unreadCount} unread`
                    : "Notifications"
                }
                aria-expanded={notifOpen}
                className="relative inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-muted"
              >
                <Bell className="w-4 h-4 text-muted-foreground" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-danger text-white text-[10px] font-semibold leading-4 text-center">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  className={cn(
                    "z-40 max-h-[min(420px,70dvh)] overflow-y-auto overflow-x-hidden rounded-xl border border-border bg-card shadow-elevated",
                    "fixed left-3 right-3 top-[4.25rem] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[min(24rem,calc(100vw-1.5rem))]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
                    <span className="text-sm font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs font-semibold text-primary hover:underline shrink-0"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  {notifications.length ? (
                    <div className="divide-y divide-border">
                      {notifications.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNotificationClick(item)}
                          className={cn(
                            "w-full text-left px-4 py-3 hover:bg-muted/50 transition-colors",
                            !item.read && "bg-primary/5",
                          )}
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            {!item.read && (
                              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-semibold break-words">
                                {item.title}
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2 break-words">
                                {item.message}
                              </div>
                              <div className="text-[10px] text-muted-foreground mt-1">
                                {formatRelativeTime(item.createdAt)}
                              </div>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 py-8 text-sm text-muted-foreground text-center">
                      No notifications yet.
                    </div>
                  )}
                  <div className="border-t border-border px-4 py-2.5">
                    <Link
                      href={`/${role}/notifications`}
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2 border-l border-border pl-2 sm:gap-3 sm:pl-3">
              <div className="text-right hidden sm:block min-w-0 max-w-[10rem] md:max-w-none">
                <div className="text-sm font-semibold leading-tight truncate">
                  {userName}
                </div>
                <div className="text-[11px] text-muted-foreground capitalize">
                  {role}
                </div>
              </div>
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full gradient-primary text-xs font-bold text-white sm:h-9 sm:w-9"
                aria-hidden
              >
                {initials(userName)}
              </div>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full min-w-0 max-w-[1500px] flex-1 px-3 py-4 sm:px-4 md:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>

      <Modal
        open={signOutOpen}
        onClose={() => setSignOutOpen(false)}
        title="Sign out?"
        description="Are you sure you want to sign out of CodeShield?"
        className="max-w-md"
      >
        <div className="rounded-xl bg-warning-soft text-warning-foreground px-3 py-2.5 text-sm mb-5">
          You&apos;ll need to sign in again to access your workspace.
        </div>
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => setSignOutOpen(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button
            onClick={confirmSignOut}
            disabled={pending}
            className="bg-danger hover:opacity-90 shadow-none"
            style={{ backgroundImage: "none" }}
          >
            {pending ? "Signing out…" : "Yes, sign out"}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
