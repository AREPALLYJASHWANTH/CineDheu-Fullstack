"use client";

import React, { useState } from "react";
import Link from "next/link";
import { mapAuthError, useAuth } from "@/lib/client/auth-context";
import { Button } from "@/components/shared/ui";
import { toast } from "sonner";

export default function ForgotPasswordPage() {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await resetPassword(email.trim());
      setSent(true);
      toast.success("Password reset link sent.");
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#11131A] p-7 shadow-2xl">
        <h1 className="font-display text-2xl font-extrabold text-white">Reset password</h1>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          Enter your registered email address and we will send a password reset link.
        </p>

        {sent ? (
          <div className="mt-5 rounded-2xl border border-[#10B981]/30 bg-[#10B981]/10 p-4 text-xs text-[#6EE7B7]">
            Reset email sent to <strong className="break-all">{email}</strong>. Check your inbox and spam folder.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-white/10 bg-[#181B25] px-3.5 py-2.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
            {error && (
              <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-2.5 text-xs text-[#FCA5A5]">
                {error}
              </div>
            )}
            <Button type="submit" disabled={loading} className="w-full">
              {loading ? "Sending…" : "Send reset link"}
            </Button>
          </form>
        )}

        <div className="mt-4 text-center text-xs">
          <Link href="/login" className="text-[#A1A1AA] hover:text-white">
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
