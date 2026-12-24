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
- **Alat Drawing, Fibonacci Checklist & Kotak Simulasi RR (Ramah Mouse & Layar Sentuh)**:
  - **Cursor / Select**, **Trendline**, **Horizontal Line** (dengan label harga di sumbu kanan), **Rectangle / Zona S&D**, **Text Note**.
  - **Fibonacci Retracement (0 – 4.236 / 423.6%)**: panel popup checklist rapi untuk atur tampil/sembunyi garis, tampil/sembunyi label, edit angka level, dan warna tiap level.
  - **Long Position (Buy RR)** & **Short Position (Sell RR)**: simulasi **Lot (Auto / Manual)**, **Leverage (`1:100`, `1:500`, `1:1000`)**, **Equity ($)**, **Margin ($)**, **R:R**, jarak SL/TP (USD & poin), serta estimasi **Profit / Loss dalam USD & % Equity**.
  - Semua gambar tetap menempel akurat pada koordinat waktu & harga saat berpindah timeframe (`M1–D1`) maupun saat Bar Replay.
- **Indikator Bawaan (Real-Time di M1–D1 & Bar Replay)**:
  - **Bollinger Bands (BB)**: atur Period (default `20`), Deviasi (`2.0`), sumber harga (`O/H/L/C`), warna & ketebalan Upper/Middle/Lower, serta latar transparan tipis.
  - **Moving Average / EMA (3 Slot Independen)**: tipe `SMA` / `EMA` / `WMA`, Period bebas (`5`, `10`, `20`, `50`, `200`, dll.), sumber harga, warna, dan ketebalan garis.
- **Simulasi Akun Paper Trading, Garis Bid/Ask & Jurnal Backtest (Terpisah dari Alat Gambar RR)**:
  - **Akun Simulasi (tombol Akun)**: toggle ON/OFF, Modal Awal (`$1000`), Leverage (`1:100 / 1:500 / 1:1000`), Spread XAUUSD (`$0.25` / `25 pts`), ringkasan live Balance, Equity, Floating P&L, Margin Terpakai, Win Rate, dan Reset Akun.
  - **Garis Bid & Ask Realistis**: muncul saat Simulasi Akun ON & Bar Replay aktif (`BUY` buka di Ask / tutup di Bid, `SELL` buka di Bid / tutup di Ask).
  - **Order Eksekusi (Sidebar Kiri)**: **Instant Order (Buy/Sell Market)** dan **Pending Order (Buy/Sell Limit & Stop)** dengan garis Entry/SL/TP yang bisa digeser naik-turun langsung di grafik beserta tombol tutup/batal cepat (`×`).
  - **Evaluasi Akurat Per M1 & Jurnal Backtest (tombol Jurnal)**: evaluasi SL/TP & Pending Order per candle M1 selama Bar Replay (aturan konservatif SL lebih dulu jika terkena bersama), tabel jurnal lengkap + statistik (`Win Rate`, `Net P&L`, `Profit Factor`, `Max Drawdown`), **Export Jurnal CSV**, dan tersimpan otomatis di `localStorage` serta **Save/Load JSON**.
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
