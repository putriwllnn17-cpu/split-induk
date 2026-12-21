import {
  ClassificationResult,
  PageClassification,
} from "@/types/ail";
import { validateIdpelLocal } from "@/lib/ailHelpers";

/**
 * Normalisasi teks OCR agar lebih toleran terhadap salah baca karakter (1/I, 0/O, spasi ganda).
 */
function normalizeOcrText(raw: string): string {
  return (raw || "")
    .toUpperCase()
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Klasifikasi satu halaman berdasarkan teks OCR/PDF sesuai aturan resmi PLN AIL.
 */
export function classifyPageText(
  rawText: string,
  pageNumber: number
): PageClassification {
  const text = normalizeOcrText(rawText);
  const snippet = text.slice(0, 140);

  if (!text || text.length < 12) {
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
    /FORMUL[I1]R\s+SURVE[IY]/.test(text) ||
    (text.includes("SURVE") &&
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
    /PERUBAHAN\s+DATA\s+PELANGGA[NR]/.test(text) ||
    /A4\s+TUL\s*[I1]-11/.test(text) ||
    (text.includes("TUL A4") && !/TUL\s*[I1]-(09|10)/.test(text))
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
    /A5\s+TUL\s*[I1]-[0O]1/.test(text) ||
    /TUL\s*[I1]-[0O]1/.test(text) ||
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
    /A4\s+TUL\s*[I1]-[0O]9/.test(text) ||
    /TUL\s*[I1]-[0O]9/.test(text) ||
    /PER[I1]NTAH\s+KERJA/.test(text) ||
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
    /A4\s+TUL\s*[I1]-1[0O]/.test(text) ||
    /TUL\s*[I1]-1[0O]/.test(text) ||
    /BER[I1]?TA\s+ACARA/.test(text) ||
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
    /PERJANJ[I1]AN\s+JUAL\s+BEL[I1]\s+TENAGA\s+L[I1]STR[I1]K/.test(text) ||
    text.includes("SPJBTL") ||
    (text.includes("PASAL") &&
      text.includes("PIHAK PERTAMA") &&
      text.includes("PIHAK KEDUA")) ||
    (text.includes("PIHAK KEDUA") &&
      (text.includes("PIHAK PERTAMA") ||
        text.includes("MANAGER UNIT LAYANAN PELANGGAN")))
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
    /A4\s+TUL\s*[I1]-[0O]3/.test(text) ||
    /TUL\s*[I1]-[0O]3/.test(text) ||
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
    /SERT[I1]F[I1]KAT\s+LA[I1]K\s+[0O]PERAS[I1]/.test(text) ||
    text.includes("SERTIFIKAT K OPERASI") ||
    text.includes("LAIK OPERASI") ||
    /\b(PPILN|KONSUIL|JPILP|SPILP|JASERINDO|JATILINDO|LEMBAGA INSPEKSI)\b/.test(
      text
    )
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
  if (/SURAT\s+PERNYATAAN/.test(text)) {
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
    (text.includes("NIK") &&
      (text.includes("TEMPAT") ||
        text.includes("GOL. DARAH") ||
        text.includes("KEWARGANEGARAAN")))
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
 * Ekstrak metadata IDPEL (12 digit), No. Agenda, Tarif/Daya, Nama Pelanggan, dan Jenis Layanan.
 */
export function extractMetadataFromText(fullText: string) {
  const upper = normalizeOcrText(fullText);

  // Cari IDPEL 12 digit (termasuk yang terpisah spasi atau tanda hubung, misal 1710 0123 4567)
  let idpel = "";
  const labeledIdpel = upper.match(
    /ID\s*PEL(?:ANGGAN)?\s*[:=\-]?\s*([\d\s\-]{12,18})/
  );
  if (labeledIdpel) {
    const digits = labeledIdpel[1].replace(/\D/g, "");
    if (digits.length >= 12) {
      idpel = digits.slice(0, 12);
    }
  }
  if (!idpel) {
    const any12 = upper.match(/\b(17\d{10})\b/) || upper.match(/\b(\d{12})\b/);
    if (any12) idpel = any12[1];
  }

  const agendaMatch = upper.match(
    /(?:NO\.?\s*AGENDA|AGENDA)\s*[:=\-]?\s*([A-Z0-9\-\/]{8,24})/
  );
  const tarifMatch = upper.match(
    /\b([RBSIP]\d[A-Z]?)\s*\/\s*(\d{3,7})\s*(?:VA)?\b/
  );

  // Ekstrak Nama Pelanggan jika tertulis eksplisit
  let detectedName = "";
  const nameMatch = upper.match(
    /(?:NAMA\s+PELANGGAN|NAMA\s+PEMOHON)\s*[:=\-]\s*([A-Z][A-Z\s'.]{2,40}?)(?:\s+(?:ALAMAT|IDPEL|TARIF|NO|DAYA|NIK)|\s*$)/
  );
  if (nameMatch) {
    detectedName = nameMatch[1].trim();
  }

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
    detected_name: detectedName || undefined,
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
    if (
      pages[i].kind === "UNKNOWN" &&
      pageTexts[i]?.toUpperCase().includes("PASAL")
    ) {
      const prevIsSpjbtl = i > 0 && pages[i - 1].kind === "SPJBTL";
      const nextIsSpjbtl =
        i < pages.length - 1 && pages[i + 1].kind === "SPJBTL";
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

  // Gunakan nama dari teks jika nama file generik (scan001, document, dll)
  const isGenericFileName = /^(scan|doc|document|img|pdf|file|untitled)[\d_\-\s]*$/i.test(
    customerName.trim()
  );
  const resolvedName =
    isGenericFileName && meta.detected_name ? meta.detected_name : customerName;

  return {
    customer_name: resolvedName,
    total_pages: pageTexts.length,
    page_map,
    pages,
    ambiguous_kinds,
    excluded_pages,
    has_mismatch: false,
    idpel: meta.idpel,
    idpel_validation: meta.idpel_validation,
    no_agenda: meta.no_agenda,
    tarif_daya: meta.tarif_daya,
    jenis_layanan: meta.jenis_layanan,
  };
}
