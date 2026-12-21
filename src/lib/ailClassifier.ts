import {
  ClassificationResult,
  PageClassification,
} from "@/types/ail";
import { validateIdpelLocal } from "@/lib/ailHelpers";

/**
 * Klasifikasi satu halaman berdasarkan teks OCR/PDF sesuai aturan resmi PLN AIL.
 */
export function classifyPageText(
  rawText: string,
  pageNumber: number
): PageClassification {
  const text = (rawText || "").toUpperCase().replace(/\s+/g, " ").trim();
  const snippet = text.slice(0, 140);

  if (!text || text.length < 15) {
    return {
      page: pageNumber,
      kind: "UNKNOWN",
      confidence: "low",
      reason: "Teks kosong / terlalu sedikit",
      text_snippet: snippet,
    };
  }

  // 1. EXCLUDE: Kartu Keluarga (KK) tidak boleh masuk ke SLO / SPJBTL
  if (
    text.includes("KARTU KELUARGA") ||
    (text.includes("KEPALA KELUARGA") && text.includes("SUSUNAN KELUARGA"))
  ) {
    return {
      page: pageNumber,
      kind: "EXCLUDE",
      confidence: "high",
      is_excluded: true,
      reason: "Lampiran Kartu Keluarga (KK)",
      text_snippet: snippet,
    };
  }

  // 2. SURVEY (cek sebelum PERMOHONAN karena judulnya memuat "PERMOHONAN LISTRIK")
  if (
    text.includes("FORMULIR SURVEY") ||
    text.includes("FORMULIR SURVEI") ||
    (text.includes("SURVEY") &&
      (text.includes("GARDU") ||
        text.includes("TIANG") ||
        text.includes("JTR") ||
        text.includes("JTM") ||
        text.includes("BEBAN JURUSAN") ||
        text.includes("SAMBUNGAN LANGSUNG")))
  ) {
    return {
      page: pageNumber,
      kind: "SURVEY",
      confidence: "high",
      reason: "Formulir Survey Lapangan",
      text_snippet: snippet,
    };
  }

  // 3. PDL (Perubahan Data Pelanggan / TUL A4)
  if (
    text.includes("PERUBAHAN DATA PELANGGAN") ||
    text.includes("A4 TUL I-11") ||
    (text.includes("TUL A4") && !text.includes("TUL I-09") && !text.includes("TUL I-10"))
  ) {
    return {
      page: pageNumber,
      kind: "PDL",
      confidence: "high",
      reason: "Perubahan Data Pelanggan (TUL A4)",
      text_snippet: snippet,
    };
  }

  // 4. PERMOHONAN (A5 TUL I-01 / Permintaan Perubahan Daya / Pasang Baru)
  if (
    text.includes("A5 TUL I-01") ||
    text.includes("TUL I-01") ||
    (text.includes("PERMINTAAN") &&
      (text.includes("PERUBAHAN DAYA") || text.includes("PASANG BARU")))
  ) {
    return {
      page: pageNumber,
      kind: "PERMOHONAN",
      confidence: "high",
      reason: "Permohonan (A5 TUL I-01)",
      text_snippet: snippet,
    };
  }

  // 5. PK (Perintah Kerja / A4 TUL I-09) — cek sebelum BA karena PK bisa merujuk BA
  if (
    text.includes("A4 TUL I-09") ||
    text.includes("TUL I-09") ||
    text.includes("PERINTAH KERJA") ||
    text.includes("DIPERINTAHKAN KEPADA")
  ) {
    return {
      page: pageNumber,
      kind: "PK",
      confidence: "high",
      reason: "Perintah Kerja (A4 TUL I-09)",
      text_snippet: snippet,
    };
  }

  // 6. BA (Berita Acara / A4 TUL I-10)
  if (
    text.includes("A4 TUL I-10") ||
    text.includes("TUL I-10") ||
    text.includes("BERITA ACARA") ||
    text.includes("BERTA ACARA") ||
    /\bBA\d{5,10}\b/.test(text)
  ) {
    return {
      page: pageNumber,
      kind: "BA",
      confidence: "high",
      reason: "Berita Acara (A4 TUL I-10)",
      text_snippet: snippet,
    };
  }

  // 7. SPJBTL (Surat Perjanjian Jual Beli Tenaga Listrik / Closing Signature)
  if (
    text.includes("PERJANJIAN JUAL BELI TENAGA LISTRIK") ||
    text.includes("SPJBTL") ||
    (text.includes("PASAL") && text.includes("PIHAK PERTAMA") && text.includes("PIHAK KEDUA")) ||
    (text.includes("PIHAK KEDUA") &&
      (text.includes("PIHAK PERTAMA") || text.includes("MANAGER UNIT LAYANAN PELANGGAN")))
  ) {
    return {
      page: pageNumber,
      kind: "SPJBTL",
      confidence: "high",
      reason: "Perjanjian Jual Beli Tenaga Listrik (SPJBTL)",
      text_snippet: snippet,
    };
  }

  // 8. SIP (Surat Jawaban Persetujuan / A4 TUL I-03)
  if (
    text.includes("A4 TUL I-03") ||
    text.includes("TUL I-03") ||
    text.includes("JAWABAN PERSETUJUAN") ||
    text.includes("SURAT IZIN PENYAMBUNGAN") ||
    text.includes("PERUBAHAN TARIF DAN DAYA")
  ) {
    return {
      page: pageNumber,
      kind: "SIP",
      confidence: "high",
      reason: "Surat Persetujuan / Izin (A4 TUL I-03)",
      text_snippet: snippet,
    };
  }

  // 9. SLO (Sertifikat Laik Operasi)
  if (
    text.includes("SERTIFIKAT LAIK OPERASI") ||
    text.includes("SERTIFIKAT K OPERASI") ||
    text.includes("LAIK OPERASI") ||
    /\b(PPILN|KONSUIL|JPILP|SPILP|JASERINDO|JATILINDO|LEMBAGA INSPEKSI)\b/.test(text)
  ) {
    return {
      page: pageNumber,
      kind: "SLO",
      confidence: "high",
      reason: "Sertifikat Laik Operasi (SLO)",
      text_snippet: snippet,
    };
  }

  // 10. SP (Surat Pernyataan)
  if (text.includes("SURAT PERNYATAAN")) {
    return {
      page: pageNumber,
      kind: "SP",
      confidence: "high",
      reason: "Surat Pernyataan",
      text_snippet: snippet,
    };
  }

  // 11. KTP (Provinsi + NIK / Kartu Tanda Penduduk)
  if (
    text.includes("KARTU TANDA PENDUDUK") ||
    (text.includes("PROVINSI") && /\b\d{12,16}\b/.test(text)) ||
    (text.includes("NIK") && text.includes("TEMPAT/TGL LAHIR"))
  ) {
    return {
      page: pageNumber,
      kind: "KTP",
      confidence: "high",
      reason: "Kartu Tanda Penduduk (KTP)",
      text_snippet: snippet,
    };
  }

  // 12. TOKEN (Struk Token Prepaid)
  if (
    text.includes("TOKEN PREPAID") ||
    text.includes("CETAK TOKEN") ||
    text.includes("STRUK TOKEN") ||
    text.includes("STROOM / TOKEN")
  ) {
    return {
      page: pageNumber,
      kind: "TOKEN",
      confidence: "medium",
      reason: "Struk Token Prabayar",
      text_snippet: snippet,
    };
  }

  // 13. PEMBAYARAN
  if (
    text.includes("BUKTI PEMBAYARAN") ||
    text.includes("NON TAGLIS") ||
    text.includes("STRUK PEMBAYARAN") ||
    text.includes("POS INDONESIA")
  ) {
    return {
      page: pageNumber,
      kind: "PEMBAYARAN",
      confidence: "medium",
      reason: "Bukti Pembayaran",
      text_snippet: snippet,
    };
  }

  return {
    page: pageNumber,
    kind: "UNKNOWN",
    confidence: "low",
    reason: "Tidak teridentifikasi otomatis",
    text_snippet: snippet,
  };
}

/**
 * Ekstrak metadata IDPEL (12 digit), No. Agenda, Tarif/Daya, dan Jenis Layanan dari teks gabungan.
 */
export function extractMetadataFromText(fullText: string) {
  const upper = fullText.toUpperCase();

  // Cari IDPEL 12 digit (biasanya diawali 17xxxx di Lampung atau setelah label IDPEL)
  let idpel = "";
  const labeledIdpel = upper.match(/ID\s*PEL(?:ANGGAN)?\s*[:=\-]?\s*(\d{12})/);
  if (labeledIdpel) {
    idpel = labeledIdpel[1];
  } else {
    const any12 = upper.match(/\b(17\d{10})\b/) || upper.match(/\b(\d{12})\b/);
    if (any12) idpel = any12[1];
  }

  const agendaMatch = upper.match(/(?:NO\.?\s*AGENDA|AGENDA)\s*[:=\-]?\s*([A-Z0-9\-\/]{8,24})/);
  const tarifMatch = upper.match(/\b([RBSIP]\d[A-Z]?)\s*\/\s*(\d{3,7})\s*(?:VA)?\b/);

  let jenis_layanan = "";
  if (upper.includes("PASANG BARU")) jenis_layanan = "PB";
  else if (upper.includes("PERUBAHAN DAYA") || upper.includes("TAMBAH DAYA"))
    jenis_layanan = "PD";
  else if (upper.includes("BALIK NAMA")) jenis_layanan = "Balik Nama";

  return {
    idpel,
    idpel_validation: validateIdpelLocal(idpel),
    no_agenda: agendaMatch ? agendaMatch[1] : undefined,
    tarif_daya: tarifMatch ? `${tarifMatch[1]}/${tarifMatch[2]} VA` : undefined,
    jenis_layanan: jenis_layanan || undefined,
  };
}

/**
 * Klasifikasikan seluruh halaman dokumen & bangun page_map + deteksi ambigu.
 */
export function classifyAllPages(
  pageTexts: string[],
  customerName: string
): ClassificationResult {
  const pages: PageClassification[] = pageTexts.map((txt, idx) =>
    classifyPageText(txt, idx + 1)
  );

  // Rantai SPJBTL: jika ada halaman UNKNOWN tepat di antara atau setelah SPJBTL yang memuat "PASAL", gabungkan ke SPJBTL
  for (let i = 0; i < pages.length; i++) {
    if (pages[i].kind === "UNKNOWN" && pageTexts[i]?.toUpperCase().includes("PASAL")) {
      const prevIsSpjbtl = i > 0 && pages[i - 1].kind === "SPJBTL";
      const nextIsSpjbtl = i < pages.length - 1 && pages[i + 1].kind === "SPJBTL";
      if (prevIsSpjbtl || nextIsSpjbtl) {
        pages[i] = {
          ...pages[i],
          kind: "SPJBTL",
          confidence: "medium",
          reason: "Lanjutan Pasal SPJBTL",
        };
      }
    }
  }

  const page_map: Record<string, number[]> = {};
  const excluded_pages: { page: number; reason?: string }[] = [];

  for (const p of pages) {
    if (p.kind === "EXCLUDE") {
      excluded_pages.push({ page: p.page, reason: p.reason });
    } else if (p.kind !== "UNKNOWN") {
      if (!page_map[p.kind]) page_map[p.kind] = [];
      page_map[p.kind].push(p.page);
    }
  }

  const ambiguous_kinds = Object.entries(page_map)
    .filter(([kind, list]) => kind !== "SPJBTL" && list.length > 1)
    .map(([kind]) => kind);

  const meta = extractMetadataFromText(pageTexts.join("\n"));

  return {
    customer_name: customerName,
    total_pages: pageTexts.length,
    page_map,
    pages,
    ambiguous_kinds,
    excluded_pages,
    has_mismatch: false,
    ...meta,
  };
}
