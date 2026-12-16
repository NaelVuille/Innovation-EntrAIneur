import { listVoices } from './_store.js';

export default async function handler(req, res) {
  if (req.method === 'GET' && req.query?.sample !== '1') {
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

  const isSample = req.method === 'GET' && req.query?.sample === '1';
  if (req.method !== 'POST' && !isSample) {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = (process.env.FISH_AUDIO_API_KEY || '').trim();
  if (!apiKey || apiKey.includes('METTRE_VOTRE_CLE')) {
    return res.status(503).json({ error: 'FISH_AUDIO_API_KEY non configurée' });
  }

  try {
    const sampleParam = String(req.query?.text || '').trim().slice(0, 200);
    const text = isSample ? (sampleParam || 'Ceci est la voix du coach') : String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Texte requis' });
    }

    const voiceId = String((isSample ? req.query?.voiceId : req.body?.voiceId) || '').trim();
    const model = (process.env.FISH_AUDIO_MODEL || 's2.1-pro').trim();

    const body = {
      text: text.slice(0, 400),
      format: 'mp3',
      mp3_bitrate: 64,
      latency: 'balanced'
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
    res.setHeader('Cache-Control', isSample ? 'public, max-age=86400, s-maxage=86400' : 'no-store');
    return res.status(200).send(audioBuffer);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
