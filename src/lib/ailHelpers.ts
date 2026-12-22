import {
  IdpelValidation,
  KIND_TO_CATEGORY_MAP,
  NamingOptionsPayload,
} from "../types/ail";

export function validateIdpelLocal(raw?: string | null): IdpelValidation {
  const rawStr = (raw || "").trim();
  const digitsOnly = rawStr.replace(/\D/g, "");
  if (!rawStr) {
    return {
      raw_idpel: "",
      normalized_idpel: "",
      is_present: false,
      is_valid: false,
      status: "missing",
      digit_count: 0,
      region_hint: null,
      message: "Nomor IDPEL belum ditemukan atau belum diisi.",
    };
  }
  const hasAlpha = /[A-Za-z]/.test(rawStr);
  if (!hasAlpha && /^\d{12}$/.test(digitsOnly)) {
    return {
      raw_idpel: rawStr,
      normalized_idpel: digitsOnly,
      is_present: true,
      is_valid: true,
      status: "valid",
      digit_count: 12,
      region_hint: `Wilayah ${digitsOnly.slice(0, 2)}xxx`,
      message: `IDPEL valid (12 digit: ${digitsOnly})`,
    };
  }
  return {
    raw_idpel: rawStr,
    normalized_idpel: digitsOnly,
    is_present: true,
    is_valid: false,
    status: "invalid",
    digit_count: digitsOnly.length,
    region_hint: null,
    message: `Format IDPEL tidak standar (${digitsOnly.length} digit, harus 12 digit angka).`,
  };
}

export function buildLocalPreviewName(
  kind: string,
  custName: string,
  idpelStr: string,
  opts: NamingOptionsPayload
): string {
  const safeCust = (custName || "PELANGGAN")
    .replace(/[\\/:*?"<>|]/g, "_")
    .trim();
  const safeKind = (kind || "DOKUMEN").toUpperCase();
  const safeDate = (
    opts.scan_date || new Date().toISOString().slice(0, 10)
  ).replace(/-/g, "");
  const safeIdpel = (idpelStr || "").replace(/\D/g, "") || safeCust;
  const catObj = KIND_TO_CATEGORY_MAP[safeKind];
  const catFolder = catObj ? catObj.folder : "Lainnya";

  let filename = `${safeKind}.pdf`;
  if (opts.naming_mode === "auto_info") {
    filename = `${safeIdpel}_${safeKind}_${safeDate}.pdf`;
  } else if (opts.naming_mode === "customer_kind") {
    filename = `${safeCust}_${safeKind}.pdf`;
  } else if (opts.naming_mode === "custom") {
    const tpl = opts.naming_template || "{idpel}_{jenis}_{tanggal}";
    const rendered = tpl
      .replace(/\{idpel\}/gi, safeIdpel)
      .replace(/\{jenis\}/gi, safeKind)
      .replace(/\{kategori\}/gi, catFolder)
      .replace(/\{nama\}/gi, safeCust)
      .replace(/\{tanggal\}/gi, safeDate)
      .replace(/[\\/:*?"<>|]/g, "_");
    filename = rendered.toLowerCase().endsWith(".pdf")
      ? rendered
      : `${rendered}.pdf`;
  }

  return opts.group_by_category ? `${catFolder}/${filename}` : filename;
}

export function parsePageRangeStr(str: string): number[] {
  const pages = new Set<number>();
  const parts = str
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    if (part.includes("-")) {
      const [startStr, endStr] = part.split("-").map((x) => x.trim());
      const s = parseInt(startStr, 10);
      const e = parseInt(endStr, 10);
      if (!isNaN(s) && !isNaN(e) && s <= e) {
        for (let i = s; i <= e; i++) pages.add(i);
      }
    } else {
      const n = parseInt(part, 10);
      if (!isNaN(n) && n > 0) pages.add(n);
    }
  }
  return Array.from(pages).sort((a, b) => a - b);
}

export function formatPageNumbers(pages?: number[]): string {
  if (!pages || pages.length === 0) return "";
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(", ");
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}
