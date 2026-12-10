/*
 * Konfigurasi koneksi frontend.
 * Sesuaikan API_BASE_URL dan ENDPOINTS dengan route yang benar di app.py.
 */
window.APP_CONFIG = Object.freeze({
  API_BASE_URL: 'http://127.0.0.1:5000',
  USE_MOCK: false,
  REQUEST_TIMEOUT_MS: 12000,
  ENDPOINTS: {
    kelas: {
      list: '/api/jadwal-kelas',
      create: '/api/jadwal-kelas',
      delete: '/api/jadwal-kelas/{id}',
      queue: '/api/jadwal-kelas/antrian',
      processQueue: '/api/jadwal-kelas/antrian/proses',
      history: '/api/jadwal-kelas/riwayat',
      undo: '/api/jadwal-kelas/undo'
    },
    skripsi: {
      list: '/api/jadwal-ujian-skripsi',
      create: '/api/jadwal-ujian-skripsi',
      delete: '/api/jadwal-ujian-skripsi/{id}',
      queue: '/api/jadwal-ujian-skripsi/antrian',
      processQueue: '/api/jadwal-ujian-skripsi/antrian/proses',
      history: '/api/jadwal-ujian-skripsi/riwayat',
      undo: '/api/jadwal-ujian-skripsi/undo'
    }
  }
});
