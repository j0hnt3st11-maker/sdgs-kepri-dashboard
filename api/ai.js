/**
 * Vercel Serverless Function: /api/ai
 * Menghubungkan Dashboard SDGs Kepri dengan Gemini API (Free Tier).
 * Set environment variable GEMINI_API_KEY di Dashboard Vercel.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'GEMINI_API_KEY belum dikonfigurasi di Vercel.' });
  }

  try {
    const { question, year, summary } = req.body || {};
    const tahunFokus = year && year !== 'ALL' ? `Tahun ${year}` : 'Periode 2026–2030';
    const prompt = `Anda adalah Analis Kebijakan SDGs Provinsi Kepulauan Riau (RAD TPB/SDGs 2026-2030).
Fokus Analisis: ${tahunFokus}
Data ringkas saat ini:
- Total Indikator Tersedia (Lingkup Provinsi): ${summary?.total_indicators ?? '-'}
- Total Sub-Kegiatan Matriks 2b: ${summary?.total_programs ?? '-'}
- Sampel Indikator Perlu Perhatian/Off-Track: ${JSON.stringify(summary?.sample_critical ?? [])}

Pertanyaan Pengguna: "${question}"

Jawab dalam Bahasa Indonesia yang ringkas, berbasis data, dan berikan rekomendasi lintas OPD jika relevan.`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return res.status(502).json({ error: 'Gemini API error', detail: errText });
    }

    const result = await response.json();
    const answer = result?.candidates?.[0]?.content?.parts?.[0]?.text || 'Tidak ada respons dari AI.';
    return res.status(200).json({ answer });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
