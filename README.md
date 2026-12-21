# Split Dokumen AIL — Next.js (Siap Hosting Vercel)

Aplikasi web **Next.js (App Router + TypeScript + Tailwind CSS)** untuk pemisahan (*splitting*) dan klasifikasi OCR berkas master PDF Formulir Arsip Induk Langganan (AIL) PLN ULP Karang.

Berjalan **100% di browser (client-side)** tanpa backend Python dan tanpa database, sehingga langsung siap di-deploy ke **Vercel**.

## Fitur Utama
- **Upload / Drag & Drop File atau Folder PDF** langsung di browser.
- **Auto-Klasifikasi OCR (`pdfjs-dist` + `tesseract.js`)**: Deteksi otomatis dokumen `PDL`, `PERMOHONAN`, `BA`, `PK`, `SPJBTL`, `SIP`, `SP`, `KTP`, `SURVEY`, `SLO`, `TOKEN`, `PEMBAYARAN`, serta pengecualian Kartu Keluarga (`EXCLUDE`).
- **Ekstraksi Metadata**: Nomor IDPEL (validasi 12 digit), No. Agenda, Tarif/Daya, dan Jenis Layanan.
- **Review Visual & Pemetaan Halaman**: Pratinjau thumbnail halaman PDF, zoom interaktif, dan edit manual rentang halaman.
- **Lossless PDF Split & Unduh ZIP (`pdf-lib` + `jszip`)**: Pemecahan PDF tanpa kehilangan kualitas, dukungan auto-fallback (`PERMOHONAN=SIP`, `KTP=BA`), dan mode penamaan file otomatis.
- **Deteksi Duplikat (SHA-256)**, **Export Excel (`.xlsx`)**, dan **Laporan Markdown (`.md`)**.

## Menjalankan Secara Lokal
```bash
npm install
npm run dev
```
Buka `http://localhost:3000`.

## Deploy ke Vercel
Push folder `split-dokumen-ail-nextjs` ke GitHub/GitLab/Bitbucket lalu import di Vercel (Root Directory: `split-dokumen-ail-nextjs`), atau jalankan `vercel` CLI. Tidak ada environment variable atau database yang diperlukan.
