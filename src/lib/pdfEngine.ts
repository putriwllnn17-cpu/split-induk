import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import {
  ClassificationResult,
  CustomerFileItem,
  NamingOptionsPayload,
  SplitBlobOutput,
} from "@/types/ail";
import { classifyAllPages } from "@/lib/ailClassifier";
import { buildLocalPreviewName } from "@/lib/ailHelpers";

let pdfJsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function getPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

export async function computeFileSha256(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getPdfPageCount(file: File): Promise<number> {
  const buf = await file.arrayBuffer();
  const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
  return doc.getPageCount();
}

export async function renderPdfPageToDataUrl(
  file: File,
  pageNumber: number,
  scale = 1.2
): Promise<string> {
  const pdfjs = await getPdfJs();
  const buf = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: buf }).promise;
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas.toDataURL("image/png");
}

export async function classifyPdfFile(
  file: File,
  customerName: string,
  onProgress?: (page: number, total: number, msg: string) => void
): Promise<ClassificationResult> {
  const pdfjs = await getPdfJs();
  const buf = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: buf }).promise;
  const total = pdf.numPages;

  const pageTexts: string[] = [];
  let tesseractWorker: Awaited<
    ReturnType<typeof import("tesseract.js")["createWorker"]>
  > | null = null;

  try {
    for (let p = 1; p <= total; p++) {
      onProgress?.(p, total, `Membaca halaman ${p}/${total}...`);
      const page = await pdf.getPage(p);
      const textContent = await page.getTextContent();
      let text = textContent.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .trim();

      // Jika PDF hasil scan (tidak ada embedded text), jalankan OCR Tesseract.js di browser
      if (text.length < 40) {
        onProgress?.(p, total, `OCR halaman ${p}/${total}...`);
        const viewport = page.getViewport({ scale: 1.6 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          if (!tesseractWorker) {
            const { createWorker } = await import("tesseract.js");
            tesseractWorker = await createWorker("ind+eng");
          }
          const res = await tesseractWorker.recognize(canvas);
          text = res.data.text || text;
        }
      }

      pageTexts.push(text);
    }
  } finally {
    if (tesseractWorker) {
      await tesseractWorker.terminate();
    }
  }

  return classifyAllPages(pageTexts, customerName);
}

export async function splitCustomerPdf(
  item: CustomerFileItem,
  options: {
    pageMap: Record<string, number[]>;
    idpel: string;
    includeMaster: boolean;
    autoFallback: boolean;
    selectedKinds: string[];
    namingOptions: NamingOptionsPayload;
  }
): Promise<SplitBlobOutput[]> {
  const srcBytes = await item.file.arrayBuffer();
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const outputs: SplitBlobOutput[] = [];

  const effectiveMap: Record<string, { pages: number[]; fallbackFrom?: string }> =
    {};

  for (const kind of options.selectedKinds) {
    const pages = options.pageMap[kind];
    if (pages && pages.length > 0) {
      effectiveMap[kind] = { pages };
    } else if (options.autoFallback) {
      if (kind === "PERMOHONAN" && options.pageMap["SIP"]?.length) {
        effectiveMap[kind] = {
          pages: options.pageMap["SIP"],
          fallbackFrom: "SIP",
        };
      } else if (kind === "KTP" && options.pageMap["BA"]?.length) {
        effectiveMap[kind] = {
          pages: options.pageMap["BA"],
          fallbackFrom: "BA",
        };
      }
      // SP wajib di-skip jika tidak ada lembar fisik (SP != BA)
    }
  }

  for (const [kind, info] of Object.entries(effectiveMap)) {
    const validIndices = info.pages
      .map((p) => p - 1)
      .filter((idx) => idx >= 0 && idx < totalPages);
    if (validIndices.length === 0) continue;

    const outDoc = await PDFDocument.create();
    const copiedPages = await outDoc.copyPages(srcDoc, validIndices);
    copiedPages.forEach((cp) => outDoc.addPage(cp));

    const outBytes = await outDoc.save();
    const filename = buildLocalPreviewName(
      kind,
      item.customer_name,
      options.idpel || item.idpel || "",
      options.namingOptions
    );

    outputs.push({
      kind,
      filename,
      blob: new Blob([new Uint8Array(outBytes)], { type: "application/pdf" }),
      pages: info.pages,
      fallback: Boolean(info.fallbackFrom),
      fallback_from: info.fallbackFrom,
    });
  }

  if (options.includeMaster) {
    const safeCust = item.customer_name.replace(/[\\/:*?"<>|]/g, "_").trim();
    outputs.push({
      kind: "MASTER",
      filename: `${safeCust}.pdf`,
      blob: new Blob([srcBytes], { type: "application/pdf" }),
      pages: Array.from({ length: totalPages }, (_, i) => i + 1),
    });
  }

  return outputs;
}

export async function downloadCustomerOrBatchZip(
  customers: CustomerFileItem[],
  zipName = `hasil_split_ail_${new Date().toISOString().slice(0, 10)}.zip`
) {
  const zip = new JSZip();
  let count = 0;

  for (const cust of customers) {
    if (!cust.splitBlobs || cust.splitBlobs.length === 0) continue;
    const safeFolder = cust.customer_name.replace(/[\\/:*?"<>|]/g, "_").trim();
    const folder = zip.folder(safeFolder);
    if (!folder) continue;

    for (const out of cust.splitBlobs) {
      folder.file(out.filename, out.blob);
      count++;
    }
  }

  if (count === 0) {
    throw new Error("Belum ada hasil split untuk diunduh.");
  }

  const content = await zip.generateAsync({ type: "blob" });
  triggerBlobDownload(content, zipName);
}

export function exportExcelSummary(customers: CustomerFileItem[]) {
  const rows = customers.map((c, idx) => ({
    No: idx + 1,
    "Nama Pelanggan": c.customer_name,
    "File Master": c.filename,
    "Jumlah Halaman": c.page_count,
    IDPEL: c.idpel || "-",
    "No Agenda": c.no_agenda || "-",
    "Tarif/Daya": c.tarif_daya || "-",
    Layanan: c.jenis_layanan || "-",
    Status: c.status,
    Duplikat: c.is_duplicate ? `Ya (${c.duplicate_of || ""})` : "Tidak",
    "Berkas Terpetakan": Object.keys(
      c.pageMap || c.classification?.page_map || {}
    ).join(", "),
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Rekap Split AIL");
  XLSX.writeFile(
    wb,
    `rekap_ail_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function downloadMarkdownReport(customers: CustomerFileItem[]) {
  const lines: string[] = [
    `# Laporan Split Dokumen AIL — PLN ULP Karang`,
    `Tanggal: ${new Date().toLocaleString("id-ID")}`,
    `Total Pelanggan: ${customers.length}`,
    "",
    "| No | Nama Pelanggan | IDPEL | Hal | Status | Berkas |",
    "|---:|---|---|---:|---|---|",
  ];

  customers.forEach((c, idx) => {
    const kinds = Object.keys(
      c.pageMap || c.classification?.page_map || {}
    ).join(", ");
    lines.push(
      `| ${idx + 1} | ${c.customer_name} | ${c.idpel || "-"} | ${
        c.page_count
      } | ${c.status} | ${kinds || "-"} |`
    );
  });

  const blob = new Blob([lines.join("\n")], {
    type: "text/markdown;charset=utf-8",
  });
  triggerBlobDownload(
    blob,
    `laporan_split_ail_${new Date().toISOString().slice(0, 10)}.md`
  );
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
