"use client";

import React, { useState } from "react";
import HeaderBar from "@/components/HeaderBar";
import MappingModal from "@/components/MappingModal";
import ProgressModal from "@/components/ProgressModal";
import WorkspaceTab from "@/components/WorkspaceTab";
import ZoomModal from "@/components/ZoomModal";
import {
  classifyPdfFile,
  downloadCustomerOrBatchZip,
  splitCustomerPdf,
} from "@/lib/pdfEngine";
import {
  CustomerFileItem,
  DOC_FILTER_CONFIG,
  IdpelValidation,
  NamingOptionsPayload,
} from "@/types/ail";

export default function HomePage() {
  const [customers, setCustomers] = useState<CustomerFileItem[]>([]);
  const [includeMaster, setIncludeMaster] = useState(true);
  const [autoFallback, setAutoFallback] = useState(true);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [selectedKinds, setSelectedKinds] = useState<string[]>(() =>
    DOC_FILTER_CONFIG.map((i) => i.kind)
  );
  const [namingOptions, setNamingOptions] = useState<NamingOptionsPayload>(() => ({
    naming_mode: "bare",
    naming_template: "{idpel}_{jenis}_{tanggal}",
    scan_date: new Date().toISOString().slice(0, 10),
    group_by_category: false,
    bare_names: true,
  }));

  const [mappingModalIdx, setMappingModalIdx] = useState<number | null>(null);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  // Progress Modal
  const [progressOpen, setProgressOpen] = useState(false);
  const [progressStatus, setProgressStatus] = useState("Menyiapkan...");
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressLogs, setProgressLogs] = useState<string[]>([]);
  const [progressFinished, setProgressFinished] = useState(false);

  const classifySingleRow = async (idx: number) => {
    const item = customers[idx];
    if (!item) return;
    setProgressOpen(true);
    setProgressFinished(false);
    setProgressPercent(0);
    setProgressStatus(`Klasifikasi OCR: ${item.customer_name}`);
    setProgressLogs([`Memulai klasifikasi ${item.filename}...`]);

    try {
      const result = await classifyPdfFile(
        item.file,
        item.customer_name,
        (page, total, msg) => {
          setProgressPercent(Math.round((page / total) * 100));
          setProgressStatus(msg);
          setProgressLogs((prev) => [...prev, msg]);
        }
      );

      setCustomers((prev) =>
        prev.map((c, i) =>
          i === idx
            ? {
                ...c,
                customer_name: result.customer_name || c.customer_name,
                classification: result,
                pageMap: result.page_map,
                idpel: result.idpel || c.idpel,
                idpel_validation: result.idpel_validation || c.idpel_validation,
                no_agenda: result.no_agenda || c.no_agenda,
                tarif_daya: result.tarif_daya || c.tarif_daya,
                jenis_layanan: result.jenis_layanan || c.jenis_layanan,
                status: "classified",
              }
            : c
        )
      );
      setProgressLogs((prev) => [
        ...prev,
        `Selesai: ${Object.keys(result.page_map).join(", ") || "Belum terpetakan"}`,
      ]);
      setProgressPercent(100);
      setProgressStatus("Klasifikasi Selesai!");
    } catch (err) {
      setProgressLogs((prev) => [
        ...prev,
        `ERROR: ${err instanceof Error ? err.message : "Gagal OCR"}`,
      ]);
    } finally {
      setProgressFinished(true);
    }
  };

  const splitSingleRow = async (
    idx: number,
    overridePageMap?: Record<string, number[]>,
    overrideIdpel?: string
  ) => {
    const item = customers[idx];
    if (!item) return;
    if (item.is_duplicate && !allowDuplicate) {
      alert(
        `File ${item.filename} terdeteksi duplikat dari ${item.duplicate_of}. Centang "Izinkan Proses File Duplikat" jika tetap ingin split.`
      );
      return;
    }

    let pageMap = overridePageMap || item.pageMap || item.classification?.page_map;
    let idpel = overrideIdpel ?? item.idpel ?? "";

    if (!pageMap) {
      const clf = await classifyPdfFile(item.file, item.customer_name);
      pageMap = clf.page_map;
      idpel = idpel || clf.idpel || "";
    }

    const blobs = await splitCustomerPdf(item, {
      pageMap,
      idpel,
      includeMaster,
      autoFallback,
      selectedKinds,
      namingOptions,
    });

    setCustomers((prev) =>
      prev.map((c, i) =>
        i === idx
          ? {
              ...c,
              pageMap,
              idpel,
              splitBlobs: blobs,
              status: "split",
            }
          : c
      )
    );
  };

  const classifyAllVisible = async () => {
    if (customers.length === 0) return;
    setProgressOpen(true);
    setProgressFinished(false);
    setProgressPercent(0);
    setProgressLogs([]);

    const updated = [...customers];
    for (let i = 0; i < updated.length; i++) {
      const c = updated[i];
      if (c.status !== "pending") continue;
      setProgressStatus(`OCR (${i + 1}/${updated.length}): ${c.customer_name}`);
      setProgressLogs((prev) => [...prev, `Memproses ${c.filename}...`]);
      try {
        const result = await classifyPdfFile(
          c.file,
          c.customer_name,
          (page, total, msg) => {
            setProgressStatus(
              `OCR (${i + 1}/${updated.length}): ${c.customer_name} — ${msg}`
            );
            setProgressPercent(
              Math.round(((i + page / total) / updated.length) * 100)
            );
          }
        );
        updated[i] = {
          ...c,
          customer_name: result.customer_name || c.customer_name,
          classification: result,
          pageMap: result.page_map,
          idpel: result.idpel || c.idpel,
          idpel_validation: result.idpel_validation || c.idpel_validation,
          no_agenda: result.no_agenda || c.no_agenda,
          tarif_daya: result.tarif_daya || c.tarif_daya,
          jenis_layanan: result.jenis_layanan || c.jenis_layanan,
          status: "classified",
        };
        setCustomers([...updated]);
      } catch (err) {
        setProgressLogs((prev) => [
          ...prev,
          `ERROR ${c.filename}: ${err instanceof Error ? err.message : "Gagal"}`,
        ]);
      }
      setProgressPercent(Math.round(((i + 1) / updated.length) * 100));
    }

    setProgressStatus("Auto-Klasifikasi Semua Selesai!");
    setProgressFinished(true);
  };

  const startBatchSplit = async () => {
    if (customers.length === 0) {
      alert("Pilih file PDF terlebih dahulu.");
      return;
    }

    setProgressOpen(true);
    setProgressFinished(false);
    setProgressPercent(0);
    setProgressLogs([]);

    const updated = [...customers];
    for (let i = 0; i < updated.length; i++) {
      const c = updated[i];
      if (c.is_duplicate && !allowDuplicate) {
        setProgressLogs((prev) => [
          ...prev,
          `SKIP Duplikat: ${c.filename} (identik dengan ${c.duplicate_of})`,
        ]);
        continue;
      }

      setProgressStatus(`Split (${i + 1}/${updated.length}): ${c.customer_name}`);
      try {
        let pageMap = c.pageMap || c.classification?.page_map;
        let idpel = c.idpel || "";
        let clf = c.classification || null;

        if (!pageMap) {
          setProgressLogs((prev) => [...prev, `OCR ${c.filename}...`]);
          clf = await classifyPdfFile(
            c.file,
            c.customer_name,
            (page, total, msg) => {
              setProgressStatus(
                `Split (${i + 1}/${updated.length}): ${c.customer_name} — ${msg}`
              );
              setProgressPercent(
                Math.round(((i + page / total) / updated.length) * 100)
              );
            }
          );
          pageMap = clf.page_map;
          idpel = idpel || clf.idpel || "";
        }

        const blobs = await splitCustomerPdf(c, {
          pageMap,
          idpel,
          includeMaster,
          autoFallback,
          selectedKinds,
          namingOptions,
        });

        updated[i] = {
          ...c,
          classification: clf,
          pageMap,
          idpel,
          splitBlobs: blobs,
          status: "split",
        };
        setCustomers([...updated]);
        setProgressLogs((prev) => [
          ...prev,
          `OK ${c.customer_name}: ${blobs.length} berkas PDF dibuat`,
        ]);
      } catch (err) {
        setProgressLogs((prev) => [
          ...prev,
          `ERROR ${c.filename}: ${err instanceof Error ? err.message : "Gagal"}`,
        ]);
      }
      setProgressPercent(Math.round(((i + 1) / updated.length) * 100));
    }

    setProgressStatus("Membuat arsip ZIP untuk diunduh...");
    try {
      await downloadCustomerOrBatchZip(updated);
      setProgressLogs((prev) => [...prev, "File ZIP berhasil diunduh!"]);
    } catch (err) {
      setProgressLogs((prev) => [
        ...prev,
        `Info ZIP: ${err instanceof Error ? err.message : "Tidak ada file"}`,
      ]);
    }

    setProgressStatus("Batch Split Selesai!");
    setProgressFinished(true);
  };

  const activeModalCustomer =
    mappingModalIdx !== null ? customers[mappingModalIdx] || null : null;

  return (
    <>
      <HeaderBar />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6 space-y-5">
        <WorkspaceTab
          customers={customers}
          setCustomers={setCustomers}
          namingOptions={namingOptions}
          setNamingOptions={setNamingOptions}
          includeMaster={includeMaster}
          setIncludeMaster={setIncludeMaster}
          autoFallback={autoFallback}
          setAutoFallback={setAutoFallback}
          allowDuplicate={allowDuplicate}
          setAllowDuplicate={setAllowDuplicate}
          selectedKinds={selectedKinds}
          setSelectedKinds={setSelectedKinds}
          onOpenMappingModal={(idx) => setMappingModalIdx(idx)}
          onClassifyRow={classifySingleRow}
          onSplitRow={(idx) => splitSingleRow(idx)}
          onClassifyAll={classifyAllVisible}
          onStartBatchSplit={startBatchSplit}
        />
      </main>

      <MappingModal
        key={activeModalCustomer?.id || "mapping-closed"}
        customer={activeModalCustomer}
        onClose={() => setMappingModalIdx(null)}
        onSaveMapping={(
          pageMap: Record<string, number[]>,
          idpel: string,
          idpelValidation: IdpelValidation
        ) => {
          if (mappingModalIdx === null) return;
          setCustomers((prev) =>
            prev.map((c, i) =>
              i === mappingModalIdx
                ? {
                    ...c,
                    pageMap,
                    idpel,
                    idpel_validation: idpelValidation,
                    status: c.status === "pending" ? "classified" : c.status,
                  }
                : c
            )
          );
          setMappingModalIdx(null);
        }}
        onSplitCustomer={async (pageMap, idpel, idpelValidation) => {
          if (mappingModalIdx === null) return;
          const idx = mappingModalIdx;
          setCustomers((prev) =>
            prev.map((c, i) =>
              i === idx
                ? { ...c, pageMap, idpel, idpel_validation: idpelValidation }
                : c
            )
          );
          setMappingModalIdx(null);
          await splitSingleRow(idx, pageMap, idpel);
        }}
        onRenameCustomer={(newName) => {
          if (mappingModalIdx !== null) {
            setCustomers((prev) =>
              prev.map((c, i) =>
                i === mappingModalIdx ? { ...c, customer_name: newName } : c
              )
            );
          }
        }}
        onZoomPage={(url) => setZoomImageUrl(url)}
      />

      <ProgressModal
        open={progressOpen}
        statusText={progressStatus}
        percent={progressPercent}
        logs={progressLogs}
        finished={progressFinished}
        onClose={() => setProgressOpen(false)}
      />

      <ZoomModal
        imageUrl={zoomImageUrl}
        onClose={() => setZoomImageUrl(null)}
      />
    </>
  );
}
