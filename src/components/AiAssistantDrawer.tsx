"use client";

import React, { useState } from "react";
import { X, Send, Sparkles, CheckCircle2 } from "lucide-react";
import type { AnalysisResponse, HeatmapMode } from "@/types/building";
import { trackEvent } from "./PostHogProvider";

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  analysis: AnalysisResponse;
  activeView: "baseline" | "variant";
  selectedZoneId: string;
  heatmapMode: HeatmapMode;
  isCustomCsv: boolean;
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  mode?: string;
}

const QUICK_PROMPTS = [
  "Analyze top energy drivers",
  "Prioritize QA validation fixes",
  "Explain the selected room in plain English",
  "Draft 5-bullet project handover summary",
];

export function AiAssistantDrawer({
  open,
  onClose,
  analysis,
  activeView,
  selectedZoneId,
  heatmapMode,
  isCustomCsv,
}: AiAssistantDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Engineering Copilot ready. I always see your live Python results, active sliders, selected room, and any uploaded CSV (zero invented math). Ask me anything about the building or how the app works.",
      mode: "live-context",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  async function ask(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;

    const historyToSend = messages.slice(1).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");
    setLoading(true);
    trackEvent("ces_copilot_prompt", {
      active_view: activeView,
      selected_zone: selectedZoneId,
      heatmap_mode: heatmapMode,
      is_custom_csv: isCustomCsv,
    });

    try {
      const resp = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: trimmed,
          history: historyToSend,
          analysis,
          activeView,
          selectedZoneId,
          heatmapMode,
          isCustomCsv,
        }),
      });
      const data = await resp.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.reply || data.error || "Unable to generate response.",
          mode: data.mode,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Connection error calling /api/assistant." },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md border-l border-slate-200 bg-white shadow-2xl flex flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50">
        <div>
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              AI Engineering Copilot
            </h3>
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
            <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
            Live sync: {isCustomCsv ? "Custom CSV" : "Sample"} · {activeView} · {selectedZoneId} · {heatmapMode}
          </p>
        </div>
        <button
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 cursor-pointer"
          aria-label="Close AI Copilot"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Prompts */}
      <div className="border-b border-slate-100 p-3 flex flex-wrap gap-1.5 bg-white">
        {QUICK_PROMPTS.map((qp) => (
          <button
            key={qp}
            onClick={() => ask(qp)}
            disabled={loading}
            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-900 transition-colors cursor-pointer"
          >
            {qp}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
              m.role === "user"
                ? "ml-8 bg-slate-900 text-white"
                : "mr-4 bg-white border border-slate-200 text-slate-800 shadow-xs"
            }`}
          >
            {m.text}
            {m.mode && (
              <div className="mt-1.5 pt-1 border-t border-slate-100 text-[10px] font-mono text-slate-400">
                Source: {m.mode}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="text-xs text-slate-500 font-mono animate-pulse">
            Analyzing live building data…
          </div>
        )}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="border-t border-slate-200 p-3 flex gap-2 bg-white"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask anything about rooms, CSV data, upgrades…"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
