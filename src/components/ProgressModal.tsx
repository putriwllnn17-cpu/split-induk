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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-xl rounded-xl bg-white shadow-xl border border-neutral-200 overflow-hidden">
        <div className="border-b border-neutral-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-neutral-900">
            {finished ? "Pemrosesan Selesai" : "Memproses Dokumen..."}
          </h3>
        </div>
        <div className="p-5 space-y-3">
          <div className="flex justify-between text-xs text-neutral-600">
            <span>{statusText}</span>
            <span className="tabular-nums font-medium">{percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200">
            <div
              className="h-full bg-[var(--pln-teal)] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
            />
          </div>
          <div className="console-log">
            {logs.length === 0 ? (
              <div className="text-neutral-400">Menunggu proses...</div>
            ) : (
              logs.map((line, i) => <div key={i}>{line}</div>)
            )}
          </div>
        </div>
        {finished && (
          <div className="flex justify-end border-t border-neutral-200 bg-neutral-50 px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-neutral-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
