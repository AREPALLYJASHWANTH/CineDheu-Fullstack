"use client";

import React, { useState } from "react";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Button, Modal } from "@/components/shared/ui";
import { toast } from "sonner";

export function RequestTitleModal({
  open,
  onClose,
  initialTitle = "",
  onSubmitted
}: {
  open: boolean;
  onClose: () => void;
  initialTitle?: string;
  onSubmitted?: () => void;
}) {
  const { authFetch } = useAuth();
  const [title, setTitle] = useState(initialTitle);
  const [mediaType, setMediaType] = useState<"movie" | "series" | "natok" | "anime">("movie");
  const [language, setLanguage] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  React.useEffect(() => {
    if (open && initialTitle) setTitle(initialTitle);
  }, [open, initialTitle]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      const res = await authFetch("/api/user/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "request",
          title: title.trim(),
          mediaType,
          language: language.trim(),
          notes: notes.trim()
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Could not submit request.");
      toast.success("Title requested! Sign-in inbox will notify you when it's added.");
      setTitle("");
      setLanguage("");
      setNotes("");
      onClose();
      onSubmitted?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Request a Movie or Series"
      subtitle="Can't find what you're looking for? Tell our catalogue team."
    >
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block font-semibold text-[#A1A1AA]">Title Name *</label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Dune: Part Two (2024)"
            className="w-full rounded-xl border border-white/15 bg-[#181B25] px-3 py-2 text-sm text-white focus:border-[#E50936] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Type</label>
            <select
              value={mediaType}
              onChange={(e) => setMediaType(e.target.value as any)}
              className="w-full rounded-xl border border-white/15 bg-[#181B25] px-3 py-2 text-xs text-white outline-none"
            >
              <option value="movie">Movie</option>
              <option value="series">Series</option>
              <option value="natok">Bengali Natok</option>
              <option value="anime">Anime</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Preferred Audio</label>
            <input
              type="text"
              maxLength={60}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder="e.g., Hindi, Bangla, English"
              className="w-full rounded-xl border border-white/15 bg-[#181B25] px-3 py-2 text-xs text-white outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block font-semibold text-[#A1A1AA]">Notes (Optional)</label>
          <textarea
            rows={2}
            maxLength={500}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Release year, actor, or season details..."
            className="w-full rounded-xl border border-white/15 bg-[#181B25] p-2.5 text-xs text-white outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={submitting}>
            <Sparkles className="h-3.5 w-3.5" /> {submitting ? "Sending…" : "Submit Request"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
