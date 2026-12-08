"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ClipboardList,
  Copy,
  Crown,
  Download,
  Eye,
  Film,
  Flag,
  Home,
  LayoutGrid,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Server,
  Shield,
  Sliders,
  Sparkles,
  Tag,
  Users,
  X
} from "lucide-react";
import { mapAuthError, useAuth } from "@/lib/client/auth-context";
import { Button } from "@/components/shared/ui";
import { toast } from "sonner";

const ADMIN_NAV = [
  { group: "Overview", items: [{ href: "/admin", label: "Dashboard", icon: Activity }] },
  {
    group: "VIP & Monetization",
    items: [{ href: "/admin/vip", label: "VIP Membership", icon: Crown }]
  },
  {
    group: "Content",
    items: [
      { href: "/admin/catalogue", label: "Catalogue", icon: Film },
      { href: "/admin/analytics", label: "Playback Analytics", icon: Activity },
      { href: "/admin/content-health", label: "Content Health", icon: Shield },
      { href: "/admin/sections", label: "Sections & Rails", icon: LayoutGrid },
      { href: "/admin/platforms", label: "OTT · Genres · Lang", icon: Tag },
      { href: "/admin/streams", label: "Episodes & Streams", icon: Server },
      { href: "/admin/releases", label: "Releases / OTA", icon: Download },
      { href: "/admin/ai", label: "AI Knowledge", icon: Sparkles }
    ]
  },
  {
    group: "Community",
    items: [
      { href: "/admin/users", label: "Users & Roles", icon: Users },
      { href: "/admin/reviews", label: "Reviews", icon: MessageSquare },
      { href: "/admin/requests", label: "Requests & Reports", icon: Flag },
      { href: "/admin/broadcasts", label: "Broadcasts", icon: Megaphone }
    ]
  },
  {
    group: "System",
    items: [
      { href: "/admin/settings", label: "Settings", icon: Sliders },
      { href: "/admin/audit", label: "Audit Log", icon: ClipboardList }
    ]
  }
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, authResolved, role, authFetch, signInEmail, signOut, setViewAsUser } = useAuth();

  const [serverVerifiedAdmin, setServerVerifiedAdmin] = useState<boolean | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  useEffect(() => {
    if (!authResolved) return;
    if (!user) {
      setServerVerifiedAdmin(false);
      return;
    }
    let cancelled = false;
    authFetch("/api/admin/auth/me", { cache: "no-store" })
      .then(async (res) => {
        if (cancelled) return;
        if (res.ok) {
          const json = await res.json();
          setServerVerifiedAdmin(Boolean(json.isAdmin));
        } else if (res.status === 503) {
          // If server lacks Firebase Admin service account, still respect client verified claim for UI shell
          // while admin endpoints strictly report 503 BLOCKED.
          setServerVerifiedAdmin(role === "admin");
        } else {
          setServerVerifiedAdmin(false);
        }
      })
      .catch(() => {
        if (!cancelled) setServerVerifiedAdmin(role === "admin");
      });
    return () => {
      cancelled = true;
    };
  }, [authResolved, user, role, authFetch]);

  if (!authResolved || (user && serverVerifiedAdmin === null)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08090D] text-xs text-[#A1A1AA]">
        Verifying administrator session…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08090D] px-4 py-12">
        <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#11131A] p-7 shadow-2xl">
          <div className="mb-4 flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/novafilm-logo.jpg" alt="NovaFilm logo" className="h-9 w-9 rounded-xl object-cover ring-1 ring-white/20" />
            <div>
              <h1 className="font-display text-lg font-extrabold text-white">NovaFilm Admin</h1>
              <p className="text-[11px] text-[#71717A]">Firebase Auth + verified admin custom claim</p>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setLoginError("");
              setLoginLoading(true);
              try {
                await signInEmail(email.trim(), password);
                toast.success("Signed in");
              } catch (err) {
                setLoginError(mapAuthError(err));
              } finally {
                setLoginLoading(false);
              }
            }}
            className="space-y-3"
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
            {loginError && (
              <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-2.5 text-xs text-[#FCA5A5]">
                {loginError}
              </div>
            )}
            <Button type="submit" disabled={loginLoading} className="w-full">
              {loginLoading ? "Signing in…" : "Sign in to Admin Dashboard"}
            </Button>
          </form>

          <div className="mt-4 flex justify-between text-xs">
            <Link href="/" className="text-[#A1A1AA] hover:text-white">
              ← Back to User Panel
            </Link>
            <Link href="/forgot-password" className="text-[#A1A1AA] hover:text-white">
              Forgot password?
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!serverVerifiedAdmin || role !== "admin") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#08090D] px-4 py-12 text-center">
        <div className="w-full max-w-md rounded-3xl border border-[#EF4444]/30 bg-[#11131A] p-7">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EF4444]/15 text-[#EF4444]">
            <Shield className="h-6 w-6" />
          </div>
          <h1 className="font-display text-2xl font-extrabold text-white">Admin Access Required</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
            Signed in as <strong className="text-white">{user.email}</strong>, which does not carry the verified{" "}
            <code className="text-white">admin</code> custom claim.
          </p>
          <code className="mt-4 block break-all rounded-xl border border-white/10 bg-[#08090D] p-3 text-left text-[11px] text-[#A1A1AA]">
            UID: {user.uid}
          </code>
          <p className="mt-3 text-[11px] text-[#71717A]">
            Project owner? Run: <code>node scripts/bootstrap-admin.mjs {user.email || user.uid}</code>
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                navigator.clipboard?.writeText(user.uid);
                toast.success("UID copied");
              }}
            >
              <Copy className="h-3.5 w-3.5" /> Copy UID
            </Button>
            <Link href="/">
              <Button size="sm">
                <Home className="h-3.5 w-3.5" /> User Panel
              </Button>
            </Link>
            <Button size="sm" variant="ghost" onClick={signOut}>
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 border-b border-white/10 px-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/novafilm-logo.jpg" alt="NovaFilm logo" className="h-8 w-8 rounded-xl object-cover ring-1 ring-white/20" />
        <span className="font-display text-base font-extrabold text-white">
          Nova<span className="text-[#E50936]">Film</span>
        </span>
        <span className="ml-auto rounded-md border border-[#E50936]/35 bg-[#E50936]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#FF6B86]">
          Admin
        </span>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Admin navigation">
        {ADMIN_NAV.map((group) => (
          <div key={group.group} className="space-y-1">
            <div className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-[#71717A]">
              {group.group}
            </div>
            {group.items.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setDrawerOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[#E50936] text-white shadow-lg shadow-[#E50936]/20"
                      : "text-[#A1A1AA] hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="space-y-2 border-t border-white/10 p-3">
        <button
          type="button"
          onClick={() => {
            setViewAsUser(true);
            router.push("/");
          }}
          className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-[#181B25] px-3 py-2 text-xs font-semibold text-[#D4D4D8] hover:text-white"
        >
          <Eye className="h-3.5 w-3.5" /> View as User
        </button>
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-white">{user.displayName || "Admin"}</div>
            <div className="truncate text-[10px] text-[#71717A]">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={signOut}
            aria-label="Sign out"
            className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-clip bg-[#08090D]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 flex-none border-r border-white/10 bg-[#0B0D13] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72 border-r border-white/10 bg-[#0B0D13]">{sidebarContent}</div>
          <div className="flex-1 bg-black/70" onClick={() => setDrawerOpen(false)} />
        </div>
      )}

      <div className="flex w-full min-w-0 flex-1 flex-col overflow-x-clip">
        <header className="sticky top-0 z-20 flex h-16 w-full items-center justify-between gap-2 border-b border-white/10 bg-[#08090D]/55 px-4 backdrop-blur-2xl md:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              aria-label="Toggle admin menu"
              className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white backdrop-blur-md lg:hidden"
            >
              {drawerOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <span className="truncate font-display text-sm font-bold text-white">NovaFilm Administration</span>
          </div>
          <div className="flex flex-none items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setViewAsUser(true);
                router.push("/");
              }}
            >
              <Eye className="h-3.5 w-3.5" /> View as User
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 overflow-x-clip p-4 pb-24 md:p-6 md:pb-12">{children}</main>

        {/* Mobile Bottom Bar */}
        <nav className="fixed bottom-0 left-0 right-0 z-20 grid w-full grid-cols-5 border-t border-white/15 bg-[#0A0C14]/75 py-1.5 backdrop-blur-2xl lg:hidden">
          {[
            { href: "/admin", label: "Overview", icon: Activity },
            { href: "/admin/vip", label: "VIP", icon: Crown },
            { href: "/admin/catalogue", label: "Catalog", icon: Film },
            { href: "/admin/users", label: "Users", icon: Users },
            { href: "/admin/settings", label: "Settings", icon: Sliders }
          ].map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center gap-0.5 py-1 text-[10px] font-semibold ${
                  active ? "text-[#E50936]" : "text-[#71717A]"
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
