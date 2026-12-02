// Fonction Serverless (Vercel / Netlify) lisant NVIDIA_API_KEY depuis les variables d'environnement (.env)
export default async function handler(req, res) {
  if (req.method === 'GET') {
    const key = process.env.NVIDIA_API_KEY || '';
    const configured = Boolean(key && key.startsWith('nvapi-') && !key.includes('METTRE_VOTRE_CLE'));
    return res.status(200).json({
      ok: true,
      configured,
      textModel: process.env.NVIDIA_TEXT_MODEL || 'meta/llama-3.3-70b-instruct'
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey || !apiKey.startsWith('nvapi-') || apiKey.includes('METTRE_VOTRE_CLE')) {
    return res.status(503).json({ error: 'NVIDIA_API_KEY non configurée dans .env' });
  }

  try {
    const { systemPrompt, prompt, imageBase64 } = req.body || {};
    const model = imageBase64
      ? process.env.NVIDIA_VISION_MODEL || 'meta/llama-3.2-11b-vision-instruct'
      : process.env.NVIDIA_TEXT_MODEL || 'meta/llama-3.3-70b-instruct';

    const userContent = imageBase64
      ? [
          { type: 'text', text: prompt || 'Analyse cette posture.' },
          { type: 'image_url', image_url: { url: imageBase64 } }
        ]
      : prompt || 'Donne un conseil posture court.';

    const upstream = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt || 'Tu es un coach posture concis en français.' },
          { role: 'user', content: userContent }
        ],
        max_tokens: 240,
        temperature: 0.4
      })
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: errText });
    }

    const data = await upstream.json();
    const reply = data?.choices?.[0]?.message?.content?.trim() || '';
    return res.status(200).json({ reply, model });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
