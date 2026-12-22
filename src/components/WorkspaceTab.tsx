"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CustomerFileItem,
  DOC_CATEGORY_CONFIG,
  DOC_FILTER_CONFIG,
  NamingMode,
  NamingOptionsPayload,
} from "@/types/ail";
import { buildLocalPreviewName, formatBytes } from "@/lib/ailHelpers";
import {
  computeFileSha256,
  downloadCustomerOrBatchZip,
  downloadMarkdownReport,
  exportExcelSummary,
  getPdfPageCount,
} from "@/lib/pdfEngine";

interface WorkspaceTabProps {
  customers: CustomerFileItem[];
  setCustomers: React.Dispatch<React.SetStateAction<CustomerFileItem[]>>;
  namingOptions: NamingOptionsPayload;
  setNamingOptions: React.Dispatch<React.SetStateAction<NamingOptionsPayload>>;
  includeMaster: boolean;
  setIncludeMaster: (v: boolean) => void;
  autoFallback: boolean;
  setAutoFallback: (v: boolean) => void;
  allowDuplicate: boolean;
  setAllowDuplicate: (v: boolean) => void;
  selectedKinds: string[];
  setSelectedKinds: React.Dispatch<React.SetStateAction<string[]>>;
  onOpenMappingModal: (idx: number) => void;
  onClassifyRow: (idx: number) => Promise<void>;
  onSplitRow: (idx: number) => Promise<void>;
  onClassifyAll: () => Promise<void>;
  onStartBatchSplit: () => Promise<void>;
}

export default function WorkspaceTab({
  customers,
  setCustomers,
  namingOptions,
  setNamingOptions,
  includeMaster,
  setIncludeMaster,
  autoFallback,
  setAutoFallback,
  allowDuplicate,
  setAllowDuplicate,
  selectedKinds,
  setSelectedKinds,
  onOpenMappingModal,
  onClassifyRow,
  onSplitRow,
  onClassifyAll,
  onStartBatchSplit,
}: WorkspaceTabProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [docMenuOpen, setDocMenuOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const docMenuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (docMenuRef.current && !docMenuRef.current.contains(e.target as Node)) {
        setDocMenuOpen(false);
      }
    };
    document.addEventListener("click", handleOutside);
    return () => document.removeEventListener("click", handleOutside);
  }, []);

  const ingestFiles = async (fileList: FileList | File[]) => {
    const pdfs = Array.from(fileList).filter((f) =>
      f.name.toLowerCase().endsWith(".pdf")
    );
    if (pdfs.length === 0) {
      alert("Tidak ada file PDF yang dipilih.");
      return;
    }

    setLoadingFiles(true);
    try {
      const seenHashes = new Map<string, string>();
      customers.forEach((c) => seenHashes.set(c.sha256, c.filename));

      const newItems: CustomerFileItem[] = [];
      for (const file of pdfs) {
        const [sha256, pageCount] = await Promise.all([
          computeFileSha256(file),
          getPdfPageCount(file).catch(() => 0),
        ]);
        const dupOf = seenHashes.get(sha256);
        if (!dupOf) {
          seenHashes.set(sha256, file.name);
        }
        const customerName = file.name.replace(/\.pdf$/i, "").trim();

        newItems.push({
          id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
          file,
          customer_name: customerName,
          filename: file.name,
          size_bytes: file.size,
          sha256,
          page_count: pageCount,
          is_duplicate: Boolean(dupOf),
          duplicate_of: dupOf,
          classification: null,
          pageMap: null,
          splitBlobs: null,
          status: "pending",
        });
      }

      setCustomers((prev) => [...prev, ...newItems]);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Gagal membaca file PDF");
    } finally {
      setLoadingFiles(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      void ingestFiles(e.dataTransfer.files);
    }
  };

  const handleNamingModeChange = (mode: NamingMode) => {
    setNamingOptions((prev) => ({
      ...prev,
      naming_mode: mode,
      bare_names: mode === "bare",
    }));
  };

  const handleBareCheckboxChange = (checked: boolean) => {
    setNamingOptions((prev) => ({
      ...prev,
      bare_names: checked,
      naming_mode: checked
        ? "bare"
        : prev.naming_mode === "bare"
        ? "auto_info"
        : prev.naming_mode,
    }));
  };

  const sampleCust = customers[0];
  const localPreview = buildLocalPreviewName(
    "PDL",
    sampleCust?.customer_name || "BUDI SANTOSO",
    sampleCust?.idpel || "171001234567",
    namingOptions
  );

  const filteredCustomers = customers.filter((c) => {
    const q = searchQuery.trim().toUpperCase();
    if (!q) return true;
    return (
      c.customer_name.toUpperCase().includes(q) ||
      (c.idpel || "").toUpperCase().includes(q) ||
      (c.no_agenda || "").toUpperCase().includes(q) ||
      (c.tarif_daya || "").toUpperCase().includes(q) ||
      (c.jenis_layanan || "").toUpperCase().includes(q)
    );
  });

  const statTotal = customers.length;
  const statDone = customers.filter((c) => c.status === "split").length;
  const statPending = customers.filter(
    (c) => c.status === "pending" || c.status === "classified"
  ).length;
  const statIdpelValid = customers.filter(
    (c) => c.idpel_validation?.is_valid
  ).length;
  const statDuplicates = customers.filter((c) => c.is_duplicate).length;

  return (
    <div className="flex flex-col gap-5">
      {/* Upload Area */}
      <div className="pln-card p-5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-8 text-center transition ${
            isDragging
              ? "border-[var(--pln-teal)] bg-teal-50/40"
              : "border-neutral-300 bg-neutral-50/50 hover:border-neutral-400"
          }`}
        >
          <p className="text-sm font-medium text-neutral-800">
            Letakkan berkas PDF Master AIL di sini
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Semua proses OCR dan pemecahan PDF berjalan lokal di browser Anda.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void ingestFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void ingestFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={loadingFiles}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg bg-[var(--pln-teal)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--pln-teal-dark)] transition cursor-pointer disabled:opacity-50"
            >
              {loadingFiles ? "Memuat PDF..." : "Pilih File PDF"}
            </button>
            <button
              type="button"
              disabled={loadingFiles}
              onClick={() => folderInputRef.current?.click()}
              className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition cursor-pointer disabled:opacity-50"
            >
              Pilih Folder
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className="rounded-lg border border-neutral-200 bg-transparent px-3 py-2 text-xs font-medium text-neutral-600 hover:bg-neutral-100 transition cursor-pointer"
            >
              {showSettings ? "Tutup Pengaturan" : "Pengaturan Output"}
            </button>
          </div>
        </div>

        {/* Collapsible Output Settings */}
        {showSettings && (
          <div className="mt-4 border-t border-neutral-200 pt-4 space-y-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-neutral-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={namingOptions.bare_names}
                  onChange={(e) => handleBareCheckboxChange(e.target.checked)}
                />
                <span>Nama file polos (PDL.pdf)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMaster}
                  onChange={(e) => setIncludeMaster(e.target.checked)}
                />
                <span>Sertakan Master utuh</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFallback}
                  onChange={(e) => setAutoFallback(e.target.checked)}
                />
                <span>Auto Fallback (PERMOHONAN=SIP, KTP=BA)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowDuplicate}
                  onChange={(e) => setAllowDuplicate(e.target.checked)}
                />
                <span>Izinkan file duplikat</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={namingOptions.group_by_category}
                  onChange={(e) =>
                    setNamingOptions((prev) => ({
                      ...prev,
                      group_by_category: e.target.checked,
                    }))
                  }
                />
                <span>Kelompokkan per kategori</span>
              </label>

              {/* Document Kind Filter */}
              <div className="relative" ref={docMenuRef}>
                <button
                  type="button"
                  onClick={() => setDocMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                >
                  <span>Jenis Berkas ({selectedKinds.length})</span>
                  <span className="text-[10px]">&#9662;</span>
                </button>
                {docMenuOpen && (
                  <div className="absolute right-0 z-30 mt-1.5 w-72 rounded-lg border border-neutral-200 bg-white p-3 shadow-lg">
                    <div className="mb-2 flex items-center justify-between border-b border-neutral-100 pb-2 text-[11px]">
                      <span className="font-semibold text-neutral-700">
                        Filter Berkas
                      </span>
                      <div className="flex gap-2 text-[var(--pln-teal)]">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedKinds(DOC_FILTER_CONFIG.map((i) => i.kind))
                          }
                          className="hover:underline cursor-pointer"
                        >
                          Semua
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedKinds(
                              DOC_FILTER_CONFIG.filter((i) => i.standard).map(
                                (i) => i.kind
                              )
                            )
                          }
                          className="hover:underline cursor-pointer"
                        >
                          Standar
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedKinds([])}
                          className="hover:underline text-neutral-500 cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                    <div className="max-h-56 overflow-y-auto space-y-2">
                      {DOC_CATEGORY_CONFIG.filter(
                        (c) => c.code !== "ARSIP_MASTER"
                      ).map((cat) => (
                        <div key={cat.code}>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 mb-1">
                            {cat.label}
                          </div>
                          {DOC_FILTER_CONFIG.filter(
                            (item) => item.category === cat.code
                          ).map((item) => (
                            <label
                              key={item.kind}
                              className="flex items-center gap-2 py-0.5 text-xs text-neutral-700 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={selectedKinds.includes(item.kind)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedKinds((prev) => [
                                      ...prev,
                                      item.kind,
                                    ]);
                                  } else {
                                    setSelectedKinds((prev) =>
                                      prev.filter((k) => k !== item.kind)
                                    );
                                  }
                                }}
                              />
                              <span>{item.kind}</span>
                            </label>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                  Mode Penamaan
                </label>
                <select
                  className="pln-input"
                  value={namingOptions.naming_mode}
                  onChange={(e) =>
                    handleNamingModeChange(e.target.value as NamingMode)
                  }
                >
                  <option value="bare">Polos (&lt;JENIS&gt;.pdf)</option>
                  <option value="auto_info">
                    Info Dokumen (&lt;IDPEL&gt;_&lt;JENIS&gt;_&lt;TANGGAL&gt;.pdf)
                  </option>
                  <option value="customer_kind">
                    Nama &amp; Jenis (&lt;NAMA&gt;_&lt;JENIS&gt;.pdf)
                  </option>
                  <option value="custom">Template Kustom</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                  Tanggal Pemindaian
                </label>
                <input
                  type="date"
                  className="pln-input"
                  value={namingOptions.scan_date}
                  onChange={(e) =>
                    setNamingOptions((prev) => ({
                      ...prev,
                      scan_date: e.target.value,
                    }))
                  }
                />
              </div>
              {namingOptions.naming_mode === "custom" ? (
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                    Template Kustom
                  </label>
                  <input
                    type="text"
                    className="pln-input"
                    value={namingOptions.naming_template}
                    onChange={(e) =>
                      setNamingOptions((prev) => ({
                        ...prev,
                        naming_template: e.target.value,
                      }))
                    }
                  />
                </div>
              ) : (
                <div className="text-xs text-neutral-500 pb-1.5">
                  Pratinjau:{" "}
                  <code className="rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-800">
                    {localPreview}
                  </code>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Minimalist Summary Strip */}
      <div className="pln-card grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
        <div className="px-4 py-3">
          <div className="text-[11px] text-neutral-500">Total PDF</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums text-neutral-900">
            {statTotal}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-neutral-500">Selesai Split</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums text-neutral-900">
            {statDone}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-neutral-500">Menunggu</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums text-neutral-900">
            {statPending}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-neutral-500">IDPEL Valid</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums text-neutral-900">
            {statIdpelValid}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-neutral-500">Duplikat</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums text-neutral-900">
            {statDuplicates}
          </div>
        </div>
      </div>

      {/* Customer Table */}
      <div className="pln-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3">
          <input
            type="text"
            className="pln-input max-w-xs"
            placeholder="Cari nama pelanggan atau IDPEL..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClassifyAll}
              disabled={customers.length === 0}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition cursor-pointer disabled:opacity-40"
            >
              Auto-Klasifikasi OCR
            </button>
            <button
              type="button"
              onClick={onStartBatchSplit}
              disabled={customers.length === 0}
              className="rounded-lg bg-[var(--pln-teal)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--pln-teal-dark)] transition cursor-pointer disabled:opacity-40"
            >
              Split &amp; Unduh ZIP
            </button>
            {statDone > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void downloadCustomerOrBatchZip(customers).catch((e) =>
                      alert(e.message)
                    );
                  }}
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition cursor-pointer"
                >
                  Unduh ZIP
                </button>
                <button
                  type="button"
                  onClick={() => exportExcelSummary(customers)}
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition cursor-pointer"
                >
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => downloadMarkdownReport(customers)}
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition cursor-pointer"
                >
                  Laporan
                </button>
              </>
            )}
            {customers.length > 0 && (
              <button
                type="button"
                onClick={() => setCustomers([])}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-400 hover:text-neutral-700 transition cursor-pointer"
              >
                Hapus Semua
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50/70 text-[11px] font-medium text-neutral-500">
                <th className="px-4 py-2.5 w-10">#</th>
                <th className="px-4 py-2.5">Pelanggan</th>
                <th className="px-4 py-2.5">Berkas</th>
                <th className="px-4 py-2.5 w-16 text-center">Hal</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Terpetakan</th>
                <th className="px-4 py-2.5 w-52 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-xs text-neutral-400"
                  >
                    Belum ada berkas PDF yang dimuat.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((item, idx) => {
                  const realIdx = customers.indexOf(item);
                  const mappedKinds = Object.keys(
                    item.pageMap || item.classification?.page_map || {}
                  );
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-neutral-50/70 transition-colors"
                    >
                      <td className="px-4 py-3 text-neutral-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-neutral-900">
                          {item.customer_name}
                        </div>
                        {item.idpel && (
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            {item.idpel}
                          </div>
                        )}
                        {item.is_duplicate && (
                          <div className="mt-0.5 text-[11px] text-amber-700">
                            Duplikat: {item.duplicate_of}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-neutral-600">
                        <div className="truncate max-w-[200px]">
                          {item.filename}
                        </div>
                        <div className="text-[11px] text-neutral-400">
                          {formatBytes(item.size_bytes)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums text-neutral-700">
                        {item.page_count}
                      </td>
                      <td className="px-4 py-3">
                        {item.status === "split" ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                            Selesai ({item.splitBlobs?.length || 0})
                          </span>
                        ) : item.status === "classified" ? (
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              item.classification?.needs_verification
                                ? "text-amber-700"
                                : "text-[var(--pln-teal)]"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                item.classification?.needs_verification
                                  ? "bg-amber-500"
                                  : "bg-[var(--pln-teal)]"
                              }`}
                            />
                            {item.classification?.needs_verification
                              ? "Perlu Verifikasi"
                              : "Terpetakan"}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-neutral-500">
                            <span className="h-1.5 w-1.5 rounded-full bg-neutral-300" />
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {mappedKinds.length === 0 ? (
                            <span className="text-neutral-300">—</span>
                          ) : (
                            mappedKinds.map((k) => (
                              <span
                                key={k}
                                className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700"
                              >
                                {k}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => onClassifyRow(realIdx)}
                          className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                        >
                          OCR
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMappingModal(realIdx)}
                          className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          onClick={() => onSplitRow(realIdx)}
                          className="rounded-md bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                        >
                          Split
                        </button>
                        {item.splitBlobs && item.splitBlobs.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadCustomerOrBatchZip(
                                [item],
                                `${item.customer_name}.zip`
                              )
                            }
                            className="rounded-md bg-[var(--pln-teal)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--pln-teal-dark)] cursor-pointer"
                          >
                            ZIP
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
