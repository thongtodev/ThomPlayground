/** Transport adapter only. The caller owns retry policy; POST is never retried automatically. */
export function normalizeSupabaseUrl(url = '') {
  return String(url || '').trim().replace(/\/(?:rest|auth|storage)\/v1\/?$/i, '').replace(/\/+$/, '');
}

export function createSupabaseRestClient({ url, anonKey, fetchImpl = (...args) => fetch(...args) }) {
  const baseUrl = normalizeSupabaseUrl(url);
  const key = anonKey || '';
  const headers = token => ({apikey:key, Authorization:`Bearer ${token || key}`});

  async function request(path,{method='GET',token,body,extraHeaders={}}={}) {
    const r = await fetchImpl(`${baseUrl}${path}`, {method,headers:{...headers(token),...extraHeaders},body});
    if (!r.ok) {
      let message = await r.text();
      try { const j=JSON.parse(message);message=j.message||j.error_description||j.error||message; } catch {}
      throw new Error(message || `HTTP ${r.status}`);
    }
    if (r.status===204) return null;
    const raw=await r.text();
    try { return JSON.parse(raw); } catch { return raw; }
  }

  function downloadStorageFile(name, token) {
    const path=String(name).split('/').map(encodeURIComponent).join('/');
    return fetchImpl(`${baseUrl}/storage/v1/object/authenticated/game-images/${path}`,{headers:headers(token)})
      .then(response => {
        if (!response.ok) throw new Error(`Không tải được ảnh ${name} (HTTP ${response.status}). Bản sao lưu chưa được tạo; vui lòng thử lại.`);
        return response.blob();
      });
  }
  return {request, downloadStorageFile};
}
