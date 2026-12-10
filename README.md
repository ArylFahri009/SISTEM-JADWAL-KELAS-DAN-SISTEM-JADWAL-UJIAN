# Sistem Akademik — Penjadwalan Kelas & Ujian Skripsi

Satu website dengan dua modul yang terpisah:

1. **Sistem Penjadwalan Kelas** — kode mata kuliah, mata kuliah, kelas, semester, dosen, hari, jam, dan ruangan.
2. **Sistem Jadwal Ujian Skripsi** — mahasiswa, NIM, program studi, judul skripsi, pembimbing, penguji, tanggal, jam, dan ruangan.

Setiap modul mendukung daftar data, pencarian, sorting, tambah data, hapus data, antrean **Queue FIFO**, dan riwayat **Stack LIFO (Undo)**. Tidak ada login.

Backend memakai Python Flask dan database SQLite. Data tersimpan di `backend/akademik.db` sehingga tetap ada setelah server dihentikan.

## Struktur folder

```text
sistem-penjadwalan-kelas-ujian-skripsi/
├── app.py                       # Shortcut untuk menjalankan backend
├── index.html                   # Frontend
├── favicon.svg
├── vercel.json
├── README.md
├── backend/
│   ├── app.py                   # REST API Flask + SQLite
│   ├── requirements.txt
│   └── akademik.db              # Dibuat otomatis saat backend pertama kali berjalan
└── assets/
    ├── css/style.css
    └── js/
        ├── config.js
        ├── api.js
        └── app.js
```

## Menjalankan di Windows / PowerShell

Buka terminal pada folder utama proyek (folder yang berisi `app.py` dan `index.html`).

### 1. Siapkan dan jalankan backend Python

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
python app.py
```

Backend berjalan di:

- `http://127.0.0.1:5000`
- Cek koneksi: `http://127.0.0.1:5000/api/health`

Biarkan terminal backend tetap berjalan.

### 2. Jalankan frontend

Buka terminal PowerShell kedua, masuk ke folder utama proyek yang sama, lalu jalankan:

```powershell
python -m http.server 5500
```

Buka browser ke `http://127.0.0.1:5500`.

Frontend mengambil data langsung dari backend. Saat database masih kosong, daftar jadwal akan kosong dan kamu dapat menambahkan data lewat formulir.

Untuk menghentikan server, tekan `Ctrl + C` pada terminal masing-masing.

## Konfigurasi API frontend

Buka `assets/js/config.js`:

```js
window.APP_CONFIG = Object.freeze({
  API_BASE_URL: 'http://127.0.0.1:5000',
  USE_MOCK: false,
  // ...
});
```

Untuk penggunaan lokal, biarkan alamat tersebut. `USE_MOCK` harus tetap `false` agar frontend tidak menggunakan data contoh.

## Daftar endpoint backend

Semua endpoint berikut sudah tersedia pada `backend/app.py`.

| Method | Endpoint | Keterangan |
|---|---|---|
| GET | `/api/health` | Cek server |
| GET | `/api/jadwal-kelas` | Daftar jadwal kelas |
| POST | `/api/jadwal-kelas` | Tambah jadwal kelas |
| DELETE | `/api/jadwal-kelas/{id}` | Hapus jadwal kelas |
| GET | `/api/jadwal-kelas/antrian` | Lihat antrean kelas |
| POST | `/api/jadwal-kelas/antrian` | Masukkan permintaan ke antrean kelas |
| POST | `/api/jadwal-kelas/antrian/proses` | Proses antrean kelas terdepan (FIFO) |
| GET | `/api/jadwal-kelas/riwayat` | Lihat riwayat kelas |
| POST | `/api/jadwal-kelas/undo` | Batalkan perubahan kelas terakhir (LIFO) |
| GET | `/api/jadwal-ujian-skripsi` | Daftar ujian skripsi |
| POST | `/api/jadwal-ujian-skripsi` | Tambah jadwal ujian skripsi |
| DELETE | `/api/jadwal-ujian-skripsi/{id}` | Hapus jadwal ujian skripsi |
| GET | `/api/jadwal-ujian-skripsi/antrian` | Lihat antrean ujian skripsi |
| POST | `/api/jadwal-ujian-skripsi/antrian` | Masukkan permintaan ke antrean ujian skripsi |
| POST | `/api/jadwal-ujian-skripsi/antrian/proses` | Proses antrean ujian terdepan (FIFO) |
| GET | `/api/jadwal-ujian-skripsi/riwayat` | Lihat riwayat ujian skripsi |
| POST | `/api/jadwal-ujian-skripsi/undo` | Batalkan perubahan ujian terakhir (LIFO) |

Endpoint daftar menerima parameter pencarian dan pengurutan:

```text
GET /api/jadwal-kelas?q=struktur&sort_by=hari&order=asc
GET /api/jadwal-ujian-skripsi?q=ayu&sort_by=tanggal_ujian&order=desc
```

Parameter:
- `q`: teks pencarian pada semua kolom data.
- `sort_by`: nama kolom sesuai pilihan sorting modul.
- `order`: `asc` atau `desc`.

### Contoh JSON jadwal kelas

```json
{
  "kode_mk": "IF204",
  "mata_kuliah": "Struktur Data",
  "kelas": "A",
  "semester": "4",
  "dosen": "Budi Santoso, M.Kom.",
  "hari": "Senin",
  "jam_mulai": "08:00",
  "jam_selesai": "09:40",
  "ruangan": "Lab 2"
}
```

### Contoh JSON jadwal ujian skripsi

```json
{
  "nama_mahasiswa": "Ayu Lestari",
  "nim": "20220001",
  "program_studi": "Informatika",
  "judul_skripsi": "Sistem Informasi Monitoring Akademik",
  "dosen_pembimbing": "Dr. Budi Santoso",
  "penguji_1": "Dr. Citra",
  "penguji_2": "Andi, M.Kom.",
  "tanggal_ujian": "2026-12-15",
  "jam_mulai": "09:00",
  "jam_selesai": "10:30",
  "ruangan": "Ruang Sidang 1"
}
```

Tanggal ujian memakai format `YYYY-MM-DD`; jam memakai format `HH:MM`. Backend memvalidasi field wajib dan jam selesai harus lebih besar daripada jam mulai.

## Cara kerja Queue dan Stack

- **Queue FIFO:** permintaan yang dimasukkan lebih dahulu akan diproses lebih dahulu. Tombol **Proses berikutnya** mengambil elemen terdepan, lalu menyimpannya sebagai jadwal.
- **Stack LIFO:** backend menyimpan riwayat perubahan. Tombol **Undo** membatalkan perubahan terakhir, termasuk tambah data, hapus data, tambah antrean, atau proses antrean.

Riwayat dan antrean untuk modul kelas dan modul ujian skripsi disimpan terpisah.

## Database

Database dibuat otomatis pada `backend/akademik.db`. Untuk mencadangkan data, salin file tersebut saat server dihentikan. Untuk mengosongkan seluruh data, hentikan server lalu hapus file database; file akan dibuat ulang saat backend dijalankan.

## Deploy ke Vercel

`vercel.json` pada proyek ini hanya untuk frontend statis. Backend Flask **tidak** otomatis berjalan di Vercel dengan konfigurasi tersebut.

Untuk penggunaan online:

1. Deploy backend Flask dan file SQLite ke hosting yang mendukung aplikasi Python serta penyimpanan persisten.
2. Pastikan backend tersedia melalui HTTPS.
3. Ubah `API_BASE_URL` pada `assets/js/config.js` ke URL backend tersebut.
4. Deploy folder frontend ke Vercel dengan Framework Preset **Other**, tanpa Build Command dan Output Directory `.`.

Catatan: SQLite cocok untuk tugas dan penggunaan lokal sederhana. Untuk server produksi yang menerima banyak pengguna secara bersamaan, gunakan database server seperti PostgreSQL.
