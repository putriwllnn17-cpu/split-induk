export interface IdpelValidation {
  raw_idpel: string;
  normalized_idpel: string;
  is_present: boolean;
  is_valid: boolean;
  status: "valid" | "invalid" | "missing";
  digit_count: number;
  region_hint: string | null;
  message: string;
}

export interface PageClassification {
  page: number;
  kind: string;
  detected_code?: string;
  pjbtl_number?: string;
  confidence?: "high" | "medium" | "low" | string;
  reason?: string;
  needs_verification?: boolean;
  conflict_detail?: string;
  visual_ktp?: boolean;
  customer_mismatch?: boolean;
  is_excluded?: boolean;
  text_snippet?: string;
}

export interface MappingSummaryItem {
  kind: string;
  detected_code: string;
  pages: number[];
  confidence: string;
  status: "Berhasil" | "Fallback BA" | "Perlu Verifikasi" | "Tidak Ditemukan";
  note?: string;
}

export interface ClassificationResult {
  customer_name: string;
  total_pages: number;
  page_map: Record<string, number[]>;
  pages: PageClassification[];
  mapping_summary: MappingSummaryItem[];
  ambiguous_kinds: string[];
  excluded_pages: { page: number; reason?: string }[];
  has_mismatch: boolean;
  needs_verification?: boolean;
  ktp_status_message?: string;
  pjbtl_number?: string;
  idpel?: string;
  idpel_validation?: IdpelValidation;
  no_agenda?: string;
  tarif_daya?: string;
  jenis_layanan?: string;
}

export interface SplitBlobOutput {
  kind: string;
  filename: string;
  blob: Blob;
  pages: number[];
  fallback?: boolean;
  fallback_from?: string;
}

export interface CustomerFileItem {
  id: string;
  file: File;
  customer_name: string;
  filename: string;
  size_bytes: number;
  sha256: string;
  page_count: number;
  idpel?: string;
  idpel_validation?: IdpelValidation;
  no_agenda?: string;
  tarif_daya?: string;
  jenis_layanan?: string;
  is_duplicate?: boolean;
  duplicate_of?: string;
  classification?: ClassificationResult | null;
  pageMap?: Record<string, number[]> | null;
  splitBlobs?: SplitBlobOutput[] | null;
  status: "pending" | "classified" | "split" | "error";
  errorMessage?: string;
}

export type NamingMode = "bare" | "auto_info" | "customer_kind" | "custom";

export interface NamingOptionsPayload {
  naming_mode: NamingMode;
  naming_template: string;
  scan_date: string;
  group_by_category: boolean;
  bare_names: boolean;
}

export interface DocCategoryConfig {
  code: string;
  label: string;
  shortLabel: string;
  folder: string;
  kinds: string[];
}

export const REQUIRED_KINDS = [
  "PDL",
  "BA",
  "KTP",
  "PK",
  "SPJBTL",
  "SIP",
  "PERMOHONAN",
] as const;

export const OPTIONAL_KINDS = [
  "SURVEY",
  "SP",
  "SLO",
  "TOKEN",
  "PEMBAYARAN",
] as const;

export const KINDS = [
  "PDL",
  "PERMOHONAN",
  "BA",
  "PK",
  "SPJBTL",
  "SIP",
  "SP",
  "KTP",
  "SURVEY",
  "SLO",
  "TOKEN",
  "PEMBAYARAN",
] as const;

export const DOC_CATEGORY_CONFIG: DocCategoryConfig[] = [
  {
    code: "AIL_UTAMA",
    label: "Dokumen Induk AIL",
    shortLabel: "Induk AIL",
    folder: "Dokumen Induk AIL",
    kinds: ["PDL", "PERMOHONAN", "SIP", "SPJBTL", "PK", "BA"],
  },
  {
    code: "ADMINISTRASI_PELANGGAN",
    label: "Administrasi Pelanggan",
    shortLabel: "Admin",
    folder: "Administrasi Pelanggan",
    kinds: ["KTP", "SP", "PEMBAYARAN", "TOKEN"],
  },
  {
    code: "TEKNIS_LAPANGAN",
    label: "Teknis & Inspeksi",
    shortLabel: "Teknis",
    folder: "Teknis & Inspeksi",
    kinds: ["SURVEY", "SLO"],
  },
  {
    code: "ARSIP_MASTER",
    label: "Berkas Master Utuh",
    shortLabel: "Master",
    folder: "Master",
    kinds: ["MASTER"],
  },
];

export const KIND_TO_CATEGORY_MAP: Record<string, DocCategoryConfig> = {};
DOC_CATEGORY_CONFIG.forEach((cat) => {
  cat.kinds.forEach((k) => {
    KIND_TO_CATEGORY_MAP[k] = cat;
  });
});

export const DOC_FILTER_CONFIG = [
  { kind: "PDL", label: "PDL (Perubahan Data Pelanggan)", standard: true, category: "AIL_UTAMA" },
  { kind: "PERMOHONAN", label: "PERMOHONAN (Permintaan Pasang/Daya)", standard: true, category: "AIL_UTAMA" },
  { kind: "BA", label: "BA (Berita Acara)", standard: true, category: "AIL_UTAMA" },
  { kind: "PK", label: "PK (Perintah Kerja)", standard: true, category: "AIL_UTAMA" },
  { kind: "SPJBTL", label: "SPJBTL (Perjanjian Listrik)", standard: true, category: "AIL_UTAMA" },
  { kind: "SIP", label: "SIP (Surat Persetujuan / Izin)", standard: true, category: "AIL_UTAMA" },
  { kind: "KTP", label: "KTP (Identitas Pelanggan)", standard: true, category: "ADMINISTRASI_PELANGGAN" },
  { kind: "TOKEN", label: "TOKEN (Struk Token Prepaid)", standard: false, category: "ADMINISTRASI_PELANGGAN" },
  { kind: "PEMBAYARAN", label: "PEMBAYARAN (Bukti Bayar Bank/POS)", standard: false, category: "ADMINISTRASI_PELANGGAN" },
  { kind: "SP", label: "SP (Surat Pernyataan Bermeterai)", standard: false, category: "ADMINISTRASI_PELANGGAN" },
  { kind: "SURVEY", label: "SURVEY (Survey Lapangan)", standard: false, category: "TEKNIS_LAPANGAN" },
  { kind: "SLO", label: "SLO (Sertifikat Laik Operasi)", standard: false, category: "TEKNIS_LAPANGAN" },
];
