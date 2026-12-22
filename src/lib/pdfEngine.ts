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
 * Render seluruh thumbnail halaman dalam satu sesi PDFDocument (jauh lebih cepat).
 */
export async function renderAllPdfThumbnails(
  file: File,
  scale = 0.55,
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
      onPageRendered?.(p, canvas.toDataURL("image/png"));
    }
  }
}

/**
 * Buat canvas baru yang diputar (90, 180, 270 derajat) untuk OCR dokumen miring seperti KTP/SLO.
 */
function rotateCanvas(src: HTMLCanvasElement, degrees: 90 | 180 | 270): HTMLCanvasElement {
  const out = document.createElement("canvas");
  const ctx = out.getContext("2d");
  if (!ctx) return src;

  if (degrees === 180) {
    out.width = src.width;
    out.height = src.height;
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(Math.PI);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
  } else {
    out.width = src.height;
    out.height = src.width;
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate((degrees * Math.PI) / 180);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
  }
  return out;
}

/**
 * Deteksi visual kartu e-KTP Indonesia (latar biru muda khas e-KTP + area pas foto merah/biru).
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

  // Sampling tiap 4 piksel untuk kecepatan tinggi
  for (let i = 0; i < d.length; i += 16) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    sampled++;

    // Latar biru cyan khas e-KTP
    if (b > r + 15 && b > 140 && g > 125 && r < 210) {
      ktpBluePixels++;
    }
    // Pas foto latar merah
    if (r > g + 40 && r > b + 40 && r > 120) {
      redPhotoPixels++;
    }
  }

  if (sampled === 0) return false;
  const blueRatio = ktpBluePixels / sampled;
  const redRatio = redPhotoPixels / sampled;

  return (blueRatio >= 0.18 && redRatio >= 0.015) || blueRatio >= 0.35;
}

/**
 * Tingkatkan kontras grayscale pada canvas sebelum OCR agar teks pudar terbaca lebih jelas.
 */
function preprocessForOcr(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const boosted = gray < 150 ? Math.max(0, gray * 0.7) : Math.min(255, gray * 1.15);
    d[i] = boosted;
    d[i + 1] = boosted;
    d[i + 2] = boosted;
  }
  ctx.putImageData(imgData, 0, 0);
}

async function createOcrWorker() {
  const { createWorker } = await import("tesseract.js");
  try {
    return await createWorker("ind+eng");
  } catch {
    return await createWorker("eng");
  }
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
  let tesseractWorker: Awaited<ReturnType<typeof createOcrWorker>> | null = null;

  try {
    for (let p = 1; p <= total; p++) {
      onProgress?.(p, total, `Membaca teks halaman ${p}/${total}...`);
      const page = await pdf.getPage(p);
      const textContent = await page.getTextContent();
      let text = textContent.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .trim();

      const preCheck = classifyPageText(text, p);

      // Jalankan OCR jika teks embedded kosong/minim ATAU belum terklasifikasi
      if (text.length < 100 || preCheck.kind === "UNKNOWN") {
        onProgress?.(p, total, `Menjalankan OCR halaman ${p}/${total}...`);
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext("2d");

        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const isVisualKtp = detectVisualKtpOnCanvas(canvas);
          preprocessForOcr(canvas);

          if (!tesseractWorker) {
            tesseractWorker = await createOcrWorker();
          }

          const res0 = await tesseractWorker.recognize(canvas);
          let ocrText = res0.data.text || "";
          let clf = classifyPageText(ocrText, p);

          // Jika masih UNKNOWN, coba rotasi 90°, 270°, 180° (untuk KTP/SLO landscape/terbalik)
          if (clf.kind === "UNKNOWN") {
            for (const angle of [90, 270, 180] as const) {
              onProgress?.(p, total, `OCR rotasi ${angle}° halaman ${p}/${total}...`);
              const rotated = rotateCanvas(canvas, angle);
              const resRot = await tesseractWorker.recognize(rotated);
              const rotText = resRot.data.text || "";
              const rotClf = classifyPageText(rotText, p);
              if (rotClf.kind !== "UNKNOWN") {
                ocrText = rotText;
                clf = rotClf;
                break;
              }
            }
          }

          // Tahap 1 fallback visual KTP: jika warna & pas foto e-KTP terdeteksi jelas meski teks buram
          if (clf.kind === "UNKNOWN" && isVisualKtp) {
            ocrText = `${ocrText} KARTU TANDA PENDUDUK KTP VISUAL DETECTED`.trim();
          }

          if (ocrText.trim().length > text.length) {
            text = `${text} ${ocrText}`.trim();
          }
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
