"use client";

import React, { useState } from "react";

interface ZoomModalProps {
  imageUrl: string | null;
  onClose: () => void;
}

export default function ZoomModal({ imageUrl, onClose }: ZoomModalProps) {
  const [scale, setScale] = useState(1);
  const [origin, setOrigin] = useState("center center");

  if (!imageUrl) return null;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setOrigin(`${x}% ${y}%`);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    setScale((prev) => {
      const next = e.deltaY < 0 ? prev + 0.25 : prev - 0.25;
      return Math.min(Math.max(next, 1), 4);
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/80 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setScale(1);
          onClose();
        }
      }}
    >
      <div
        className="relative max-h-[92vh] max-w-[92vw] overflow-hidden rounded-xl bg-white shadow-2xl"
        onMouseMove={handleMouseMove}
        onMouseEnter={() => setScale((s) => (s === 1 ? 1.8 : s))}
        onMouseLeave={() => setScale(1)}
        onWheel={handleWheel}
      >
        <button
          type="button"
          onClick={() => {
            setScale(1);
            onClose();
          }}
          className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/70 text-lg text-white hover:bg-slate-900 cursor-pointer"
        >
          &times;
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt="Zoom Page"
          style={{
            transform: `scale(${scale})`,
            transformOrigin: origin,
          }}
          className="max-h-[86vh] w-auto object-contain transition-transform duration-100"
        />
        <div className="bg-slate-900/85 px-4 py-1.5 text-center text-xs text-white">
          Arahkan kursor untuk zoom detail &bull; Scroll untuk atur perbesaran &bull; Klik luar untuk tutup
        </div>
      </div>
    </div>
  );
}
