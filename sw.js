// Lưu sẵn khung trang để mở lại tức thì; dữ liệu (/api) luôn lấy từ mạng.
const V = 'ielts-shell-v3';
const SHELL = ['/', '/style.css', '/app.js', '/manifest.webmanifest', '/icons/favicon.svg', '/icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  const sameOrigin = url.origin === self.location.origin;
  const cdn = /fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net/.test(url.host);
  if (!sameOrigin && !cdn) return;
  if (req.mode === 'navigate') {
    // Trang chính: ưu tiên bản mới, mạng chậm quá 2,5 giây thì mở bản đã lưu.
    e.respondWith(caches.open(V).then(async (c) => {
      const hit = await c.match('/', { ignoreSearch: true });
      const net = fetch(req).then((r) => { if (r.ok) c.put('/', r.clone()); return r; });
      if (!hit) return net;
      return Promise.race([net.catch(() => hit), new Promise((ok) => setTimeout(() => ok(hit), 2500))]);
    }));
    return;
  }
  // Trả bản đã lưu ngay, đồng thời tải bản mới cho lần mở sau.
  e.respondWith(caches.open(V).then(async (c) => {
    const hit = await c.match(req, { ignoreSearch: sameOrigin });
    const net = fetch(req).then((r) => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
    if (hit) { e.waitUntil(net); return hit; }
    return net;
  }));
});
