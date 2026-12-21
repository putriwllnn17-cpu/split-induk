"use client";

import React from "react";

interface ProgressModalProps {
  open: boolean;
  statusText: string;
  percent: number;
  logs: string[];
  finished: boolean;
  onClose: () => void;
}

export default function ProgressModal({
  open,
  statusText,
  percent,
  logs,
  finished,
  onClose,
}: ProgressModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-base font-bold text-[var(--pln-teal-dark)]">
            Eksekusi Batch Split {finished ? "Selesai" : "Sedang Berjalan..."}
          </h3>
        </div>
        <div className="p-5 space-y-3">
          <div className="flex justify-between text-xs font-semibold text-slate-700">
            <span>{statusText}</span>
            <span>{percent}%</span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full bg-[var(--pln-teal)] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
            />
          </div>
          <h4 className="text-xs font-semibold text-slate-500 pt-1">
            Log Eksekusi Real-time:
          </h4>
          <div className="console-log">
            {logs.length === 0 ? (
              <div className="text-slate-400">Menunggu log dari server...</div>
            ) : (
              logs.map((line, i) => <div key={i}>{line}</div>)
            )}
          </div>
        </div>
        {finished && (
          <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-700 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Tutup Dialog
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
