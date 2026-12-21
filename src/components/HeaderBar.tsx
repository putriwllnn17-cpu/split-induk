"use client";

import React from "react";

export default function HeaderBar() {
  return (
    <header className="pln-header">
      <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-3 px-6 py-3.5">
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo_pln.png"
            alt="Logo PLN"
            className="pln-logo-img h-11 w-auto object-contain"
          />
          <div>
            <h1 className="text-lg font-bold tracking-tight leading-snug">
              PLN ULP KARANG — SISTEM SPLIT ARSIP INDUK LANGGANAN
            </h1>
            <p className="text-xs opacity-90">
              UP3 Tanjung Karang &bull; Pure Next.js (Client-Side OCR &amp; PDF Split)
            </p>
          </div>
        </div>

        <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
          Siap Digunakan (100% Browser / Tanpa Database)
        </span>
      </div>
      <div className="pln-accent-bar" />
    </header>
  );
}
