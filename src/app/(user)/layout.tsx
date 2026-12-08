"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  BellRing,
  Bookmark,
  Clock,
  Compass,
  Crown,
  Eye,
  Home,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  User as UserIcon
} from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import { MaintenanceScreen } from "@/components/shared/maintenance-screen";
import { Button, VipBadge } from "@/components/shared/ui";

export default function UserLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    authResolved,
    isAdmin,
    role,
    isVip,
    unreadCount,
    appConfig,
    maintenanceActive,
    viewAsUser,
    setViewAsUser,
    openAuthModal,
    signOut
  } = useAuth();
  const { watchlist } = useLibrary();

  const [searchQuery, setSearchQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onEsc);
    };
  }, [menuOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/") {
        const tag = (document.activeElement?.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        e.preventDefault();
        const el = document.getElementById("header-search-input") as HTMLInputElement | null;
        if (el) el.focus();
        else router.push("/search");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  if (maintenanceActive && !isAdmin) {
    return <MaintenanceScreen />;
  }

  const guestBlocked = authResolved && !user && appConfig?.featureFlags?.guestBrowsing === false;

  const navItems = [
    { href: "/", label: "Home", icon: Home },
    { href: "/browse", label: "Browse", icon: Compass },
    { href: "/watchlist", label: "Watchlist", icon: Bookmark },
    { href: "/history", label: "History", icon: Clock },
    { href: "/vip", label: "VIP", icon: Crown, gold: true }
  ];

  const displayName = user?.displayName || user?.email?.split("@")[0] || "Account";

  return (
    <div className="flex min-h-screen flex-col">
      {viewAsUser && role === "admin" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F59E0B]/30 bg-[#F59E0B]/15 px-4 py-2 text-xs text-[#FCD34D]">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4" />
            <span>
              <strong>View-as-User Preview:</strong> You are viewing the standard user interface. Production admin privileges are untouched.
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setViewAsUser(false);
              router.push("/admin");
            }}
          >
            Return to Admin
          </Button>
        </div>
      )}

      {appConfig?.banner && (
        <div className="border-b border-[#E50936]/30 bg-[#E50936]/15 px-4 py-2 text-center text-xs font-medium text-white">
          {appConfig.banner}
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-white/[0.12] bg-[#08090D]/45 shadow-[0_8px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl backdrop-saturate-150 transition-colors">
        <div className="mx-auto flex h-16 max-w-[1560px] items-center gap-3 px-4 md:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/novafilm-logo.jpg"
              alt="NovaFilm logo"
              className="h-9 w-9 rounded-xl object-cover shadow-lg shadow-[#E50936]/30 ring-1 ring-white/20"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-white">
              Nova<span className="text-[#E50936]">Film</span>
            </span>
          </Link>

          <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Primary">
            {navItems.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all ${
                    active
                      ? item.gold
                        ? "bg-[#FBBF24]/20 text-[#FBBF24] ring-1 ring-[#FBBF24]/35 backdrop-blur-md"
                        : "bg-white/[0.14] text-white ring-1 ring-white/20 backdrop-blur-md"
                      : item.gold
                        ? "text-[#FBBF24]/85 hover:bg-[#FBBF24]/10 hover:text-[#FBBF24]"
                        : "text-[#D4D4D8] hover:bg-white/[0.08] hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <form onSubmit={handleSearchSubmit} className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A1A1AA]" />
              <input
                id="header-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search movies, series…"
                aria-label="Search the catalogue"
                className="h-9 w-48 rounded-xl border border-white/15 bg-white/[0.06] pl-8 pr-8 text-xs text-white placeholder-[#A1A1AA] backdrop-blur-md transition-all focus:w-64 focus:border-[#E50936] focus:bg-white/[0.1] focus:outline-none lg:w-64"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-white/15 px-1 text-[10px] text-[#A1A1AA]">
                /
              </kbd>
            </form>

            <Link
              href="/search"
              aria-label="Search"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#D4D4D8] backdrop-blur-md transition-colors hover:border-white/30 hover:bg-white/[0.12] hover:text-white sm:hidden"
            >
              <Search className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={() => {
                if (user) router.push("/notifications");
                else openAuthModal({ mode: "signin", reason: "Sign in to view your notifications." });
              }}
              aria-label="Notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#D4D4D8] backdrop-blur-md transition-colors hover:border-white/30 hover:bg-white/[0.12] hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E50936] px-1 text-[10px] font-bold text-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>

            <Link
              href="/watchlist"
              aria-label="Watchlist"
              className="relative hidden h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#D4D4D8] backdrop-blur-md transition-colors hover:border-white/30 hover:bg-white/[0.12] hover:text-white md:flex"
            >
              <Bookmark className="h-4 w-4" />
              {watchlist.length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E50936] px-1 text-[10px] font-bold text-white">
                  {watchlist.length > 99 ? "99+" : watchlist.length}
                </span>
              )}
            </Link>

            <Link
              href="/following"
              aria-label="Followed series"
              title="Followed series"
              className={`hidden h-9 w-9 items-center justify-center rounded-xl border backdrop-blur-md transition-colors md:flex ${
                pathname === "/following"
                  ? "border-white/30 bg-white/[0.14] text-white"
                  : "border-white/15 bg-white/[0.06] text-[#D4D4D8] hover:border-white/30 hover:bg-white/[0.12] hover:text-white"
              }`}
            >
              <BellRing className="h-4 w-4" />
            </Link>

            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="flex h-9 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-2.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:border-white/30 hover:bg-white/[0.12]"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#E50936]/25 text-[#FF2D55]">
                  {user ? displayName.slice(0, 1).toUpperCase() : <UserIcon className="h-3.5 w-3.5" />}
                </span>
                <span className="hidden max-w-[110px] truncate sm:inline">{user ? displayName : "Sign in"}</span>
                {user && isVip && <Crown className="h-3.5 w-3.5 text-[#FBBF24]" />}
              </button>

              {menuOpen && (
                <div
                  className="absolute right-0 top-11 z-40 w-64 rounded-2xl border border-white/15 bg-[#0A0C14]/85 p-2 shadow-[0_20px_50px_rgba(0,0,0,0.8)] backdrop-blur-2xl"
                  onMouseLeave={() => setMenuOpen(false)}
                >
                  {user ? (
                    <>
                      <div className="border-b border-white/10 px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-bold text-white">{displayName}</span>
                          {isVip && <VipBadge compact />}
                        </div>
                        <div className="truncate text-[11px] text-[#71717A]">{user.email}</div>
                        {isAdmin && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-[#FBBF24]">
                            <ShieldCheck className="h-3 w-3" /> Administrator
                          </span>
                        )}
                      </div>
                      <Link
                        href="/account"
                        onClick={() => setMenuOpen(false)}
                        className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#E4E4E7] hover:bg-white/10"
                      >
                        <UserIcon className="h-3.5 w-3.5" /> Account &amp; Sync
                      </Link>
                      <Link
                        href="/vip"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#FBBF24] hover:bg-[#FBBF24]/10"
                      >
                        <Crown className="h-3.5 w-3.5" /> VIP Membership
                      </Link>
                      <Link
                        href="/notifications"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#E4E4E7] hover:bg-white/10"
                      >
                        <Bell className="h-3.5 w-3.5" /> Notifications
                        {unreadCount > 0 && (
                          <span className="ml-auto rounded-full bg-[#E50936] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {unreadCount}
                          </span>
                        )}
                      </Link>
                      {isAdmin && (
                        <Link
                          href="/admin"
                          onClick={() => setMenuOpen(false)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#FBBF24] hover:bg-white/10"
                        >
                          <LayoutDashboard className="h-3.5 w-3.5" /> Admin Dashboard
                        </Link>
                      )}
                      <Link
                        href="/following"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#E4E4E7] hover:bg-white/10"
                      >
                        <BellRing className="h-3.5 w-3.5" /> Followed Series
                      </Link>
                      <Link
                        href="/requests"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#E4E4E7] hover:bg-white/10"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> My Requests
                      </Link>
                      <Link
                        href="/settings"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#E4E4E7] hover:bg-white/10"
                      >
                        <Settings className="h-3.5 w-3.5" /> Settings
                      </Link>
                      <div className="my-1 h-px bg-white/10" />
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          signOut();
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/15"
                      >
                        <LogOut className="h-3.5 w-3.5" /> Sign out
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="px-3 py-2 text-xs text-[#A1A1AA]">
                        <strong className="block text-white">Browsing as Guest</strong>
                        <span>Read-only catalogue access. Sign in for sync, reviews, and VIP.</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          openAuthModal({ mode: "signin" });
                        }}
                        className="mt-1 flex w-full items-center gap-2 rounded-xl bg-[#E50936] px-3 py-2 text-xs font-semibold text-white"
                      >
                        Sign in
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          openAuthModal({ mode: "register" });
                        }}
                        className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#E4E4E7] hover:bg-white/10"
                      >
                        Create account
                      </button>
                      <Link
                        href="/vip"
                        onClick={() => setMenuOpen(false)}
                        className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#FBBF24] hover:bg-[#FBBF24]/10"
                      >
                        <Crown className="h-3.5 w-3.5" /> Explore VIP
                      </Link>
                      <Link
                        href="/settings"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#E4E4E7] hover:bg-white/10"
                      >
                        <Settings className="h-3.5 w-3.5" /> Settings
                      </Link>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full min-w-0 max-w-[1560px] flex-1 overflow-x-hidden px-4 pb-28 pt-5 md:px-6 md:pb-12">
        {guestBlocked ? (
          <div className="mx-auto my-8 max-w-md rounded-3xl border border-white/15 bg-[#11131A] p-7 text-center shadow-2xl">
            <h1 className="font-display text-xl font-extrabold text-white">Sign in required</h1>
            <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
              Guest browsing is currently disabled by the administrator. Sign in or create an account to browse and stream NovaFilm.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => openAuthModal({ mode: "signin" })}>
                Sign in
              </Button>
              <Button size="sm" variant="secondary" onClick={() => openAuthModal({ mode: "register" })}>
                Create account
              </Button>
            </div>
          </div>
        ) : (
          children
        )}
      </main>

      <footer className="hidden border-t border-white/10 bg-[#0B0D13] py-8 md:block">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-4 px-6 text-xs text-[#71717A]">
          <div>
            <strong className="text-white">NovaFilm</strong> — Independent media discovery &amp; streaming platform.
          </div>
          <div className="flex items-center gap-4">
            <Link href="/browse" className="hover:text-white">Browse</Link>
            <Link href="/vip" className="text-[#FBBF24] hover:underline">VIP</Link>
            <Link href="/watchlist" className="hover:text-white">Watchlist</Link>
            <Link href="/following" className="hover:text-white">Following</Link>
            <Link href="/requests" className="hover:text-white">Requests</Link>
            <Link href="/settings" className="hover:text-white">Settings</Link>
          </div>
        </div>
      </footer>

      <div
        className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <nav
          className="pointer-events-auto grid w-full max-w-md grid-cols-5 items-center gap-1 rounded-2xl border border-white/[0.18] bg-[#0A0C14]/50 p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl backdrop-saturate-150"
          aria-label="Mobile navigation"
        >
          {[
            { href: "/", label: "Home", icon: Home },
            { href: "/browse", label: "Browse", icon: Compass },
            { href: "/search", label: "Search", icon: Search },
            { href: "/watchlist", label: "Library", icon: Bookmark },
            { href: "/vip", label: "VIP", icon: Crown }
          ].map((item) => {
            const active = pathname === item.href;
            const isVipLink = item.href === "/vip";
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`focus-ring flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition-all duration-200 ${
                  active
                    ? isVipLink
                      ? "bg-[#FBBF24]/20 text-[#FBBF24] ring-1 ring-[#FBBF24]/45 backdrop-blur-md"
                      : "bg-[#E50936]/25 text-white ring-1 ring-[#FF2D55]/45 backdrop-blur-md"
                    : isVipLink
                      ? "text-[#FBBF24]/85 hover:bg-white/[0.08] hover:text-[#FBBF24]"
                      : "text-[#D4D4D8] hover:bg-white/[0.08] hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
