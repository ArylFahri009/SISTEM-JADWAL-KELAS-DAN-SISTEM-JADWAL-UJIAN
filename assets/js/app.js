(function () {
  'use strict';

  const MODULES = {
    kelas: {
      title: 'Sistem Penjadwalan Kelas',
      singular: 'jadwal kelas',
      description: 'Atur jadwal perkuliahan, dosen, kelas, dan ruangan dalam satu tempat.',
      fields: [
        { name: 'kode_mk', label: 'Kode mata kuliah', placeholder: 'Contoh: IF204', required: true },
        { name: 'mata_kuliah', label: 'Mata kuliah', placeholder: 'Nama mata kuliah', required: true, full: true },
        { name: 'kelas', label: 'Kelas', placeholder: 'Contoh: A / 2A', required: true },
        { name: 'semester', label: 'Semester', placeholder: 'Contoh: 4', required: false },
        { name: 'dosen', label: 'Dosen pengampu', placeholder: 'Nama dosen', required: true, full: true },
        { name: 'hari', label: 'Hari', type: 'select', options: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'], required: true },
        { name: 'ruangan', label: 'Ruangan', placeholder: 'Contoh: Lab 2 / R.203', required: true },
        { name: 'jam_mulai', label: 'Jam mulai', type: 'time', required: true },
        { name: 'jam_selesai', label: 'Jam selesai', type: 'time', required: true }
      ],
      sortOptions: [
        ['hari', 'Hari'], ['mata_kuliah', 'Mata kuliah'], ['jam_mulai', 'Jam mulai'],
        ['ruangan', 'Ruangan'], ['dosen', 'Dosen']
      ]
    },
    skripsi: {
      title: 'Sistem Jadwal Ujian Skripsi',
      singular: 'jadwal ujian skripsi',
      description: 'Kelola agenda sidang, mahasiswa, dosen penguji, waktu, dan ruang ujian.',
      fields: [
        { name: 'nama_mahasiswa', label: 'Nama mahasiswa', placeholder: 'Nama lengkap mahasiswa', required: true, full: true },
        { name: 'nim', label: 'NIM', placeholder: 'Nomor induk mahasiswa', required: true },
        { name: 'program_studi', label: 'Program studi', placeholder: 'Contoh: Informatika', required: false },
        { name: 'judul_skripsi', label: 'Judul skripsi', placeholder: 'Judul penelitian / skripsi', required: true, full: true },
        { name: 'dosen_pembimbing', label: 'Dosen pembimbing', placeholder: 'Nama dosen pembimbing', required: true },
        { name: 'penguji_1', label: 'Dosen penguji 1', placeholder: 'Nama dosen penguji', required: true },
        { name: 'penguji_2', label: 'Dosen penguji 2', placeholder: 'Nama dosen penguji', required: false },
        { name: 'tanggal_ujian', label: 'Tanggal ujian', type: 'date', required: true },
        { name: 'jam_mulai', label: 'Jam mulai', type: 'time', required: true },
        { name: 'jam_selesai', label: 'Jam selesai', type: 'time', required: true },
        { name: 'ruangan', label: 'Ruangan', placeholder: 'Contoh: Ruang Sidang 1', required: true }
      ],
      sortOptions: [
        ['tanggal_ujian', 'Tanggal ujian'], ['nama_mahasiswa', 'Nama mahasiswa'],
        ['jam_mulai', 'Jam mulai'], ['ruangan', 'Ruangan'], ['dosen_pembimbing', 'Pembimbing']
      ]
    }
  };

  const state = {
    activeModule: 'kelas',
    modules: {
      kelas: { items: [], queue: [], history: [], loading: true, error: '', queueError: '', historyError: '', search: '', sortBy: 'hari', order: 'asc', formOpen: false },
      skripsi: { items: [], queue: [], history: [], loading: true, error: '', queueError: '', historyError: '', search: '', sortBy: 'tanggal_ujian', order: 'asc', formOpen: false }
    }
  };

  const appContent = document.getElementById('appContent');
  const connectionDot = document.getElementById('connectionDot');
  const connectionText = document.getElementById('connectionText');
  const toastRegion = document.getElementById('toastRegion');
  const searchTimers = {};
  let successfulModules = 0;

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function getCollection(response) {
    if (Array.isArray(response)) return response;
    if (!response || typeof response !== 'object') return [];
    const candidates = [response.items, response.data, response.results, response.jadwal, response.antrian, response.riwayat];
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) return candidate;
      if (candidate && typeof candidate === 'object') {
        for (const nested of [candidate.items, candidate.results, candidate.jadwal, candidate.antrian, candidate.riwayat]) {
          if (Array.isArray(nested)) return nested;
        }
      }
    }
    return [];
  }

  function getId(item) {
    if (!item || typeof item !== 'object') return '';
    return item.id ?? item.jadwal_id ?? item.id_jadwal ?? item.id_ujian ?? item.ujian_id ?? item.uuid ?? '';
  }

  function firstValue(item, keys, fallback = '') {
    for (const key of keys) {
      const value = item && item[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') return value;
    }
    return fallback;
  }

  function titleFor(moduleName, item) {
    if (moduleName === 'kelas') return firstValue(item, ['mata_kuliah', 'nama_mata_kuliah', 'nama_matkul', 'mataKuliah', 'title', 'name'], 'Mata kuliah belum diberi nama');
    return firstValue(item, ['nama_mahasiswa', 'mahasiswa', 'nama', 'title', 'name'], 'Nama mahasiswa belum tersedia');
  }

  function subtitleFor(moduleName, item) {
    if (moduleName === 'kelas') {
      const code = firstValue(item, ['kode_mk', 'kode_matkul', 'kode'], '');
      const group = firstValue(item, ['kelas', 'nama_kelas'], '');
      return [code, group ? `Kelas ${group}` : ''].filter(Boolean).join(' • ') || 'Informasi kelas';
    }
    return firstValue(item, ['judul_skripsi', 'judul', 'topik_skripsi'], 'Judul skripsi belum tersedia');
  }

  function metaFor(moduleName, item) {
    if (moduleName === 'kelas') {
      return [
        ['clock', [firstValue(item, ['hari'], ''), firstValue(item, ['jam_mulai', 'waktu_mulai'], ''), firstValue(item, ['jam_selesai', 'waktu_selesai'], '')].filter(Boolean).join(', ')],
        ['user', firstValue(item, ['dosen', 'nama_dosen', 'dosen_pengampu'], '')],
        ['map', firstValue(item, ['ruangan', 'ruang'], '')]
      ].filter((entry) => entry[1]);
    }
    return [
      ['calendar', formatDate(firstValue(item, ['tanggal_ujian', 'tanggal', 'tanggal_sidang'], ''))],
      ['clock', [firstValue(item, ['jam_mulai', 'waktu_mulai'], ''), firstValue(item, ['jam_selesai', 'waktu_selesai'], '')].filter(Boolean).join('–')],
      ['map', firstValue(item, ['ruangan', 'ruang'], '')],
      ['user', firstValue(item, ['dosen_pembimbing', 'pembimbing'], '')]
    ].filter((entry) => entry[1]);
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  }

  function icon(name) {
    const paths = {
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      user: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
      map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/>',
      calendar: '<rect x="3" y="4.5" width="18" height="17" rx="2"/><path d="M7 2.5v4M17 2.5v4M3.5 9h17"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
      stack: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5M3 16.5l9 4.5 9-4.5"/>',
      list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
      trash: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 14h11l1-14M9 7V4h6v3"/>',
      refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.5-3"/>',
      close: '<path d="m6 6 12 12M18 6 6 18"/>',
      undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 0 14h-2"/>',
      chevron: '<path d="m7 10 5 5 5-5"/>'
    };
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
  }

  function updateConnection() {
    if (successfulModules === 2) {
      connectionDot.className = 'connection-dot is-online';
      connectionText.textContent = 'Backend terhubung';
    } else if (successfulModules === 1) {
      connectionDot.className = 'connection-dot is-online';
      connectionText.textContent = 'Backend aktif · sebagian modul';
    } else {
      connectionDot.className = 'connection-dot is-offline';
      connectionText.textContent = 'Backend tidak terhubung';
    }
  }

  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'is-error' : 'is-success'}`;
    toast.textContent = message;
    toastRegion.appendChild(toast);
    window.setTimeout(() => toast.remove(), 3800);
  }

  async function refreshModule(moduleName, { quiet = false } = {}) {
    const moduleState = state.modules[moduleName];
    const wasLoaded = !moduleState.loading;
    moduleState.loading = !wasLoaded;
    if (!quiet) render();

    let listSucceeded = false;
    try {
      const response = await window.AppApi.list(moduleName, {
        search: moduleState.search,
        sortBy: moduleState.sortBy,
        order: moduleState.order
      });
      moduleState.items = getCollection(response);
      moduleState.error = '';
      listSucceeded = true;
    } catch (error) {
      moduleState.error = error.message || 'Gagal memuat data.';
    }

    const [queueResult, historyResult] = await Promise.allSettled([
      window.AppApi.getQueue(moduleName),
      window.AppApi.getHistory(moduleName)
    ]);

    if (queueResult.status === 'fulfilled') {
      moduleState.queue = getCollection(queueResult.value);
      moduleState.queueError = '';
    } else {
      moduleState.queue = [];
      moduleState.queueError = queueResult.reason?.message || 'Antrean belum dapat dimuat.';
    }

    if (historyResult.status === 'fulfilled') {
      moduleState.history = getCollection(historyResult.value);
      moduleState.historyError = '';
    } else {
      moduleState.history = [];
      moduleState.historyError = historyResult.reason?.message || 'Riwayat belum dapat dimuat.';
    }

    moduleState.loading = false;
    return listSucceeded;
  }

  async function refreshAll() {
    const results = await Promise.all(['kelas', 'skripsi'].map((name) => refreshModule(name, { quiet: true })));
    successfulModules = results.filter(Boolean).length;
    updateConnection();
    render();
  }

  function renderTabs() {
    document.querySelectorAll('.module-tab').forEach((tab) => {
      const active = tab.dataset.module === state.activeModule;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
  }

  function renderStats(moduleName, moduleState) {
    const items = moduleState.items;
    const today = new Date();
    let todayCount = 0;
    if (moduleName === 'kelas') {
      const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      todayCount = items.filter((item) => String(firstValue(item, ['hari'], '')).toLowerCase() === dayNames[today.getDay()].toLowerCase()).length;
    } else {
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      todayCount = items.filter((item) => String(firstValue(item, ['tanggal_ujian', 'tanggal', 'tanggal_sidang'], '')).slice(0, 10) === todayKey).length;
    }
    return `
      <div class="stats-row">
        <div class="stat-card"><span>Total jadwal</span><strong>${items.length}</strong></div>
        <div class="stat-card"><span>${moduleName === 'kelas' ? 'Jadwal hari ini' : 'Ujian hari ini'}</span><strong>${todayCount}</strong></div>
        <div class="stat-card"><span>Dalam antrean</span><strong>${moduleState.queue.length}</strong></div>
      </div>`;
  }

  function renderRecord(moduleName, item, index) {
    const id = getId(item);
    const title = titleFor(moduleName, item);
    const subtitle = subtitleFor(moduleName, item);
    const metadata = metaFor(moduleName, item).map(([kind, value]) => `
      <span class="meta-item">${icon(kind)}<span>${escapeHtml(value)}</span></span>`).join('');
    const identity = id !== '' ? `data-id="${escapeHtml(id)}"` : '';
    return `
      <article class="record-card">
        <div class="record-main">
          <div class="record-title-row">
            <h3 class="record-title">${escapeHtml(title)}</h3>
            <span class="status-pill">Terjadwal</span>
          </div>
          <p class="record-subtitle">${escapeHtml(subtitle)}</p>
          <div class="record-meta">${metadata || '<span class="meta-item">Detail belum tersedia</span>'}</div>
        </div>
        <div class="record-actions">
          <span class="side-note">#${index + 1}</span>
          ${id !== '' ? `<button class="btn btn-danger btn-small" type="button" data-action="delete" data-module="${moduleName}" ${identity}>${icon('trash')} Hapus</button>` : '<span class="side-note">ID belum tersedia</span>'}
        </div>
      </article>`;
  }

  function renderSortOptions(moduleName, moduleState) {
    return MODULES[moduleName].sortOptions.map(([value, label]) =>
      `<option value="${escapeHtml(value)}" ${moduleState.sortBy === value ? 'selected' : ''}>${escapeHtml(label)}</option>`
    ).join('');
  }

  function renderFormField(field) {
    const required = field.required ? 'required' : '';
    const full = field.full ? 'full' : '';
    let control;
    if (field.type === 'select') {
      control = `<select class="field" name="${field.name}" ${required}><option value="">Pilih ${escapeHtml(field.label.toLowerCase())}</option>${field.options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('')}</select>`;
    } else {
      const type = field.type || 'text';
      control = `<input class="field" type="${type}" name="${field.name}" placeholder="${escapeHtml(field.placeholder || '')}" ${required}>`;
    }
    return `<div class="form-field ${full}"><label for="field-${field.name}">${escapeHtml(field.label)}${field.required ? ' *' : ''}</label>${control.replace('<select ', `<select id="field-${field.name}" `).replace('<input ', `<input id="field-${field.name}" `)}</div>`;
  }

  function renderForm(moduleName, moduleState) {
    if (!moduleState.formOpen) return '';
    return `
      <div class="add-panel is-open">
        <form id="scheduleForm" class="form-box" data-module="${moduleName}">
          <div class="form-top"><strong>Tambah ${escapeHtml(MODULES[moduleName].singular)}</strong><button class="btn btn-quiet btn-small" type="button" data-action="close-form" aria-label="Tutup form">${icon('close')}</button></div>
          <div class="form-grid">${MODULES[moduleName].fields.map(renderFormField).join('')}</div>
          <div class="form-actions">
            <button class="btn btn-secondary" type="submit" data-mode="queue">${icon('list')} Masukkan ke antrean</button>
            <button class="btn btn-primary" type="submit" data-mode="direct">${icon('plus')} Simpan jadwal</button>
          </div>
        </form>
      </div>`;
  }

  function renderError(moduleName, moduleState) {
    if (!moduleState.error) return '';
    return `<div class="error-state"><strong>Data belum berhasil dimuat.</strong><br>${escapeHtml(moduleState.error)}<br><button class="btn btn-danger btn-small" type="button" data-action="retry" data-module="${moduleName}">${icon('refresh')} Coba lagi</button></div>`;
  }

  function renderRecords(moduleName, moduleState) {
    if (moduleState.loading && moduleState.items.length === 0) {
      return '<div class="empty-state"><span class="loader"></span><p>Sedang memuat data...</p></div>';
    }
    if (moduleState.error && moduleState.items.length === 0) return '';
    if (!moduleState.items.length) {
      return `<div class="empty-state"><span class="empty-icon">${icon('calendar')}</span><strong>Belum ada ${escapeHtml(MODULES[moduleName].singular)}.</strong><br>Tambahkan data baru atau periksa koneksi backend.</div>`;
    }
    return moduleState.items.map((item, index) => renderRecord(moduleName, item, index)).join('');
  }

  function renderQueueItem(item, index) {
    const title = firstValue(item, ['mata_kuliah', 'nama_mahasiswa', 'judul_skripsi', 'nama', 'title', 'name'], 'Permintaan jadwal');
    const detail = firstValue(item, ['hari', 'tanggal_ujian', 'tanggal', 'ruangan', 'created_at', 'waktu'], 'Menunggu diproses');
    return `<div class="queue-item"><span class="queue-number">${index + 1}</span><div class="queue-copy"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span></div></div>`;
  }

  function renderHistoryItem(item) {
    const title = firstValue(item, ['aksi', 'action', 'aktivitas', 'jenis'], 'Perubahan data');
    const detail = firstValue(item, ['deskripsi', 'description', 'nama_mahasiswa', 'mata_kuliah', 'judul_skripsi', 'created_at', 'waktu'], 'Tersimpan dalam riwayat');
    return `<div class="history-item"><span class="stack-symbol">${icon('stack')}</span><div class="history-copy"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span></div></div>`;
  }

  function renderQueue(moduleName, moduleState) {
    const contents = moduleState.queue.length
      ? moduleState.queue.map(renderQueueItem).join('')
      : `<div class="empty-state"><span class="empty-icon">${icon('list')}</span>Belum ada permintaan dalam antrean.</div>`;
    return `
      <section class="panel side-panel">
        <div class="panel-head"><div class="panel-title-wrap"><h2 class="panel-title">Antrean pemrosesan</h2><p class="panel-subtitle">Queue · FIFO (First In, First Out)</p></div><span class="counter">${moduleState.queue.length}</span></div>
        ${moduleState.queueError ? `<div class="inline-warning">${escapeHtml(moduleState.queueError)}</div>` : ''}
        <div class="side-content"><div class="queue-list">${contents}</div><div class="side-footer"><span class="side-note">Data paling awal diproses lebih dulu.</span><button class="btn btn-primary btn-small" type="button" data-action="process-queue" data-module="${moduleName}" ${moduleState.queue.length ? '' : 'disabled'}>Proses berikutnya</button></div></div>
      </section>`;
  }

  function renderHistory(moduleName, moduleState) {
    const contents = moduleState.history.length
      ? moduleState.history.slice(0, 5).map(renderHistoryItem).join('')
      : `<div class="empty-state"><span class="empty-icon">${icon('stack')}</span>Belum ada riwayat perubahan.</div>`;
    return `
      <section class="panel side-panel">
        <div class="panel-head"><div class="panel-title-wrap"><h2 class="panel-title">Riwayat perubahan</h2><p class="panel-subtitle">Stack · LIFO (Last In, First Out)</p></div><span class="counter">${moduleState.history.length}</span></div>
        ${moduleState.historyError ? `<div class="inline-warning">${escapeHtml(moduleState.historyError)}</div>` : ''}
        <div class="side-content"><div class="history-list">${contents}</div><div class="side-footer"><span class="side-note">Undo membatalkan perubahan terakhir.</span><button class="btn btn-secondary btn-small" type="button" data-action="undo" data-module="${moduleName}" ${moduleState.history.length ? '' : 'disabled'}>${icon('undo')} Undo</button></div></div>
      </section>`;
  }

  function render() {
    renderTabs();
    const moduleName = state.activeModule;
    const moduleState = state.modules[moduleName];
    const moduleInfo = MODULES[moduleName];
    if (!moduleState) return;

    appContent.innerHTML = `
      <div class="module-layout">
        <section class="main-column">
          <section class="panel">
            <div class="panel-head">
              <div class="panel-title-wrap"><h2 class="panel-title">${escapeHtml(moduleInfo.title)}</h2><p class="panel-subtitle">${escapeHtml(moduleInfo.description)}</p></div>
              <span class="counter">${moduleState.items.length}</span>
            </div>
            ${renderStats(moduleName, moduleState)}
            <div class="toolbar">
              <div class="search-wrap">${icon('search')}<input class="field search-input" id="searchInput" type="search" placeholder="Cari ${moduleName === 'kelas' ? 'mata kuliah, dosen, atau ruangan' : 'mahasiswa, NIM, atau judul skripsi'}..." value="${escapeHtml(moduleState.search)}" aria-label="Cari data"></div>
              <select class="select-field" id="sortSelect" aria-label="Urutkan berdasarkan">${renderSortOptions(moduleName, moduleState)}</select>
              <select class="select-field order-select" id="orderSelect" aria-label="Arah pengurutan"><option value="asc" ${moduleState.order === 'asc' ? 'selected' : ''}>Naik (A–Z)</option><option value="desc" ${moduleState.order === 'desc' ? 'selected' : ''}>Turun (Z–A)</option></select>
              <div class="section-action"><button class="btn btn-primary" type="button" data-action="toggle-form">${icon('plus')} Tambah jadwal</button></div>
            </div>
            ${renderError(moduleName, moduleState)}
            ${renderForm(moduleName, moduleState)}
            <div class="records-wrap">${renderRecords(moduleName, moduleState)}</div>
          </section>
        </section>
        <aside class="side-column">
          ${renderQueue(moduleName, moduleState)}
          ${renderHistory(moduleName, moduleState)}
        </aside>
      </div>`;
  }

  function getFormPayload(form) {
    const data = new FormData(form);
    const payload = {};
    for (const [key, value] of data.entries()) {
      const clean = String(value).trim();
      if (clean !== '') payload[key] = clean;
    }
    return payload;
  }

  async function handleFormSubmit(event) {
    const form = event.target.closest('#scheduleForm');
    if (!form) return;
    event.preventDefault();
    if (!form.reportValidity()) return;

    const moduleName = form.dataset.module;
    const mode = event.submitter?.dataset.mode || 'direct';
    const payload = getFormPayload(form);
    const buttons = Array.from(form.querySelectorAll('button[type="submit"]'));
    buttons.forEach((button) => { button.disabled = true; });

    try {
      if (mode === 'queue') {
        await window.AppApi.enqueue(moduleName, payload);
        showToast('Permintaan berhasil dimasukkan ke antrean.');
      } else {
        await window.AppApi.create(moduleName, payload);
        showToast('Jadwal berhasil disimpan.');
      }
      state.modules[moduleName].formOpen = false;
      await refreshModule(moduleName, { quiet: true });
      successfulModules = Math.max(successfulModules, 1);
      updateConnection();
      render();
    } catch (error) {
      showToast(error.message || 'Aksi gagal dilakukan.', 'error');
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  async function deleteRecord(moduleName, id) {
    if (!window.confirm('Hapus jadwal ini?')) return;
    try {
      await window.AppApi.remove(moduleName, id);
      showToast('Jadwal berhasil dihapus.');
      await refreshModule(moduleName, { quiet: true });
      updateConnection();
      render();
    } catch (error) {
      showToast(error.message || 'Jadwal gagal dihapus.', 'error');
    }
  }

  async function processQueue(moduleName) {
    try {
      await window.AppApi.processNext(moduleName);
      showToast('Antrean terdepan berhasil diproses.');
      await refreshModule(moduleName, { quiet: true });
      updateConnection();
      render();
    } catch (error) {
      showToast(error.message || 'Antrean gagal diproses.', 'error');
    }
  }

  async function undo(moduleName) {
    if (!window.confirm('Batalkan perubahan terakhir?')) return;
    try {
      await window.AppApi.undo(moduleName);
      showToast('Undo berhasil dijalankan.');
      await refreshModule(moduleName, { quiet: true });
      updateConnection();
      render();
    } catch (error) {
      showToast(error.message || 'Undo gagal dijalankan.', 'error');
    }
  }

  document.querySelector('.module-tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('[data-module].module-tab');
    if (!tab) return;
    state.activeModule = tab.dataset.module;
    render();
  });

  appContent.addEventListener('click', async (event) => {
    const actionElement = event.target.closest('[data-action]');
    if (!actionElement) return;
    const action = actionElement.dataset.action;
    const moduleName = actionElement.dataset.module || state.activeModule;

    if (action === 'toggle-form') {
      state.modules[state.activeModule].formOpen = !state.modules[state.activeModule].formOpen;
      render();
    } else if (action === 'close-form') {
      state.modules[state.activeModule].formOpen = false;
      render();
    } else if (action === 'retry') {
      await refreshModule(moduleName, { quiet: true });
      updateConnection();
      render();
    } else if (action === 'delete') {
      await deleteRecord(moduleName, actionElement.dataset.id);
    } else if (action === 'process-queue') {
      await processQueue(moduleName);
    } else if (action === 'undo') {
      await undo(moduleName);
    }
  });

  appContent.addEventListener('submit', handleFormSubmit);

  appContent.addEventListener('input', (event) => {
    if (event.target.id !== 'searchInput') return;
    const moduleName = state.activeModule;
    state.modules[moduleName].search = event.target.value;
    window.clearTimeout(searchTimers[moduleName]);
    searchTimers[moduleName] = window.setTimeout(async () => {
      await refreshModule(moduleName, { quiet: true });
      updateConnection();
      render();
    }, 450);
  });

  appContent.addEventListener('change', async (event) => {
    const moduleName = state.activeModule;
    const moduleState = state.modules[moduleName];
    if (event.target.id === 'sortSelect') {
      moduleState.sortBy = event.target.value;
    } else if (event.target.id === 'orderSelect') {
      moduleState.order = event.target.value;
    } else {
      return;
    }
    await refreshModule(moduleName, { quiet: true });
    updateConnection();
    render();
  });

  const today = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  const todayLabel = document.getElementById('todayLabel');
  if (todayLabel) todayLabel.querySelector('span').textContent = today;

  refreshAll();
})();
