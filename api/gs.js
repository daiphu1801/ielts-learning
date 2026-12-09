// Cổng nối giữa trang web và Google Sheet (Apps Script).
// Biến môi trường trên Vercel: APPS_SCRIPT_URL, API_KEY
const ALLOWED = new Set(['people', 'login', 'today', 'setField', 'logListening', 'logWords',
  'checkList', 'submitCheck', 'reviewList', 'markReviewed', 'markWords', 'progress']);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Chỉ nhận POST' });
  const url = process.env.APPS_SCRIPT_URL, key = process.env.API_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Chưa cấu hình APPS_SCRIPT_URL hoặc API_KEY trên Vercel.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  if (!body || !ALLOWED.has(body.action)) return res.status(400).json({ ok: false, error: 'Hành động không hợp lệ' });
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, key }),
      redirect: 'follow'
    });
    const text = await r.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { ok: false, error: 'Apps Script trả về dữ liệu lạ. Kiểm tra lại link triển khai.' }; }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(data);
  } catch (e) {
    return res.status(502).json({ ok: false, error: 'Không kết nối được Google Sheet: ' + e.message });
  }
}
