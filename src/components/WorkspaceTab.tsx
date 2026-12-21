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
  const statAmbiguous = customers.filter(
    (c) => (c.classification?.ambiguous_kinds?.length || 0) > 0
  ).length;
  const statDuplicates = customers.filter((c) => c.is_duplicate).length;

  return (
    <div className="flex flex-col gap-5">
      {/* Upload & Drag-Drop Card */}
      <div className="pln-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[var(--pln-teal-dark)]">
            Pilih / Unggah Berkas Master PDF &amp; Pengaturan Split
          </h2>
          {customers.length > 0 && (
            <button
              type="button"
              onClick={() => setCustomers([])}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Bersihkan Daftar
            </button>
          )}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
            isDragging
              ? "border-[var(--pln-teal)] bg-teal-50/70"
              : "border-slate-300 bg-slate-50/60"
          }`}
        >
          <p className="text-sm font-semibold text-slate-700">
            Seret &amp; lepas file PDF Master AIL ke sini, atau pilih langsung:
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Seluruh proses pembacaan, OCR, dan pemisahan PDF berjalan langsung di browser Anda (aman &amp; tanpa server database).
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2.5">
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
              className="rounded-lg bg-[var(--pln-teal)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--pln-teal-dark)] cursor-pointer disabled:opacity-60"
            >
              {loadingFiles ? "Memuat PDF..." : "Pilih File PDF..."}
            </button>
            <button
              type="button"
              disabled={loadingFiles}
              onClick={() => folderInputRef.current?.click()}
              className="rounded-lg bg-[var(--pln-blue)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--pln-blue-hover)] cursor-pointer disabled:opacity-60"
            >
              Pilih Folder PDF...
            </button>
          </div>
        </div>

        {/* Options & Filter Dropdown */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-700">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={namingOptions.bare_names}
              onChange={(e) => handleBareCheckboxChange(e.target.checked)}
            />
            <span>
              Format Nama File Polos (<code>PDL.pdf</code>, <code>SPJBTL.pdf</code>)
            </span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeMaster}
              onChange={(e) => setIncludeMaster(e.target.checked)}
            />
            <span>Sertakan Master Utuh di ZIP</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoFallback}
              onChange={(e) => setAutoFallback(e.target.checked)}
            />
            <span>
              Auto Fallback (<code>PERMOHONAN=SIP</code>, <code>KTP=BA</code>,{" "}
              <code>Skip SP</code>)
            </span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={allowDuplicate}
              onChange={(e) => setAllowDuplicate(e.target.checked)}
            />
            <span>Izinkan Proses File Duplikat</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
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
            <span>Kelompokkan Folder per Kategori</span>
          </label>

          {/* Dropdown Multiselect */}
          <div className="relative" ref={docMenuRef}>
            <button
              type="button"
              onClick={() => setDocMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <span>
                Pilih Berkas Output (
                {selectedKinds.length === DOC_FILTER_CONFIG.length
                  ? `Semua ${selectedKinds.length} Jenis`
                  : `${selectedKinds.length} Terpilih`}
                )
              </span>
              <span>&#9662;</span>
            </button>
            {docMenuOpen && (
              <div className="absolute right-0 z-30 mt-1.5 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                <div className="mb-2 border-b border-slate-100 pb-2">
                  <div className="text-[11px] font-bold text-slate-700 mb-1">
                    Pilih Berkas per Kategori:
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-[var(--pln-blue)]">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedKinds(DOC_FILTER_CONFIG.map((i) => i.kind))
                      }
                      className="hover:underline cursor-pointer"
                    >
                      Semua
                    </button>
                    <span>&bull;</span>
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
                    <span>&bull;</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedKinds(
                          DOC_FILTER_CONFIG.filter(
                            (i) => i.category === "AIL_UTAMA"
                          ).map((i) => i.kind)
                        )
                      }
                      className="hover:underline cursor-pointer"
                    >
                      Induk AIL
                    </button>
                    <span>&bull;</span>
                    <button
                      type="button"
                      onClick={() => setSelectedKinds([])}
                      className="hover:underline text-red-600 cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto space-y-2">
                  {DOC_CATEGORY_CONFIG.filter(
                    (c) => c.code !== "ARSIP_MASTER"
                  ).map((cat) => (
                    <div key={cat.code}>
                      <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">
                        {cat.label}
                      </div>
                      {DOC_FILTER_CONFIG.filter(
                        (item) => item.category === cat.code
                      ).map((item) => (
                        <label
                          key={item.kind}
                          className="flex items-center gap-2 py-0.5 text-xs text-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={selectedKinds.includes(item.kind)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedKinds((prev) => [...prev, item.kind]);
                              } else {
                                setSelectedKinds((prev) =>
                                  prev.filter((k) => k !== item.kind)
                                );
                              }
                            }}
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Naming Config */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mode Penamaan File Otomatis:
              </label>
              <select
                className="pln-input py-1.5 text-xs"
                value={namingOptions.naming_mode}
                onChange={(e) =>
                  handleNamingModeChange(e.target.value as NamingMode)
                }
              >
                <option value="bare">
                  Standar Polos (&lt;JENIS&gt;.pdf, cth: PDL.pdf)
                </option>
                <option value="auto_info">
                  Otomatis Info Dokumen (&lt;IDPEL&gt;_&lt;JENIS&gt;_&lt;TANGGAL&gt;.pdf)
                </option>
                <option value="customer_kind">
                  Nama Pelanggan &amp; Jenis (&lt;NAMA&gt;_&lt;JENIS&gt;.pdf)
                </option>
                <option value="custom">
                  Template Kustom (&#123;idpel&#125;, &#123;jenis&#125;, &#123;kategori&#125;, &#123;nama&#125;, &#123;tanggal&#125;)
                </option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Pemindaian:
              </label>
              <input
                type="date"
                className="pln-input py-1.5 text-xs"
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Template Nama File Kustom:
                </label>
                <input
                  type="text"
                  className="pln-input py-1.5 text-xs"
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
              <div className="text-[11px] text-slate-500 pb-1">
                Jika IDPEL kosong pada mode otomatis, nama pelanggan dipakai sebagai cadangan.
              </div>
            )}
          </div>
          <div className="border-t border-slate-200 pt-2 text-xs">
            Pratinjau Nama Output:{" "}
            <code className="rounded bg-white px-1.5 py-0.5 font-semibold text-[var(--pln-teal-dark)] border border-slate-200">
              {localPreview}
            </code>{" "}
            &bull; Master:{" "}
            <code className="rounded bg-white px-1.5 py-0.5 border border-slate-200">
              {sampleCust?.customer_name || "BUDI SANTOSO"}.pdf
            </code>
          </div>
        </div>
      </div>

      {/* Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="pln-card py-3">
          <div className="text-[11px] text-slate-500">Total PDF</div>
          <div className="text-xl font-bold">{statTotal}</div>
        </div>
        <div className="pln-card py-3">
          <div className="text-[11px] text-slate-500">Sudah Split</div>
          <div className="text-xl font-bold text-emerald-600">{statDone}</div>
        </div>
        <div className="pln-card py-3">
          <div className="text-[11px] text-slate-500">Pending</div>
          <div className="text-xl font-bold text-[var(--pln-orange)]">
            {statPending}
          </div>
        </div>
        <div className="pln-card py-3">
          <div className="text-[11px] text-slate-500">IDPEL Valid</div>
          <div className="text-xl font-bold text-[var(--pln-blue)]">
            {statIdpelValid}
          </div>
        </div>
        <div className="pln-card py-3">
          <div className="text-[11px] text-slate-500">Ambigu</div>
          <div className="text-xl font-bold text-amber-600">{statAmbiguous}</div>
        </div>
        <div className="pln-card py-3">
          <div className="text-[11px] text-slate-500">Duplikat</div>
          <div className="text-xl font-bold text-red-600">{statDuplicates}</div>
        </div>
      </div>

      {statDuplicates > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <strong>Peringatan Dokumen Duplikat:</strong> Ditemukan{" "}
          <strong>{statDuplicates}</strong> file PDF identik (SHA-256 sama).
        </div>
      )}

      {/* Master Customer List Table */}
      <div className="pln-card">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <input
            type="text"
            className="pln-input max-w-xs"
            placeholder="Cari nama pelanggan atau nomor IDPEL..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onClassifyAll}
              className="rounded-lg bg-[var(--pln-teal)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--pln-teal-dark)] cursor-pointer"
            >
              Auto-Klasifikasi Semua (OCR)
            </button>
            <button
              type="button"
              onClick={onStartBatchSplit}
              className="rounded-lg bg-[var(--pln-blue)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--pln-blue-hover)] cursor-pointer"
            >
              Split Semua &amp; Unduh ZIP
            </button>
            <button
              type="button"
              onClick={() => {
                void downloadCustomerOrBatchZip(customers).catch((e) =>
                  alert(e.message)
                );
              }}
              className="rounded-lg bg-[var(--pln-orange)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--pln-red)] cursor-pointer"
            >
              Unduh ZIP Hasil
            </button>
            <button
              type="button"
              onClick={() => exportExcelSummary(customers)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              Export Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => downloadMarkdownReport(customers)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Laporan (.md)
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="p-2.5 w-10">No</th>
                <th className="p-2.5">Nama Pelanggan</th>
                <th className="p-2.5">File Master</th>
                <th className="p-2.5 w-16 text-center">Hal</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5">Berkas Terpetakan</th>
                <th className="p-2.5 w-64 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    Belum ada file PDF. Pilih atau seret file PDF master ke kotak di atas.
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
                      className={`border-b border-slate-100 ${
                        item.is_duplicate ? "bg-red-50/40" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="p-2.5">{idx + 1}</td>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-800">
                          {item.customer_name}
                        </div>
                        {item.idpel && (
                          <div className="font-mono text-[11px] text-[var(--pln-blue)]">
                            IDPEL: {item.idpel}
                          </div>
                        )}
                        {item.is_duplicate && (
                          <div className="text-[11px] font-semibold text-red-600">
                            Duplikat: {item.duplicate_of || "Identik"}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 text-slate-600">
                        <div>{item.filename}</div>
                        <div className="text-[10px] text-slate-400">
                          {formatBytes(item.size_bytes)}
                        </div>
                      </td>
                      <td className="p-2.5 text-center font-semibold">
                        {item.page_count}
                      </td>
                      <td className="p-2.5">
                        {item.status === "split" ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            Selesai Split ({item.splitBlobs?.length || 0} file)
                          </span>
                        ) : item.status === "classified" ? (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                            Terpetakan
                          </span>
                        ) : item.status === "error" ? (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                            Error
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="p-2.5">
                        <div className="flex flex-wrap gap-1">
                          {mappedKinds.length === 0 ? (
                            <span className="text-slate-400">-</span>
                          ) : (
                            mappedKinds.map((k) => (
                              <span
                                key={k}
                                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700"
                              >
                                {k}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="p-2.5 text-right space-x-1 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onClassifyRow(realIdx)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          OCR
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenMappingModal(realIdx)}
                          className="rounded bg-[var(--pln-teal)] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[var(--pln-teal-dark)] cursor-pointer"
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          onClick={() => onSplitRow(realIdx)}
                          className="rounded bg-[var(--pln-blue)] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[var(--pln-blue-hover)] cursor-pointer"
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
                            className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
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
