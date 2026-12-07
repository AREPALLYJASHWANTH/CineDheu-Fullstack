"use client";

import React, { useEffect, useState } from "react";
import { RefreshCw, Shield, ShieldCheck, UserX } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner, VipBadge } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AdminUsersPage() {
  const { authFetch, user: self } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/users", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load users.");
      setUsers(json.users || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleStatus = async (u: any) => {
    const next = u.accountStatus === "active" ? "suspended" : "active";
    setBusyUid(u.uid);
    try {
      const res = await authFetch(`/api/admin/users/${encodeURIComponent(u.uid)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountStatus: next })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Status change failed.");
      toast.success(`Account ${next}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusyUid(null);
    }
  };

  const toggleRoleClaim = async (u: any) => {
    const nextRole = u.role === "admin" ? "user" : "admin";
    setBusyUid(u.uid);
    try {
      const res = await authFetch(`/api/admin/users/${encodeURIComponent(u.uid)}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Role change failed.");
      toast.success(`Authoritative Firebase custom claim set to ${nextRole}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Role update failed.");
    } finally {
      setBusyUid(null);
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Users error" message={error} onRetry={load} />;

  const filtered = users.filter((u) => {
    if (!search) return true;
    return `${u.displayName} ${u.email} ${u.uid} ${u.role} ${u.membershipType}`.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Users &amp; Roles</h1>
          <p className="text-xs text-[#A1A1AA]">
            Two-role enforcement (<code>user</code> / <code>admin</code>) via server Firebase Admin SDK custom claims + token revocation.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
      </div>

      <Card className="space-y-4">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, UID…"
          className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-[#71717A]">
                <th className="px-3 py-2.5">User</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">VIP</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.map((u) => (
                <tr key={u.uid} className="hover:bg-white/5">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-white">{u.displayName || "Unnamed"}</div>
                    <div className="text-[11px] text-[#71717A]">{u.email || u.uid}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={u.role === "admin" ? "primary" : "default"}>{u.role}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    {u.membershipType === "VIP" ? <VipBadge compact /> : <Badge>FREE</Badge>}
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={u.accountStatus === "active" ? "green" : "red"}>{u.accountStatus}</Badge>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyUid === u.uid || u.uid === self?.uid}
                        onClick={() => toggleRoleClaim(u)}
                        title="Set Firebase Auth custom claim"
                      >
                        {u.role === "admin" ? <Shield className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                        {u.role === "admin" ? "Demote" : "Make Admin"}
                      </Button>
                      <Button
                        size="sm"
                        variant={u.accountStatus === "active" ? "danger" : "secondary"}
                        disabled={busyUid === u.uid || u.uid === self?.uid}
                        onClick={() => toggleStatus(u)}
                      >
                        <UserX className="h-3.5 w-3.5" />
                        {u.accountStatus === "active" ? "Suspend" : "Activate"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
