"use client";

import React from "react";

export default function HeaderBar() {
  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo_pln.png"
            alt="Logo PLN"
            className="pln-logo-img"
          />
          <div className="h-4 w-px bg-neutral-200" />
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold tracking-tight text-neutral-900">
              Split Dokumen AIL
            </span>
            <span className="hidden sm:inline text-xs text-neutral-400">
              PLN ULP Karang
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          <span>Local Browser Processing</span>
        </div>
      </div>
    </header>
  );
}
