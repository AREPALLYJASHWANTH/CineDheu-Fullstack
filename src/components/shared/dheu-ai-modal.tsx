"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ImagePlus, Send, Sparkles, X } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Button, Modal } from "./ui";

interface ChatMessage {
  role: "user" | "bot";
  text: string;
  identifiedTitles?: Array<string | { title?: string }>;
}

export function DheuAiWidget() {
  const { user, authResolved, isAdmin, maintenanceActive, appConfig } = useAuth();
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<"en" | "bn">("en");
  const [input, setInput] = useState("");
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "bot",
      text: "Hi! I am Dheu AI. Ask for movie/series/natok/anime recommendations, help in English or বাংলা, or attach a frame to identify a title."
    }
  ]);

  const guestBlocked = authResolved && !user && appConfig?.featureFlags?.guestBrowsing === false;
  if (appConfig?.featureFlags?.aiEnabled === false || (maintenanceActive && !isAdmin) || guestBlocked) {
    return null;
  }

  const sendMessage = async (textOverride?: string) => {
    const msg = (textOverride ?? input).trim();
    if (!msg && !imageBase64) return;
    const userPrompt = msg || "Identify this title from the attached image.";
    setMessages((prev) => [...prev, { role: "user", text: userPrompt }]);
    if (!textOverride) setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userPrompt,
          language,
          ...(imageBase64 ? { imageBase64 } : {})
        })
      });
      const data = (await res.json()) as {
        reply?: string;
        identifiedTitles?: Array<string | { title?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: "bot", text: data.error?.message || "Dheu AI could not answer right now." }
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: "bot",
            text: data.reply || "I could not find a match.",
            identifiedTitles: data.identifiedTitles
          }
        ]);
      }
      setImageBase64(null);
    } catch {
      setMessages((prev) => [...prev, { role: "bot", text: "Network error reaching Dheu AI." }]);
    } finally {
      setLoading(false);
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setImageBase64(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Dheu AI"
        className="focus-ring fixed bottom-24 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-[#E50936]/40 bg-gradient-to-r from-[#E50936] to-[#B3062A] px-4 py-2.5 text-xs font-bold text-white shadow-2xl shadow-[#E50936]/30 transition-transform hover:scale-105 md:bottom-6 md:right-6"
      >
        <Sparkles className="h-4 w-4" />
        <span>Dheu AI</span>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Dheu AI"
        subtitle="Bilingual recommendations (English / বাংলা) & title identification"
        maxWidth="max-w-xl"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-[#181B25] p-1">
            <button
              type="button"
              onClick={() => setLanguage("en")}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                language === "en" ? "bg-[#E50936] text-white" : "text-[#A1A1AA]"
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage("bn")}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                language === "bn" ? "bg-[#E50936] text-white" : "text-[#A1A1AA]"
              }`}
            >
              বাংলা
            </button>
          </div>
          <span className="text-[11px] text-[#71717A]">Ask about movies, natok, anime, or VIP</span>
        </div>

        <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-white/10 bg-[#08090D] p-3">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                m.role === "user"
                  ? "ml-auto bg-[#E50936] text-white"
                  : "bg-[#181B25] text-[#E4E4E7]"
              }`}
            >
              <p className="whitespace-pre-wrap">{m.text}</p>
              {m.identifiedTitles && m.identifiedTitles.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.identifiedTitles.slice(0, 4).map((t, ti) => {
                    const label = typeof t === "string" ? t : t.title || "";
                    if (!label) return null;
                    return (
                      <Link
                        key={ti}
                        href={`/search?q=${encodeURIComponent(label)}`}
                        onClick={() => setOpen(false)}
                        className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-[#FBBF24] hover:bg-white/20"
                      >
                        Search: {label}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="max-w-[60%] rounded-2xl bg-[#181B25] px-3.5 py-2 text-xs text-[#A1A1AA]">
              Thinking…
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            "Recommend a Bengali movie",
            "What is Panchayat about?",
            "Best thriller anime",
            "How does NovaFilm VIP work?"
          ].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => sendMessage(s)}
              className="rounded-full border border-white/10 bg-[#181B25] px-2.5 py-1 text-[11px] text-[#A1A1AA] hover:border-white/25 hover:text-white"
            >
              {s}
            </button>
          ))}
        </div>

        {imageBase64 && (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-white/10 bg-[#181B25] p-2 text-xs text-[#A1A1AA]">
            <span>Image attached for title identification</span>
            <button type="button" onClick={() => setImageBase64(null)} aria-label="Remove attached image" className="ml-auto text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="mt-3 flex items-center gap-2"
        >
          <label className="focus-ring flex h-10 w-10 flex-none cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-[#181B25] text-[#A1A1AA] hover:text-white" title="Upload image to identify title">
            <ImagePlus className="h-4 w-4" />
            <input type="file" accept="image/*" className="hidden" onChange={handleImageFile} />
          </label>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={500}
            placeholder={language === "bn" ? "ঢেউ এআই-কে জিজ্ঞাসা করুন…" : "Ask Dheu AI…"}
            className="h-10 flex-1 rounded-xl border border-white/10 bg-[#181B25] px-3.5 text-sm text-white placeholder-[#71717A] focus:border-[#E50936] focus:outline-none"
          />
          <Button type="submit" disabled={loading} size="md">
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </Modal>
    </>
  );
}
