import assert from "node:assert/strict";
import { classifyAllPages, classifyPageText, detectTulCode, normalizeOcrText } from "../src/lib/ailClassifier";

// 1. Semua dokumen tersedia
{
  const pages = [
    "PERUBAHAN DATA PELANGGAN TUL I-11 IDPEL 171001234567",
    "PERMINTAAN PERUBAHAN DAYA A5 TUL I-01",
    "SURAT JAWABAN PERSETUJUAN A4 TUL I-03",
    "PERJANJIAN JUAL BELI TENAGA LISTRIK NOMOR PJBTL: 001/PJBTL/2026 PIHAK PERTAMA PIHAK KEDUA",
    "PERINTAH KERJA DIPERINTAHKAN KEPADA A4 TUL I-09",
    "BERITA ACARA PEMASANGAN A4 TUL I-10",
    "PROVINSI LAMPUNG KARTU TANDA PENDUDUK NIK 1871012345670001",
  ];
  const res = classifyAllPages(pages, "BUDI SANTOSO");
  assert.deepEqual(res.page_map.PDL, [1]);
  assert.deepEqual(res.page_map.PERMOHONAN, [2]);
  assert.deepEqual(res.page_map.SIP, [3]);
  assert.deepEqual(res.page_map.SPJBTL, [4]);
  assert.deepEqual(res.page_map.PK, [5]);
  assert.deepEqual(res.page_map.BA, [6]);
  assert.deepEqual(res.page_map.KTP, [7]);
  assert.equal(res.pjbtl_number, "001/PJBTL/2026");
  assert.equal(res.idpel, "171001234567");
  assert.equal(res.needs_verification, false);
}

// 2 & 3. KTP tidak tersedia tetapi BA tersedia -> Fallback BA tanpa menghapus BA
{
  const pages = [
    "PERUBAHAN DATA PELANGGAN TUL I-11",
    "BERITA ACARA PEMASANGAN TUL I-10",
  ];
  const res = classifyAllPages(pages, "SITI AMINAH");
  assert.deepEqual(res.page_map.BA, [2]);
  assert.equal(res.page_map.KTP, undefined);
  const ktpRow = res.mapping_summary.find((r) => r.kind === "KTP");
  const baRow = res.mapping_summary.find((r) => r.kind === "BA");
  assert.equal(ktpRow?.status, "Fallback BA");
  assert.deepEqual(ktpRow?.pages, [2]);
  assert.equal(baRow?.status, "Berhasil");
  assert.deepEqual(baRow?.pages, [2]);
}

// 4. Variasi penulisan kode TUL hasil scan buram
{
  assert.equal(detectTulCode(normalizeOcrText("TUL I 11"))?.kind, "PDL");
  assert.equal(detectTulCode(normalizeOcrText("TUL I/09"))?.kind, "PK");
  assert.equal(detectTulCode(normalizeOcrText("TUL. I-10"))?.kind, "BA");
  assert.equal(detectTulCode(normalizeOcrText("TUL I – 03"))?.kind, "SIP");
  assert.equal(detectTulCode(normalizeOcrText("TUL 1-O1"))?.kind, "PERMOHONAN");
}

// 5. Dokumen tidak memiliki kode TUL yang terbaca -> fallback judul & isi
{
  const p = classifyPageText("PERUBAHAN DATA PELANGGAN DAYA 1300 VA", 1);
  assert.equal(p.kind, "PDL");
  assert.equal(p.confidence, "medium");
}

// 6 & 7. Multi-halaman dalam satu dokumen (SPJBTL 3 halaman + lanjutan agenda sama)
{
  const pages = [
    "PERJANJIAN JUAL BELI TENAGA LISTRIK NOMOR PJBTL: 999/PJBTL/2026 PASAL 1",
    "PASAL 2 HAK DAN KEWAJIBAN PIHAK PERTAMA DAN PIHAK KEDUA",
    "TANDA TANGAN PIHAK KEDUA DAN PIHAK PERTAMA MANAGER UNIT LAYANAN PELANGGAN",
    "BERITA ACARA TUL I-10 NO. AGENDA: AGD-2026-001",
    "LAMPIRAN HALAMAN 2 NO. AGENDA: AGD-2026-001",
  ];
  const res = classifyAllPages(pages, "MULTI HALAMAN");
  assert.deepEqual(res.page_map.SPJBTL, [1, 2, 3]);
  assert.deepEqual(res.page_map.BA, [4, 5]);
}

// 8. Kode TUL terbaca tetapi isi dokumen tidak sesuai -> PERLU VERIFIKASI
{
  const pages = ["BERITA ACARA PENYAMBUNGAN TUL I-09"];
  const res = classifyAllPages(pages, "KONFLIK");
  assert.equal(res.needs_verification, true);
  assert.equal(res.pages[0].needs_verification, true);
  const pkRow = res.mapping_summary.find((r) => r.kind === "PK");
  assert.equal(pkRow?.status, "Perlu Verifikasi");
}

// 9. Kasus A-D Prioritas KTP Asli vs Fallback BA (termasuk KTP terpotong tepi seperti halaman 12)
{
  // Kasus A: KTP asli ada (meski NIK terpotong menjadi "IK") & BA ada -> wajib pakai KTP asli!
  const kasusA = classifyAllPages(
    [
      "BERITA ACARA PEMASANGAN TUL I-10",
      "PROVINSI LAMPUNG KOTA BANDAR LAMPUNG IK : 1871040801810006 MOHD SUHENDRA LAKI-LAKI SEUMUR HIDUP WNI",
    ],
    "ASNAWATI"
  );
  assert.deepEqual(kasusA.page_map.KTP, [2]);
  assert.deepEqual(kasusA.page_map.BA, [1]);
  assert.equal(kasusA.ktp_status_message, "KTP DITEMUKAN – menggunakan KTP asli.");

  // Kasus B: KTP tidak ada, BA ada -> fallback BA, BA tetap tersimpan
  const kasusB = classifyAllPages(["BERITA ACARA TUL I-10"], "KASUS B");
  assert.equal(kasusB.page_map.KTP, undefined);
  assert.deepEqual(kasusB.page_map.BA, [1]);
  assert.equal(kasusB.ktp_status_message, "KTP TIDAK DITEMUKAN – menggunakan BA sebagai pengganti.");

  // Kasus C: KTP ada, BA tidak ada -> KTP asli, BA tidak ditemukan
  const kasusC = classifyAllPages(
    ["PROVINSI LAMPUNG KOTA BANDAR LAMPUNG NIK 1871040801810006 SEUMUR HIDUP WNI"],
    "KASUS C"
  );
  assert.deepEqual(kasusC.page_map.KTP, [1]);
  assert.equal(kasusC.page_map.BA, undefined);
  assert.equal(kasusC.ktp_status_message, "KTP DITEMUKAN – menggunakan KTP asli.");

  // Kasus D: KTP dan BA sama-sama tidak ada
  const kasusD = classifyAllPages(["PERUBAHAN DATA PELANGGAN TUL I-11"], "KASUS D");
  assert.equal(kasusD.page_map.KTP, undefined);
  assert.equal(kasusD.page_map.BA, undefined);
  assert.equal(kasusD.ktp_status_message, "KTP DAN BA TIDAK DITEMUKAN – tidak dapat dibuat.");
}

// 10. Regresi: Hal 3 BA (tanpa kode TUL terbaca, memuat "Dasar: Perintah Kerja") vs Hal 4 PK
{
  const res = classifyAllPages(
    [
      "NO BERITA ACARA: BA17100-09212026095454401 PADA HARI INI TELAH DITERBITKAN BERITA ACARA DASAR: PERMOHONAN PERINTAH KERJA SPK17100/260921/4515 PELAKSANAAN DIPASANG DIBONGKAR",
      "NO PERINTAH KERJA: SPK17100/260921/4515 PERINTAH KERJA DIPERINTAHKAN KEPADA 1. UNTUK MELAKSANAKAN PENYAMBUNGAN BARU",
    ],
    "REGRESI BA VS PK"
  );
  assert.deepEqual(res.page_map.BA, [1]);
  assert.deepEqual(res.page_map.PK, [2]);
  assert.equal(res.ktp_status_message, "KTP TIDAK DITEMUKAN – menggunakan BA sebagai pengganti.");
}

// 11. Regresi: Hal 10 SIP (tanpa kode TUL terbaca, memuat "Jawaban persetujuan PASANG BARU" & "Sehubungan dengan permintaan") vs Hal 2 PERMOHONAN
{
  const res = classifyAllPages(
    [
      "PERMINTAAN PASANG BARU UNTUK MEMPEROLEH FORMULIR INI TIDAK DIPUNGUT BIAYA TANDA TANGAN PEMINTA",
      "NOMOR 17100/260828/3862 LAMPIRAN 1 (SATU) BERKAS PERIHAL JAWABAN PERSETUJUAN PASANG BARU SEHUBUNGAN DENGAN PERMINTAAN SAUDARA NOREG 1710012088736",
    ],
    "REGRESI SIP VS PERMOHONAN"
  );
  assert.deepEqual(res.page_map.PERMOHONAN, [1]);
  assert.deepEqual(res.page_map.SIP, [2]);
}

console.log("ALL 8 SCENARIO + KTP KASUS A-D TESTS PASSED!");
