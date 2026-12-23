import {
  ClassificationResult,
  MappingSummaryItem,
  PageClassification,
} from "../types/ail";
import { validateIdpelLocal } from "./ailHelpers";

/**
 * Normalisasi teks OCR agar lebih toleran terhadap salah baca karakter & tanda baca.
 */
export function normalizeOcrText(raw: string): string {
  return (raw || "")
    .toUpperCase()
    .replace(/[–—−]/g, "-")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface TulMatch {
  code: string;
  kind: "PDL" | "PK" | "BA" | "SIP" | "PERMOHONAN";
}

/**
 * Deteksi kode formulir TUL dengan toleransi variasi penulisan hasil scan:
 * TUL I-11, TUL I 11, TUL I/11, TUL. I-11, TUL I – 11, TUL 1-11, TUL I-O1, dll.
 */
export function detectTulCode(normalizedText: string): TulMatch | null {
  const regex =
    /\bTUL[\s.\-:]*[I1L|!][\s.\-\/]*([0O]?1|[0O]?3|[0O]?9|1[0O]|11)\b/g;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalizedText)) !== null) {
    const rawNum = match[1].replace(/O/g, "0");
    if (rawNum === "11") return { code: "TUL I-11", kind: "PDL" };
    if (rawNum === "09" || rawNum === "9")
      return { code: "TUL I-09", kind: "PK" };
    if (rawNum === "10") return { code: "TUL I-10", kind: "BA" };
    if (rawNum === "03" || rawNum === "3")
      return { code: "TUL I-03", kind: "SIP" };
    if (rawNum === "01" || rawNum === "1")
      return { code: "TUL I-01", kind: "PERMOHONAN" };
  }
  return null;
}

/**
 * Ekstrak Nomor PJBTL dari halaman/dokumen.
 */
export function extractPjbtlNumber(normalizedText: string): string | undefined {
  const m =
    normalizedText.match(
      /(?:NOMOR|NO\.?)\s*S?PJBTL\s*[:=\-]?\s*([A-Z0-9.\-\/]{6,36})/
    ) ||
    normalizedText.match(
      /\b([A-Z0-9]{2,12}\/PJBTL\/[A-Z0-9.\-\/]{2,20})\b/
    ) ||
    normalizedText.match(/\b(PJBTL[\s\-:]*[A-Z0-9.\-\/]{5,28})\b/);

  if (!m) return undefined;
  return m[1].replace(/\s+/g, " ").trim();
}

function detectTitleMismatch(
  tulKind: TulMatch["kind"],
  text: string
): string | undefined {
  const headerArea = text.slice(0, 350);
  const hasPdlTitle = /PERUBAHAN\s+DATA\s+PELANGGA[NR]/.test(headerArea);
  const hasPkTitle =
    /PER[I1]NTAH\s+KERJA/.test(headerArea) ||
    text.includes("DIPERINTAHKAN KEPADA");
  const hasBaTitle = /BER[I1]?TA\s+ACARA/.test(headerArea);
  const hasSipTitle =
    text.includes("JAWABAN PERSETUJUAN") ||
    text.includes("SURAT IZIN PENYAMBUNGAN") ||
    /PERSETUJUAN\s+PERMOHONAN/.test(headerArea);
  const hasPermohonanTitle =
    /PERMINTAAN\s+(?:PERUBAHAN\s+DAYA|PASANG\s+BARU)/.test(headerArea);

  if (tulKind === "PDL" && !hasPdlTitle) {
    if (hasBaTitle) return "Kode TUL I-11 (PDL) tetapi isi/judul Berita Acara";
    if (hasPkTitle) return "Kode TUL I-11 (PDL) tetapi isi/judul Perintah Kerja";
  }
  if (tulKind === "PK" && !hasPkTitle) {
    if (hasBaTitle) return "Kode TUL I-09 (PK) tetapi isi/judul Berita Acara";
    if (hasPdlTitle) return "Kode TUL I-09 (PK) tetapi isi/judul PDL";
  }
  if (tulKind === "BA" && !hasBaTitle) {
    if (hasPkTitle) return "Kode TUL I-10 (BA) tetapi isi/judul Perintah Kerja";
    if (hasPdlTitle) return "Kode TUL I-10 (BA) tetapi isi/judul PDL";
  }
  if (tulKind === "SIP" && !hasSipTitle) {
    if (hasBaTitle) return "Kode TUL I-03 (SIP) tetapi isi/judul Berita Acara";
    if (hasPkTitle) return "Kode TUL I-03 (SIP) tetapi isi/judul Perintah Kerja";
  }
  if (tulKind === "PERMOHONAN" && !hasPermohonanTitle) {
    if (hasBaTitle) return "Kode TUL I-01 (PERMOHONAN) tetapi isi/judul Berita Acara";
    if (hasPkTitle) return "Kode TUL I-01 (PERMOHONAN) tetapi isi/judul Perintah Kerja";
  }
  return undefined;
}

/**
 * Klasifikasi satu halaman berdasarkan prioritas:
 * 1. Kode TUL (dengan deteksi konflik -> PERLU VERIFIKASI)
 * 2. Nomor PJBTL untuk SPJBTL
 * 3. Judul & isi formulir
 * 4. Karakteristik dokumen & OCR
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

  // 0. EXCLUDE: Kartu Keluarga (KK) tidak boleh masuk ke SLO / SPJBTL
  if (
    text.includes("KARTU KELUARGA") ||
    (text.includes("KEPALA KELUARGA") && text.includes("SUSUNAN KELUARGA"))
  ) {
    return {
      page: pageNumber,
      kind: "EXCLUDE",
      detected_code: "KK (Exclude)",
      confidence: "high",
      is_excluded: true,
      reason: "Lampiran Kartu Keluarga (KK)",
      text_snippet: snippet,
    };
  }

  // Prioritas 1: Kode TUL yang terdeteksi jelas
  const tulMatch = detectTulCode(text);
  if (tulMatch) {
    const conflict = detectTitleMismatch(tulMatch.kind, text);
    return {
      page: pageNumber,
      kind: tulMatch.kind,
      detected_code: tulMatch.code,
      confidence: conflict ? "low" : "high",
      needs_verification: Boolean(conflict),
      conflict_detail: conflict,
      reason: conflict
        ? `PERLU VERIFIKASI: ${conflict}`
        : `Terdeteksi kode formulir ${tulMatch.code}`,
      text_snippet: snippet,
    };
  }

  // Prioritas 2: Nomor PJBTL + karakteristik SPJBTL
  const pjbtlNo = extractPjbtlNumber(text);
  const hasSpjbtlTraits =
    /PERJANJ[I1]AN\s+JUAL\s+BEL[I1]\s+TENAGA\s+L[I1]STR[I1]K/.test(text) ||
    text.includes("SPJBTL") ||
    (text.includes("PASAL") &&
      text.includes("PIHAK PERTAMA") &&
      text.includes("PIHAK KEDUA")) ||
    (text.includes("PIHAK KEDUA") &&
      (text.includes("PIHAK PERTAMA") ||
        text.includes("MANAGER UNIT LAYANAN PELANGGAN")));

  if (pjbtlNo && hasSpjbtlTraits) {
    return {
      page: pageNumber,
      kind: "SPJBTL",
      detected_code: `PJBTL: ${pjbtlNo}`,
      pjbtl_number: pjbtlNo,
      confidence: "high",
      reason: `Nomor PJBTL (${pjbtlNo}) & karakteristik SPJBTL`,
      text_snippet: snippet,
    };
  }

  if (hasSpjbtlTraits || pjbtlNo) {
    return {
      page: pageNumber,
      kind: "SPJBTL",
      detected_code: pjbtlNo ? `PJBTL: ${pjbtlNo}` : "Karakteristik SPJBTL",
      pjbtl_number: pjbtlNo,
      confidence: pjbtlNo ? "high" : "medium",
      reason: pjbtlNo
        ? `Nomor PJBTL (${pjbtlNo})`
        : "Perjanjian Jual Beli Tenaga Listrik (SPJBTL)",
      text_snippet: snippet,
    };
  }

  // Prioritas 3 & 4: Judul dan isi formulir tanpa kode TUL terbaca
  if (
    /FORMUL[I1]R\s+SURVE[IY]/.test(text) ||
    text.includes("GAMBAR SITUASI") ||
    text.includes("BEBAN JURUSAN") ||
    text.includes("TEGANGAN UJUNG TIANG") ||
    text.includes("DATA GARDU") ||
    (text.includes("SURVE") &&
      (text.includes("GARDU") ||
        text.includes("TIANG") ||
        text.includes("JTR") ||
        text.includes("JTM") ||
        text.includes("SAMBUNGAN LANGSUNG")))
  ) {
    return {
      page: pageNumber,
      kind: "SURVEY",
      detected_code: "Judul Survey",
      confidence: "high",
      reason: "Formulir Survey Lapangan",
      text_snippet: snippet,
    };
  }

  // 1. SIP (CHECK SEBELUM PERMOHONAN! Karena SIP memuat "Jawaban persetujuan PASANG BARU" & "Sehubungan dengan permintaan Saudara")
  if (
    text.includes("JAWABAN PERSETUJUAN") ||
    text.includes("SURAT IZIN PENYAMBUNGAN") ||
    text.includes("PERUBAHAN TARIF DAN DAYA") ||
    text.includes("SEHUBUNGAN DENGAN PERMINTAAN") ||
    /\bNOREG\b/.test(text) ||
    (text.includes("BIAYA TOKEN") &&
      text.includes("PBJT") &&
      text.includes("LAMPIRAN"))
  ) {
    return {
      page: pageNumber,
      kind: "SIP",
      detected_code: "Judul SIP (tanpa kode TUL)",
      confidence: "high",
      reason: "Surat Jawaban Persetujuan / Izin (SIP)",
      text_snippet: snippet,
    };
  }

  if (
    /PERUBAHAN\s+DATA\s+PELANGGA[NR]/.test(text) ||
    text.includes("TUL A4") ||
    text.includes("NO. PDL") ||
    text.includes("TGL. PDL") ||
    /JEN[I1]S\s+MUTAS[I1]\s*\/\s*KOREKS[I1]/.test(text) ||
    text.includes("KODE MUTASI")
  ) {
    return {
      page: pageNumber,
      kind: "PDL",
      detected_code: "Judul PDL (tanpa kode TUL)",
      confidence: "medium",
      reason: "Perubahan Data Pelanggan",
      text_snippet: snippet,
    };
  }

  if (
    (text.includes("PERMINTAAN") &&
      (text.includes("PERUBAHAN DAYA") || text.includes("PASANG BARU")) &&
      !text.includes("JAWABAN PERSETUJUAN") &&
      !text.includes("SEHUBUNGAN DENGAN PERMINTAAN")) ||
    text.includes("TIDAK DIPUNGUT BIAYA") ||
    text.includes("TANDA TANGAN PEMINTA") ||
    /\bA5\s+TUL\b/.test(text)
  ) {
    return {
      page: pageNumber,
      kind: "PERMOHONAN",
      detected_code: "Judul Permintaan (tanpa kode TUL)",
      confidence: "medium",
      reason: "Permintaan Perubahan Daya / Pasang Baru",
      text_snippet: snippet,
    };
  }

  // Cek BA terlebih dahulu jika ada ciri kuat Berita Acara (karena BA memuat "Dasar: Perintah Kerja")
  const isStrongBa =
    /NO\.?\s*BER[I1]?TA\s+ACARA/.test(text) ||
    /TELAH\s+DITERBITKAN\s+BER[I1]?TA\s+ACARA/.test(text) ||
    /ER[I1]TA\s+ACARA/.test(text) ||
    /\bBA\d{5,10}/.test(text) ||
    (text.includes("DIPASANG") && text.includes("DIBONGKAR")) ||
    (text.includes("ALAT PEMBATAS") && text.includes("METER KWH"));

  if (isStrongBa && !text.includes("DIPERINTAHKAN KEPADA")) {
    return {
      page: pageNumber,
      kind: "BA",
      detected_code: "Judul BA (tanpa kode TUL)",
      confidence: "medium",
      reason: "Berita Acara",
      text_snippet: snippet,
    };
  }

  if (
    text.includes("DIPERINTAHKAN KEPADA") ||
    /NO\.?\s*PER[I1]NTAH\s+KERJA/.test(text) ||
    (/PER[I1]NTAH\s+KERJA/.test(text) && text.includes("UNTUK MELAKSANAKAN"))
  ) {
    return {
      page: pageNumber,
      kind: "PK",
      detected_code: "Judul PK (tanpa kode TUL)",
      confidence: "medium",
      reason: "Perintah Kerja",
      text_snippet: snippet,
    };
  }

  if (/BER[I1]?TA\s+ACARA/.test(text)) {
    return {
      page: pageNumber,
      kind: "BA",
      detected_code: "Judul BA (tanpa kode TUL)",
      confidence: "medium",
      reason: "Berita Acara",
      text_snippet: snippet,
    };
  }

  if (
    /SERT[I1]F[I1]KAT\s+LA[I1]K\s+[0O]PERAS[I1]/.test(text) ||
    text.includes("SERTIFIKAT K OPERASI") ||
    text.includes("LAIK OPERASI") ||
    text.includes("KEMENTERIAN ESDM") ||
    text.includes("NOMOR REGISTRASI") ||
    /\b(PPILN|KONSUIL|JPILP|SPILP|JASERINDO|JATILINDO|LEMBAGA INSPEKSI|NIDI)\b/.test(
      text
    )
  ) {
    return {
      page: pageNumber,
      kind: "SLO",
      detected_code: "Sertifikat Laik Operasi",
      confidence: "high",
      reason: "Sertifikat Laik Operasi (SLO)",
      text_snippet: snippet,
    };
  }

  if (/SURAT\s+PERNYATAAN/.test(text)) {
    return {
      page: pageNumber,
      kind: "SP",
      detected_code: "Surat Pernyataan",
      confidence: "high",
      reason: "Surat Pernyataan",
      text_snippet: snippet,
    };
  }

  // 11. KTP (Prioritas Tahap 1: Deteksi KTP Asli — toleran rotasi, tepi terpotong, dan typo OCR)
  const ktpSignals = [
    text.includes("KARTU TANDA PENDUDUK"),
    text.includes("PROVINSI"),
    text.includes("SEUMUR HIDUP"),
    text.includes("KEWARGANEGARAAN"),
    /\bWNI\b/.test(text),
    text.includes("GOL. DARAH") || text.includes("GOL DARAH"),
    text.includes("STATUS PERKAWINAN"),
    text.includes("PEKERJAAN"),
    text.includes("TGL LAHIR") || text.includes("TEMPAT/TGL") || text.includes("LAHIR"),
    text.includes("LAKI-LAKI") || text.includes("PEREMPUAN"),
    text.includes("RT/RW") || text.includes("KEL/DESA") || text.includes("KECAMATAN"),
    text.includes("AGAMA") || text.includes("ISLAM") || text.includes("KAWIN"),
    /\bN?IK\s*[:=\-]?\s*[0-9OIBL]{12,16}\b/.test(text),
  ].filter(Boolean).length;

  if (
    text.includes("KARTU TANDA PENDUDUK") ||
    ktpSignals >= 2 ||
    (text.includes("PROVINSI") && /\b\d{12,16}\b/.test(text))
  ) {
    return {
      page: pageNumber,
      kind: "KTP",
      detected_code: "Identitas KTP",
      confidence: "high",
      reason: "KTP asli terdeteksi (NIK & identitas kependudukan)",
      text_snippet: snippet,
    };
  }

  if (
    text.includes("TOKEN PREPAID") ||
    text.includes("CETAK TOKEN") ||
    text.includes("STRUK TOKEN") ||
    text.includes("STROOM / TOKEN")
  ) {
    return {
      page: pageNumber,
      kind: "TOKEN",
      detected_code: "Struk Token",
      confidence: "medium",
      reason: "Struk Token Prabayar",
      text_snippet: snippet,
    };
  }

  if (
    text.includes("BUKTI PEMBAYARAN") ||
    text.includes("NON TAGLIS") ||
    text.includes("STRUK PEMBAYARAN") ||
    text.includes("POS INDONESIA")
  ) {
    return {
      page: pageNumber,
      kind: "PEMBAYARAN",
      detected_code: "Bukti Pembayaran",
      confidence: "medium",
      reason: "Bukti Pembayaran",
      text_snippet: snippet,
    };
  }

  return {
    page: pageNumber,
    kind: "UNKNOWN",
    detected_code: "-",
    confidence: "low",
    reason: "Tidak teridentifikasi otomatis",
    text_snippet: snippet,
  };
}

/**
 * Ekstrak metadata IDPEL (12 digit), No. Agenda, Nomor PJBTL, Tarif/Daya, Nama Pelanggan, dan Jenis Layanan.
 */
export function extractMetadataFromText(fullText: string) {
  const upper = normalizeOcrText(fullText);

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
  const pjbtlNumber = extractPjbtlNumber(upper);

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
    pjbtl_number: pjbtlNumber,
    tarif_daya: tarifMatch ? `${tarifMatch[1]}/${tarifMatch[2]} VA` : undefined,
    jenis_layanan: jenis_layanan || undefined,
    detected_name: detectedName || undefined,
  };
}

/**
 * Klasifikasikan seluruh halaman, gabungkan halaman lanjutan multi-halaman,
 * dan susun ringkasan mapping beserta aturan fallback KTP <- BA.
 */
export function classifyAllPages(
  pageTexts: string[],
  customerName: string
): ClassificationResult {
  const pages: PageClassification[] = pageTexts.map((txt, idx) =>
    classifyPageText(txt, idx + 1)
  );

  // Sistem Penggabungan Halaman (Multi-Page Continuation)
  for (let i = 1; i < pages.length; i++) {
    const curr = pages[i];
    const prev = pages[i - 1];
    if (curr.kind !== "UNKNOWN" || prev.kind === "UNKNOWN" || prev.kind === "EXCLUDE") {
      continue;
    }

    const currText = normalizeOcrText(pageTexts[i] || "");
    const prevText = normalizeOcrText(pageTexts[i - 1] || "");

    const isSpjbtlContinuation =
      prev.kind === "SPJBTL" &&
      (currText.includes("PASAL") ||
        currText.includes("PIHAK PERTAMA") ||
        currText.includes("PIHAK KEDUA") ||
        (curr.pjbtl_number && curr.pjbtl_number === prev.pjbtl_number));

    const currAgenda = currText.match(/(?:NO\.?\s*AGENDA|AGENDA)\s*[:=\-]?\s*([A-Z0-9\-\/]{8,24})/)?.[1];
    const prevAgenda = prevText.match(/(?:NO\.?\s*AGENDA|AGENDA)\s*[:=\-]?\s*([A-Z0-9\-\/]{8,24})/)?.[1];
    const sameAgenda = Boolean(currAgenda && prevAgenda && currAgenda === prevAgenda);

    const hasContinuationCue =
      sameAgenda ||
      /HALAMAN\s*[2-9]|LANJUTAN|BERSAMBUNG/.test(currText);

    if (isSpjbtlContinuation || hasContinuationCue) {
      pages[i] = {
        ...curr,
        kind: prev.kind,
        detected_code: prev.detected_code,
        pjbtl_number: curr.pjbtl_number || prev.pjbtl_number,
        confidence: "medium",
        reason: `Lanjutan halaman ${prev.kind}`,
      };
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

  const isGenericFileName = /^(scan|doc|document|img|pdf|file|untitled)[\d_\-\s]*$/i.test(
    customerName.trim()
  );
  const resolvedName =
    isGenericFileName && meta.detected_name ? meta.detected_name : customerName;

  // Bangun tabel hasil mapping (7 dokumen inti + opsional yang ditemukan)
  const coreKinds = ["PDL", "PK", "BA", "SIP", "SPJBTL", "PERMOHONAN", "KTP"];
  const defaultCodeMap: Record<string, string> = {
    PDL: "TUL I-11",
    PK: "TUL I-09",
    BA: "TUL I-10",
    SIP: "TUL I-03",
    SPJBTL: meta.pjbtl_number ? `PJBTL: ${meta.pjbtl_number}` : "Nomor PJBTL",
    PERMOHONAN: "TUL I-01",
    KTP: "Identitas KTP",
  };

  const extraKinds = Object.keys(page_map).filter((k) => !coreKinds.includes(k));
  const allSummaryKinds = [...coreKinds, ...extraKinds];
  const baPages = page_map["BA"] || [];
  const ktpPages = page_map["KTP"] || [];
  const hasRealKtp = ktpPages.length > 0;
  const ktpMissingWithBaFallback = !hasRealKtp && baPages.length > 0;

  const ktp_status_message = hasRealKtp
    ? "KTP DITEMUKAN – menggunakan KTP asli."
    : baPages.length > 0
    ? "KTP TIDAK DITEMUKAN – menggunakan BA sebagai pengganti."
    : "KTP DAN BA TIDAK DITEMUKAN – tidak dapat dibuat.";

  const mapping_summary: MappingSummaryItem[] = allSummaryKinds.map((kind) => {
    const mappedPages = page_map[kind] || [];

    if (kind === "KTP" && ktpMissingWithBaFallback) {
      return {
        kind: "KTP",
        detected_code: "Fallback BA (TUL I-10)",
        pages: baPages,
        confidence: "Fallback",
        status: "Fallback BA",
        note: "KTP TIDAK DITEMUKAN – MENGGUNAKAN BA SEBAGAI PENGGANTI (halaman BA dipakai untuk 2 mapping)",
      };
    }

    if (kind === "KTP" && hasRealKtp) {
      return {
        kind: "KTP",
        detected_code: "Identitas KTP",
        pages: ktpPages,
        confidence: "Tinggi",
        status: "Berhasil",
        note: "KTP DITEMUKAN – menggunakan KTP asli.",
      };
    }

    if (mappedPages.length === 0) {
      return {
        kind,
        detected_code: defaultCodeMap[kind] || "-",
        pages: [],
        confidence: "-",
        status: "Tidak Ditemukan",
        note:
          kind === "KTP"
            ? "KTP DAN BA TIDAK DITEMUKAN – tidak dapat dibuat."
            : undefined,
      };
    }

    const kindPages = pages.filter((p) => p.kind === kind);
    const hasConflict = kindPages.some((p) => p.needs_verification);
    const detectedCodes = Array.from(
      new Set(kindPages.map((p) => p.detected_code).filter(Boolean))
    );
    const topConfidence = kindPages.some((p) => p.confidence === "high")
      ? "Tinggi"
      : kindPages.some((p) => p.confidence === "medium")
      ? "Sedang"
      : "Rendah";

    return {
      kind,
      detected_code: detectedCodes.join(", ") || defaultCodeMap[kind] || "-",
      pages: mappedPages,
      confidence: topConfidence,
      status: hasConflict ? "Perlu Verifikasi" : "Berhasil",
      note:
        kind === "BA" && ktpMissingWithBaFallback
          ? "Halaman BA juga digunakan untuk mapping KTP (Fallback)"
          : kindPages.find((p) => p.conflict_detail)?.conflict_detail,
    };
  });

  return {
    customer_name: resolvedName,
    total_pages: pageTexts.length,
    page_map,
    pages,
    mapping_summary,
    ambiguous_kinds,
    excluded_pages,
    has_mismatch: false,
    needs_verification: pages.some((p) => p.needs_verification),
    ktp_status_message,
    pjbtl_number: meta.pjbtl_number,
    idpel: meta.idpel,
    idpel_validation: meta.idpel_validation,
    no_agenda: meta.no_agenda,
    tarif_daya: meta.tarif_daya,
    jenis_layanan: meta.jenis_layanan,
  };
}
