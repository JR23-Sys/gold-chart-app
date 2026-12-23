# GOLD CHART APP — Charting Lokal & iPad mini (XAUUSD / GOLD)

Aplikasi web charting ringan bergaya TradingView untuk latihan & analisis **Gold Spot (XAUUSD / GOLD)** — berjalan **100% OFFLINE** saat dibuka lokal di komputer (tanpa CDN) dan siap dipasang via **Add to Home Screen** di **iPad mini** melalui GitHub Pages.

---

## Fitur Lengkap (Tahap 1 + 2 + 3)

- **Grafik Bersih & Responsif**: Latar default putih bersih tanpa grid, tema **Putih Bersih / Gelap**, kustomisasi warna candle & sumbu, serta tombol cepat **Candlestick / Line Chart**.
- **Multi-Timeframe (`M1` – `D1`) + Offset Broker XM**: Agregasi otomatis dari satu pita data M1 (`XM Auto GMT+2/+3`, `GMT+2`, `GMT+3`, `UTC`, `WIB`).
  - Di komputer lokal: otomatis memuat **2 tahun penuh (`data/XAUUSD_M1_2Y.js`)**.
  - Di GitHub Pages / iPad mini: otomatis memuat **3 bulan ringan (`data/XAUUSD_M1_3M.js`, ~1,38 MB)** agar super cepat & hemat memori, serta tetap tersedia tombol **CSV** untuk import data lebih panjang.
- **Penanda Sesi Pasar & Period Separator (Ala MT5)**:
  - Sesi **Asia** (00–09 UTC), **London** (07–16 UTC), **New York** (13–22 UTC) — aktif di `M1–H1`, otomatis tersembunyi di `H4` & `D1`.
  - **Period Separator**: garis putus-putus lembut (`M1–H1` per Hari, `H4` per Minggu, `D1` per Bulan), ikut terpotong rapi saat Bar Replay aktif.
- **Mesin Bar Replay (`M1` – `D1`)**:
  - **Select Cut Point (✂)**, **Step Back (`←`)**, **Play / Pause (`Spasi`)**, **Step Forward (`→`)**, kecepatan **1x / 2x / 5x / 10x**, serta mode **Per Menit (M1)** (candle & sumbu tumbuh perlahan) dan **Per Candle Aktif**.
- **Alat Drawing & Kotak Risk-to-Reward (Ramah Mouse & Layar Sentuh)**:
  - **Cursor / Select**, **Trendline**, **Horizontal Line** (dengan label harga di sumbu kanan), **Rectangle / Zona S&D**, **Fibonacci Retracement** (level & label bisa dikustomisasi), **Text Note**, serta **Long Position (Buy RR)** & **Short Position (Sell RR)** dengan **Kalkulator Lot otomatis** (standar kontrak XAUUSD `100 oz`, risiko USD bisa diubah langsung di popup).
  - Semua gambar tetap menempel akurat pada koordinat waktu & harga saat berpindah timeframe (`M1–D1`) maupun saat Bar Replay.
- **Auto-Save + Save / Load Layout JSON**:
  - Setiap gambar & pengaturan tersimpan otomatis ke `localStorage`.
  - Gunakan menu **JSON → Save JSON / Load JSON** untuk memindahkan analisis antar Surface Laptop Go, PC utama, dan iPad mini.

---

## Cara Penggunaan

### Di Komputer (100% Offline)
1. Buka folder `GOLD_CHART_APP` lalu klik dua kali **`index.html`**.
2. Untuk memperbarui data M1 terbaru dari XM Global MT5, klik dua kali **`Update_Data_MT5.bat`** (mode *Incremental Update* cepat tanpa duplikat).

### Di iPad mini (Chrome / Safari)
1. Buka URL GitHub Pages aplikasi ini di **Safari** (atau Chrome) pada iPad mini.
2. Untuk tampilan layar penuh seperti aplikasi native: ketuk ikon **Share** → pilih **Add to Home Screen (Tambahkan ke Layar Utama)**.
