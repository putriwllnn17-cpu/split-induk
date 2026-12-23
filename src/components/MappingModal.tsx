"use client";

import React, { useEffect, useState } from "react";
import {
  CustomerFileItem,
  DOC_CATEGORY_CONFIG,
  IdpelValidation,
  KINDS,
} from "@/types/ail";
import {
  formatPageNumbers,
  parsePageRangeStr,
  validateIdpelLocal,
} from "@/lib/ailHelpers";
import {
  renderAllPdfThumbnails,
  renderPdfPageToDataUrl,
} from "@/lib/pdfEngine";

interface MappingModalProps {
  customer: CustomerFileItem | null;
  onClose: () => void;
  onSaveMapping: (
    pageMap: Record<string, number[]>,
    idpel: string,
    idpelValidation: IdpelValidation
  ) => void;
  onSplitCustomer: (
    pageMap: Record<string, number[]>,
    idpel: string,
    idpelValidation: IdpelValidation
  ) => void;
  onRenameCustomer: (newName: string) => void;
  onZoomPage: (imageUrl: string) => void;
}

export default function MappingModal({
  customer,
  onClose,
  onSaveMapping,
  onSplitCustomer,
  onRenameCustomer,
  onZoomPage,
}: MappingModalProps) {
  const [idpelInput, setIdpelInput] = useState(() => customer?.idpel || "");
  const [idpelStatus, setIdpelStatus] = useState<IdpelValidation>(() =>
    customer?.idpel_validation || validateIdpelLocal(customer?.idpel || "")
  );
  const [mapStrings, setMapStrings] = useState<Record<string, string>>(() => {
    const nextMap: Record<string, string> = {};
    const srcMap = customer?.pageMap || customer?.classification?.page_map || {};
    KINDS.forEach((k) => {
      nextMap[k] = formatPageNumbers(srcMap[k]);
    });
    return nextMap;
  });
  const [thumbs, setThumbs] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!customer) return;
    let cancelled = false;

    void renderAllPdfThumbnails(
      customer.file,
      0.55,
      (page, url) => {
        if (!cancelled) {
          setThumbs((prev) => ({ ...prev, [page]: url }));
        }
      },
      () => cancelled
    );

    return () => {
      cancelled = true;
    };
  }, [customer]);

  if (!customer) return null;

  const buildPageMapObject = (): Record<string, number[]> => {
    const result: Record<string, number[]> = {};
    KINDS.forEach((k) => {
      const pages = parsePageRangeStr(mapStrings[k] || "");
      if (pages.length > 0) {
        result[k] = pages;
      }
    });
    return result;
  };

  const handleIdpelChange = (val: string) => {
    setIdpelInput(val);
    setIdpelStatus(validateIdpelLocal(val));
  };

  const handleRenamePrompt = () => {
    const next = window.prompt(
      "Masukkan nama pelanggan baru:",
      customer.customer_name
    );
    if (next && next.trim() && next.trim() !== customer.customer_name) {
      onRenameCustomer(next.trim());
    }
  };

  const handleOpenZoom = async (page: number) => {
    const hiRes = await renderPdfPageToDataUrl(customer.file, page, 1.8);
    if (hiRes) onZoomPage(hiRes);
  };

  const ambiguousKinds = customer.classification?.ambiguous_kinds || [];
  const needsVerification = customer.classification?.needs_verification;
  const ktpStatusMessage = customer.classification?.ktp_status_message;
  const mappingSummary = customer.classification?.mapping_summary || [];
  const pjbtlNumber = customer.classification?.pjbtl_number;
  const totalPages = customer.page_count || 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-xl border border-neutral-200">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="text-sm font-semibold text-neutral-900">
              Review Halaman: {customer.customer_name}
            </h3>
            <button
              type="button"
              onClick={handleRenamePrompt}
              className="rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
            >
              Ubah Nama
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xl leading-none text-neutral-400 hover:text-neutral-700 cursor-pointer"
          >
            &times;
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {ktpStatusMessage && (
            <div
              className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
                ktpStatusMessage.includes("KTP DITEMUKAN")
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : ktpStatusMessage.includes("BA sebagai pengganti")
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
            >
              Status KTP: {ktpStatusMessage}
            </div>
          )}

          {(ambiguousKinds.length > 0 || needsVerification) && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1">
              {needsVerification && (
                <div>
                  <strong>Perlu Verifikasi:</strong> Terdapat kode TUL yang tidak sesuai dengan judul/isi halaman. Mohon periksa tabel mapping di bawah.
                </div>
              )}
              {ambiguousKinds.length > 0 && (
                <div>
                  <strong>Peringatan Ambigu:</strong> Jenis dokumen berikut memiliki &gt;1 lembar:{" "}
                  <code>{ambiguousKinds.join(", ")}</code>. Mohon verifikasi halaman di bawah.
                </div>
              )}
            </div>
          )}

          {/* IDPEL Validation Box */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="min-w-[160px]">
                <div className="text-xs font-bold text-[var(--pln-blue)]">
                  Nomor IDPEL (12 Digit)
                </div>
                <div className="text-[11px] text-slate-500">
                  IDPEL, No. Agenda, Tarif/Daya &amp; Layanan
                </div>
              </div>
              <input
                type="text"
                className="pln-input max-w-[240px] font-mono font-bold"
                maxLength={24}
                placeholder="cth: 171001234567"
                value={idpelInput}
                onChange={(e) => handleIdpelChange(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  idpelStatus.is_valid
                    ? "bg-emerald-100 text-emerald-800"
                    : idpelStatus.is_present
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {idpelStatus.message}
              </span>
              {pjbtlNumber && (
                <span className="rounded bg-neutral-200 px-2 py-0.5 text-[11px] font-semibold text-neutral-800">
                  PJBTL: {pjbtlNumber}
                </span>
              )}
              {customer.no_agenda && (
                <span className="rounded bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                  Agenda: {customer.no_agenda}
                </span>
              )}
              {customer.tarif_daya && (
                <span className="rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                  Tarif/Daya: {customer.tarif_daya}
                </span>
              )}
              {customer.jenis_layanan && (
                <span className="rounded bg-teal-100 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                  Layanan: {customer.jenis_layanan}
                </span>
              )}
            </div>
          </div>

          {/* Tabel Hasil Mapping Kode TUL & PJBTL */}
          {mappingSummary.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-neutral-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-medium text-neutral-500">
                    <th className="px-3 py-2">Nama Dokumen</th>
                    <th className="px-3 py-2">Kode Terdeteksi</th>
                    <th className="px-3 py-2">Halaman</th>
                    <th className="px-3 py-2">Keyakinan</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {mappingSummary.map((row) => (
                    <tr key={row.kind}>
                      <td className="px-3 py-2 font-medium text-neutral-900">
                        {row.kind}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-neutral-600">
                        {row.detected_code}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-neutral-700">
                        {row.pages.length > 0
                          ? `Hal ${formatPageNumbers(row.pages)}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-neutral-600">
                        {row.confidence}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                            row.status === "Berhasil"
                              ? "bg-emerald-50 text-emerald-700"
                              : row.status === "Fallback BA"
                              ? "bg-sky-50 text-sky-700"
                              : row.status === "Perlu Verifikasi"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-neutral-100 text-neutral-500"
                          }`}
                        >
                          {row.status}
                        </span>
                        {row.note && (
                          <div className="mt-0.5 text-[10px] text-neutral-500">
                            {row.note}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Thumbnails Grid */}
          <div>
            <h4 className="text-xs font-bold text-[var(--pln-teal-dark)] mb-2">
              Pratinjau Halaman Master (Klik gambar untuk memperbesar):
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => {
                const pageInfo = customer.classification?.pages?.find(
                  (p) => p.page === page
                );
                const thumbUrl = thumbs[page];

                return (
                  <div
                    key={page}
                    onClick={() => handleOpenZoom(page)}
                    title={pageInfo?.reason || ""}
                    className="group cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-white p-1.5 shadow-sm transition hover:border-[var(--pln-teal)] hover:shadow-md"
                  >
                    {thumbUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={thumbUrl}
                        alt={`Halaman ${page}`}
                        className="h-36 w-full rounded object-contain bg-slate-100"
                      />
                    ) : (
                      <div className="flex h-36 w-full items-center justify-center rounded bg-slate-100 text-[11px] text-slate-400">
                        Memuat...
                      </div>
                    )}
                    <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px]">
                      <span className="font-bold text-slate-700">Hal {page}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          pageInfo?.kind === "UNKNOWN"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-[var(--pln-teal-dark)]"
                        }`}
                      >
                        {pageInfo?.kind || "?"}
                      </span>
                    </div>
                    {pageInfo?.detected_code && pageInfo.detected_code !== "-" && (
                      <div className="mt-0.5 truncate text-[9px] text-neutral-500">
                        {pageInfo.detected_code}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Page Mapping Inputs per Category */}
          <div>
            <h4 className="text-xs font-bold text-[var(--pln-teal-dark)] mb-2">
              Konfigurasi Halaman Per Kategori &amp; Jenis Dokumen (Contoh format: 1, 3-5):
            </h4>
            <div className="space-y-3">
              {DOC_CATEGORY_CONFIG.filter((c) => c.code !== "ARSIP_MASTER").map(
                (cat) => (
                  <div
                    key={cat.code}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                  >
                    <div className="mb-2 text-xs font-bold text-slate-700">
                      {cat.label}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                      {cat.kinds.map((kind) => (
                        <div key={kind}>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {kind}
                          </label>
                          <input
                            type="text"
                            className="pln-input py-1.5 text-xs"
                            placeholder="cth: 1, 3-4"
                            value={mapStrings[kind] || ""}
                            onChange={(e) =>
                              setMapStrings((prev) => ({
                                ...prev,
                                [kind]: e.target.value,
                              }))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-300 bg-white px-4 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={() =>
              onSaveMapping(buildPageMapObject(), idpelInput.trim(), idpelStatus)
            }
            className="rounded-lg border border-neutral-300 bg-white px-4 py-1.5 text-xs font-medium text-neutral-900 hover:bg-neutral-100 cursor-pointer"
          >
            Simpan Mapping
          </button>
          <button
            type="button"
            onClick={() =>
              onSplitCustomer(buildPageMapObject(), idpelInput.trim(), idpelStatus)
            }
            className="rounded-lg bg-[var(--pln-teal)] px-4 py-1.5 text-xs font-medium text-white hover:bg-[var(--pln-teal-dark)] cursor-pointer"
          >
            Split Pelanggan Ini
          </button>
        </div>
      </div>
    </div>
  );
}
