import { listVoices } from './_store.js';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const voices = await listVoices();
      return res.status(200).json({ ok: true, voices });
    } catch (err) {
      return res.status(200).json({
        ok: true,
        voices: [{ id: 'default', name: 'Voix par défaut', voiceId: '' }],
        warning: err.message
      });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = (process.env.FISH_AUDIO_API_KEY || '').trim();
  if (!apiKey || apiKey.includes('METTRE_VOTRE_CLE')) {
    return res.status(503).json({ error: 'FISH_AUDIO_API_KEY non configurée' });
  }

  try {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Texte requis' });
    }

    const voiceId = String(req.body?.voiceId || '').trim();
    const model = (process.env.FISH_AUDIO_MODEL || 's2.1-pro').trim();

    const body = {
      text: text.slice(0, 400),
      format: 'mp3'
    };
    if (voiceId) {
      body.reference_id = voiceId;
    }

    const upstream = await fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        model
      },
      body: JSON.stringify(body)
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: errText });
    }

    const audioBuffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(audioBuffer);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
