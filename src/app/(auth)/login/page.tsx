"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Compass } from "lucide-react";
import { mapAuthError, useAuth } from "@/lib/client/auth-context";
import { Button } from "@/components/shared/ui";
import { toast } from "sonner";

function LoginFormInner() {
  const router = useRouter();
  const params = useSearchParams();
  const returnTo = params.get("next") || "/";
  const { user, role, signInEmail, signInGoogle } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) {
      if (role === "admin") router.replace("/admin");
      else router.replace(returnTo.startsWith("/") ? returnTo : "/");
    }
  }, [user, role, router, returnTo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await signInEmail(email.trim(), password);
      toast.success("Signed in");
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#11131A] p-7 shadow-2xl">
        <Link href="/" className="mb-5 inline-flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#FF2D55] to-[#B3062A]">
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-white">
              <path d="M8 5.5v13l11-6.5-11-6.5Z" />
            </svg>
          </span>
          <span className="font-display text-xl font-extrabold text-white">
            Cine<span className="text-[#E50936]">Dheu</span>
          </span>
        </Link>

        <h1 className="font-display text-2xl font-extrabold text-white">Sign in</h1>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          Sign in with your CineDheu Firebase account or continue browsing as a guest.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="login-email">
              Email address
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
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
            {loading ? "Signing in…" : "Sign in"}
          </Button>
        </form>

        <div className="mt-3 flex items-center justify-between text-xs text-[#A1A1AA]">
          <Link href="/forgot-password" className="hover:text-white">Forgot password?</Link>
          <Link href="/register" className="text-white hover:underline">Create account</Link>
        </div>

        <div className="my-4 flex items-center gap-3 text-[11px] text-[#71717A]">
          <span className="h-px flex-1 bg-white/10" />
          <span>or</span>
          <span className="h-px flex-1 bg-white/10" />
        </div>

        <div className="space-y-2">
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={async () => {
              try {
                await signInGoogle();
              } catch (err) {
                setError(mapAuthError(err));
              }
            }}
          >
            Continue with Google
          </Button>
          <Link href="/" className="block">
            <Button type="button" variant="ghost" className="w-full">
              <Compass className="h-4 w-4" /> Continue as Guest
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[#A1A1AA]">Loading…</div>}>
      <LoginFormInner />
    </Suspense>
  );
}
