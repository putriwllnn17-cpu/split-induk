import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import {
  ClassificationResult,
  CustomerFileItem,
  NamingOptionsPayload,
  SplitBlobOutput,
} from "@/types/ail";
import { classifyAllPages, classifyPageText } from "@/lib/ailClassifier";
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

/**
 * Render seluruh thumbnail halaman dalam satu sesi PDFDocument.
 */
export async function renderAllPdfThumbnails(
  file: File,
  scale = 0.5,
  onPageRendered?: (page: number, dataUrl: string) => void,
  isCancelled?: () => boolean
): Promise<void> {
  const pdfjs = await getPdfJs();
  const buf = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: buf }).promise;

  for (let p = 1; p <= pdf.numPages; p++) {
    if (isCancelled?.()) break;
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      onPageRendered?.(p, canvas.toDataURL("image/jpeg", 0.75));
    }
  }
}

/**
 * Putar canvas (90 / 270 derajat) untuk OCR dokumen landscape/miring seperti KTP/SLO.
 */
function rotateCanvas(src: HTMLCanvasElement, degrees: 90 | 270): HTMLCanvasElement {
  const out = document.createElement("canvas");
  const ctx = out.getContext("2d");
  if (!ctx) return src;

  out.width = src.height;
  out.height = src.width;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}

/**
 * Deteksi visual kartu e-KTP Indonesia (latar biru muda khas e-KTP + area pas foto merah).
 */
function detectVisualKtpOnCanvas(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;

  let ktpBluePixels = 0;
  let redPhotoPixels = 0;
  let sampled = 0;

  for (let i = 0; i < d.length; i += 32) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    sampled++;

    // Latar biru cyan khas e-KTP (toleran scan pudar)
    if (b > r + 10 && b > 130 && g > 115 && r < 225) {
      ktpBluePixels++;
    }
    // Pas foto latar merah atau biru
    if (r > g + 35 && r > b + 35 && r > 110) {
      redPhotoPixels++;
    }
  }

  if (sampled === 0) return false;
  const blueRatio = ktpBluePixels / sampled;
  const redRatio = redPhotoPixels / sampled;

  return (blueRatio >= 0.14 && redRatio >= 0.01) || blueRatio >= 0.30;
}

async function createFastOcrWorker() {
  const { createWorker } = await import("tesseract.js");
  // "eng" ~2x lebih cepat daripada "ind+eng" dan sudah sangat akurat untuk huruf Latin & kode TUL
  return await createWorker("eng");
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

  const pageTexts: string[] = new Array(total).fill("");
  const ocrQueue: { pageNum: number; canvas: HTMLCanvasElement; isVisualKtp: boolean; embeddedText: string }[] = [];

  // Tahap 1: Ekstrak teks embedded semua halaman (sangat cepat) & siapkan canvas untuk halaman yang butuh OCR
  for (let p = 1; p <= total; p++) {
    onProgress?.(p, total, `Membaca halaman ${p}/${total}...`);
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const embeddedText = textContent.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .trim();

    const preCheck = classifyPageText(embeddedText, p);
    if (embeddedText.length >= 100 && preCheck.kind !== "UNKNOWN") {
      pageTexts[p - 1] = embeddedText;
    } else {
      const viewport = page.getViewport({ scale: 1.7 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const isVisualKtp = detectVisualKtpOnCanvas(canvas);
        ocrQueue.push({ pageNum: p, canvas, isVisualKtp, embeddedText });
      } else {
        pageTexts[p - 1] = embeddedText;
      }
    }
  }

  // Tahap 2: Jalankan OCR secara paralel (worker pool hingga 3 worker sekaligus)
  if (ocrQueue.length > 0) {
    const workerCount = Math.min(
      3,
      ocrQueue.length,
      typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2
    );
    const workers = await Promise.all(
      Array.from({ length: workerCount }, () => createFastOcrWorker())
    );

    let nextIdx = 0;
    let completed = total - ocrQueue.length;

    const runWorker = async (
      worker: Awaited<ReturnType<typeof createFastOcrWorker>>
    ) => {
      while (nextIdx < ocrQueue.length) {
        const job = ocrQueue[nextIdx++];
        onProgress?.(
          Math.min(total, completed + 1),
          total,
          `OCR paralel halaman ${job.pageNum}/${total}...`
        );

        const res0 = await worker.recognize(job.canvas);
        let ocrText = res0.data.text || "";
        let clf = classifyPageText(ocrText, job.pageNum);

        // Jika masih UNKNOWN atau keyakinan OCR 0° rendah (indikasi halaman miring seperti KTP/SLO), coba rotasi 90° & 270°
        if (clf.kind === "UNKNOWN" || res0.data.confidence < 55) {
          for (const angle of [90, 270] as const) {
            onProgress?.(
              Math.min(total, completed + 1),
              total,
              `OCR rotasi ${angle}° halaman ${job.pageNum}/${total}...`
            );
            const rotated = rotateCanvas(job.canvas, angle);
            const resRot = await worker.recognize(rotated);
            const rotText = resRot.data.text || "";
            const rotClf = classifyPageText(rotText, job.pageNum);
            if (rotClf.kind !== "UNKNOWN") {
              ocrText = rotText;
              clf = rotClf;
              break;
            }
          }
        }

        if (clf.kind === "UNKNOWN" && job.isVisualKtp) {
          ocrText = `${ocrText} KARTU TANDA PENDUDUK KTP VISUAL DETECTED`.trim();
        }

        pageTexts[job.pageNum - 1] = `${job.embeddedText} ${ocrText}`.trim();
        completed++;
        onProgress?.(
          completed,
          total,
          `Selesai OCR halaman ${job.pageNum}/${total}`
        );
      }
    };

    try {
      await Promise.all(workers.map((w) => runWorker(w)));
    } finally {
      await Promise.all(workers.map((w) => w.terminate()));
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

  // Gunakan STORE (tanpa kompresi ulang) agar pembuatan ZIP instan untuk PDF
  const content = await zip.generateAsync({ type: "blob", compression: "STORE" });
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
