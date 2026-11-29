// Optional server-side proxy (Vercel serverless function) so the Gemini key never reaches the browser.
// Set GEMINI_API_KEY in the deployment's environment variables.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'POST only' } });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: { message: 'GEMINI_API_KEY is not set on the server' } });
  const { ping, model, body } = req.body || {};
  if (ping) return res.status(200).json({ ok: true });
  if (!/^[\w.-]+$/.test(model || '') || !body) return res.status(400).json({ error: { message: 'model and body are required' } });
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  res.status(r.status).json(await r.json().catch(() => ({ error: { message: 'Bad response from model API' } })));
};
