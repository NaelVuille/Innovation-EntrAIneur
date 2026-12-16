// Fonction Serverless (Vercel / Netlify) lisant NVIDIA_API_KEY depuis les variables d'environnement (.env)
const DEFAULT_VISION_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const DEFAULT_TEXT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const RETIRED_MODELS = new Set([
  'meta/llama-3.2-11b-vision-instruct',
  'meta/llama-3.2-90b-vision-instruct',
  'meta/llama-3.3-70b-instruct'
]);

function resolveModel(isVision) {
  const raw = isVision ? process.env.NVIDIA_VISION_MODEL : process.env.NVIDIA_TEXT_MODEL;
  const trimmed = (raw || '').trim();
  if (!trimmed || RETIRED_MODELS.has(trimmed)) {
    return isVision ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL;
  }
  return trimmed;
}

async function callNvidiaChat(apiKey, model, systemPrompt, userContent, maxTokens = 140) {
  return fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt || 'Tu es un coach posture cru, taquin et ultra bref en français.' },
        { role: 'user', content: userContent }
      ],
      max_tokens: maxTokens,
      temperature: 0.25,
      chat_template_kwargs: { enable_thinking: false }
    })
  });
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const key = process.env.NVIDIA_API_KEY || '';
    const configured = Boolean(key && key.startsWith('nvapi-') && !key.includes('METTRE_VOTRE_CLE'));
    return res.status(200).json({
      ok: true,
      configured,
      textModel: resolveModel(false),
      visionModel: resolveModel(true)
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = (process.env.NVIDIA_API_KEY || '').trim();
  if (!apiKey || !apiKey.startsWith('nvapi-') || apiKey.includes('METTRE_VOTRE_CLE')) {
    return res.status(503).json({ error: 'NVIDIA_API_KEY non configurée sur le serveur' });
  }

  try {
    const { systemPrompt, prompt, imageBase64, maxTokens } = req.body || {};
    const parsedMax = Number(maxTokens);
    const safeMaxTokens = Number.isFinite(parsedMax)
      ? Math.max(60, Math.min(700, Math.round(parsedMax)))
      : 140;
    const isVision = Boolean(imageBase64);
    let model = resolveModel(isVision);

    const userContent = isVision
      ? [
          { type: 'text', text: prompt || 'Analyse cette posture.' },
          { type: 'image_url', image_url: { url: imageBase64 } }
        ]
      : prompt || 'Donne un conseil posture court.';

    let upstream = await callNvidiaChat(apiKey, model, systemPrompt, userContent, safeMaxTokens);
    const fallbackModel = isVision ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL;
    if ((upstream.status === 404 || upstream.status === 410) && model !== fallbackModel) {
      model = fallbackModel;
      upstream = await callNvidiaChat(apiKey, model, systemPrompt, userContent, safeMaxTokens);
    }

    if (!upstream.ok) {
      const errText = await upstream.text();
      return res.status(upstream.status).json({ error: errText || `Erreur NVIDIA (${upstream.status})` });
    }

    const data = await upstream.json();
    const msg = data?.choices?.[0]?.message;
    const reply = (msg?.content || '').trim();
    if (!reply) {
      return res.status(502).json({ error: 'Réponse vide du modèle IA' });
    }
    return res.status(200).json({ reply, model });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
