"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Compass } from "lucide-react";
import { mapAuthError, useAuth } from "@/lib/client/auth-context";
import { Button } from "@/components/shared/ui";
import { toast } from "sonner";

export default function RegisterPage() {
  const router = useRouter();
  const { user, appConfig, registerEmail } = useAuth();
  const guestAllowed = appConfig?.featureFlags?.guestBrowsing !== false;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await registerEmail(name.trim(), email.trim(), password);
      toast.success("Account created! Check your email for verification.");
      router.replace("/");
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#11131A] p-7 shadow-2xl">
        <h1 className="font-display text-2xl font-extrabold text-white">Create account</h1>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          Sync your watchlist, progress, reviews, and VIP membership across devices.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="reg-name">
              Display name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="reg-email">
              Email address
            </label>
            <input
              id="reg-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="reg-pass">
              Password
            </label>
            <input
              id="reg-pass"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
          </div>
          {error && (
            <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-2.5 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "Creating account…" : "Create account"}
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-[#A1A1AA]">
          <Link href="/login" className="hover:text-white">Already have an account? Sign in</Link>
          {guestAllowed && (
            <Link href="/" className="inline-flex items-center gap-1 hover:text-white">
              <Compass className="h-3.5 w-3.5" /> Guest mode
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
