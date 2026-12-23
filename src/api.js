export const API = 'https://migme.go.altare.global';
export const WS = 'wss://migme.go.altare.global/ws';
export const IMAGE_COST = 20;

let token = localStorage.getItem('miggy_token') || '';
export const getToken = () => token;
export function setToken(t) {
  token = t || '';
  if (token) localStorage.setItem('miggy_token', token);
  else localStorage.removeItem('miggy_token');
}

async function friendlyFetch(url, init) {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error('Tidak bisa terhubung ke server Miggy. Cek koneksi lalu coba lagi.');
  }
}

export async function api(path, opts = {}) {
  const r = await friendlyFetch(API + path, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('Error ' + r.status));
  return data;
}

// Unggah biner mentah (avatar/gambar): body = Blob JPEG.
export async function apiBinary(path, blob, extraHeaders = {}) {
  const r = await friendlyFetch(API + path, {
    method: 'POST',
    headers: {
      'Content-Type': blob.type || 'image/jpeg',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...extraHeaders,
    },
    body: blob,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('Error ' + r.status));
  return data;
}

// Gambar pesan wajib auth: ambil sebagai blob lalu object URL.
const blobCache = new Map();
export async function imageObjectUrl(imageUrl) {
  if (!imageUrl) return null;
  if (blobCache.has(imageUrl)) return blobCache.get(imageUrl);
  const r = await friendlyFetch(API + imageUrl, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  if (!r.ok) throw new Error('Gambar tidak bisa dimuat');
  const url = URL.createObjectURL(await r.blob());
  blobCache.set(imageUrl, url);
  return url;
}

// Kecilkan gambar (file/kamera) jadi JPEG maks maxDim px, kualitas 0.82.
export function downscaleToJpeg(source, maxDim = 1280) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(source);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => (blob ? resolve({ blob, width: w, height: h }) : reject(new Error('Gagal memproses gambar'))),
        'image/jpeg', 0.82,
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('File bukan gambar yang valid')); };
    img.src = url;
  });
}
