/* Semua komunikasi HTTP harus melalui file ini. */
(function () {
  'use strict';

  const config = window.APP_CONFIG;

  function buildUrl(path, query) {
    const base = (config.API_BASE_URL || '').replace(/\/$/, '');
    const url = new URL(`${base}${path}`, window.location.href);
    if (query && typeof query === 'object') {
      Object.entries(query).forEach(([key, value]) => {
        if (value !== undefined && value !== null && String(value).trim() !== '') {
          url.searchParams.set(key, String(value));
        }
      });
    }
    return url.toString();
  }

  function resolveEndpoint(moduleName, key, id) {
    const moduleConfig = config.ENDPOINTS[moduleName];
    if (!moduleConfig || !moduleConfig[key]) {
      throw new Error(`Endpoint ${key} untuk modul ${moduleName} belum dikonfigurasi.`);
    }
    let path = moduleConfig[key];
    if (id !== undefined && id !== null) {
      path = path.replace('{id}', encodeURIComponent(String(id)));
    }
    return path;
  }

  async function request(path, options = {}, query = null) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), config.REQUEST_TIMEOUT_MS || 12000);
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    const requestOptions = { ...options, headers, signal: controller.signal };

    if (requestOptions.body && typeof requestOptions.body !== 'string') {
      headers['Content-Type'] = 'application/json';
      requestOptions.body = JSON.stringify(requestOptions.body);
    }

    try {
      const response = await fetch(buildUrl(path, query), requestOptions);
      const contentType = response.headers.get('content-type') || '';
      let responseBody = null;
      if (response.status !== 204) {
        if (contentType.includes('application/json')) {
          responseBody = await response.json();
        } else {
          const raw = await response.text();
          responseBody = raw ? { message: raw } : null;
        }
      }

      if (!response.ok) {
        const message = responseBody && (responseBody.message || responseBody.error || responseBody.detail);
        throw new Error(message || `Permintaan gagal (${response.status} ${response.statusText}).`);
      }
      return responseBody;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Koneksi ke backend melewati batas waktu. Periksa server Python.');
      }
      if (error instanceof TypeError) {
        throw new Error('Tidak dapat menghubungi backend. Pastikan server Python aktif dan alamat API benar.');
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  const api = {
    list(moduleName, filters = {}) {
      const query = {
        q: filters.search,
        sort_by: filters.sortBy,
        order: filters.order
      };
      return request(resolveEndpoint(moduleName, 'list'), { method: 'GET' }, query);
    },
    create(moduleName, payload) {
      return request(resolveEndpoint(moduleName, 'create'), { method: 'POST', body: payload });
    },
    remove(moduleName, id) {
      return request(resolveEndpoint(moduleName, 'delete', id), { method: 'DELETE' });
    },
    getQueue(moduleName) {
      return request(resolveEndpoint(moduleName, 'queue'), { method: 'GET' });
    },
    enqueue(moduleName, payload) {
      return request(resolveEndpoint(moduleName, 'queue'), { method: 'POST', body: payload });
    },
    processNext(moduleName) {
      return request(resolveEndpoint(moduleName, 'processQueue'), { method: 'POST', body: {} });
    },
    getHistory(moduleName) {
      return request(resolveEndpoint(moduleName, 'history'), { method: 'GET' });
    },
    undo(moduleName) {
      return request(resolveEndpoint(moduleName, 'undo'), { method: 'POST', body: {} });
    }
  };

  window.AppApi = Object.freeze(api);
})();
