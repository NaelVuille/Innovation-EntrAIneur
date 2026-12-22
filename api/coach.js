// Fonction Serverless (Vercel / Netlify) lisant NVIDIA_API_KEY et GEMINI_API_KEY (secours gratuit) depuis les variables d'environnement (.env)
const DEFAULT_VISION_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const DEFAULT_TEXT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_SYSTEM_PROMPT = 'Tu es un coach posture cru, taquin et ultra bref en français.';
const RETIRED_MODELS = new Set([
  'meta/llama-3.2-11b-vision-instruct',
  'meta/llama-3.2-90b-vision-instruct',
  'meta/llama-3.3-70b-instruct'
]);

function cleanEnvValue(val) {
  return String(val || '').trim().replace(/^["']|["']$/g, '').trim();
}

function isValidNvidiaKey(key) {
  return Boolean(key && key.startsWith('nvapi-') && !key.includes('METTRE_VOTRE_CLE'));
}

function isValidGeminiKey(key) {
  return Boolean(key && key.length > 10 && !key.includes('METTRE_VOTRE_CLE'));
}

function resolveModel(isVision) {
  const raw = isVision ? process.env.NVIDIA_VISION_MODEL : process.env.NVIDIA_TEXT_MODEL;
  const trimmed = cleanEnvValue(raw);
  if (!trimmed || RETIRED_MODELS.has(trimmed)) {
    return isVision ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL;
  }
  return trimmed;
}

function resolveGeminiModel() {
  return cleanEnvValue(process.env.GEMINI_MODEL) || DEFAULT_GEMINI_MODEL;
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
        { role: 'system', content: systemPrompt || DEFAULT_SYSTEM_PROMPT },
        { role: 'user', content: userContent }
      ],
      max_tokens: maxTokens,
      temperature: 0.25,
      chat_template_kwargs: { enable_thinking: false }
    })
  });
}

async function callGeminiChat(apiKey, model, systemPrompt, prompt, imageBase64, maxTokens = 140) {
  const parts = [{ text: prompt || (imageBase64 ? 'Analyse cette posture.' : 'Donne un conseil posture court.') }];
  if (imageBase64) {
    const match = String(imageBase64).match(/^data:([^;]+);base64,(.+)$/);
    const mimeType = match ? match[1] : 'image/jpeg';
    const data = match ? match[2] : String(imageBase64);
    parts.push({ inlineData: { mimeType, data } });
  }

  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt || DEFAULT_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        maxOutputTokens: maxTokens,
        temperature: 0.25
      }
    })
  });
}

export default async function handler(req, res) {
  const nvidiaKey = cleanEnvValue(process.env.NVIDIA_API_KEY);
  const geminiKey = cleanEnvValue(process.env.GEMINI_API_KEY);
  const hasNvidia = isValidNvidiaKey(nvidiaKey);
  const hasGemini = isValidGeminiKey(geminiKey);

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      configured: hasNvidia || hasGemini,
      nvidiaConfigured: hasNvidia,
      geminiConfigured: hasGemini,
      textModel: resolveModel(false),
      visionModel: resolveModel(true),
      geminiModel: resolveGeminiModel()
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!hasNvidia && !hasGemini) {
    return res.status(503).json({
      error: 'Aucune clé IA configurée sur le serveur (NVIDIA_API_KEY ou GEMINI_API_KEY)',
      code: 'MISSING_API_KEY'
    });
  }

  try {
    const { systemPrompt, prompt, imageBase64, maxTokens } = req.body || {};
    const parsedMax = Number(maxTokens);
    const safeMaxTokens = Number.isFinite(parsedMax)
      ? Math.max(60, Math.min(700, Math.round(parsedMax)))
      : 140;
    const isVision = Boolean(imageBase64);

    let lastStatus = 502;
    let lastError = '';

    if (hasNvidia) {
      let model = resolveModel(isVision);
      const userContent = isVision
        ? [
            { type: 'text', text: prompt || 'Analyse cette posture.' },
            { type: 'image_url', image_url: { url: imageBase64 } }
          ]
        : prompt || 'Donne un conseil posture court.';

      try {
        let upstream = await callNvidiaChat(nvidiaKey, model, systemPrompt, userContent, safeMaxTokens);
        const fallbackModel = isVision ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL;
        if ((upstream.status === 404 || upstream.status === 410) && model !== fallbackModel) {
          model = fallbackModel;
          upstream = await callNvidiaChat(nvidiaKey, model, systemPrompt, userContent, safeMaxTokens);
        }

        if (upstream.ok) {
          const data = await upstream.json();
          const reply = (data?.choices?.[0]?.message?.content || '').trim();
          if (reply) {
            return res.status(200).json({ reply, model, provider: 'nvidia' });
          }
          lastStatus = 502;
          lastError = 'Réponse vide du modèle IA NVIDIA';
        } else {
          lastStatus = upstream.status;
          lastError = (await upstream.text()) || `Erreur NVIDIA (${upstream.status})`;
        }
      } catch (err) {
        lastStatus = 502;
        lastError = err?.message || 'Erreur réseau NVIDIA';
      }
    }

    if (hasGemini) {
      const geminiModel = resolveGeminiModel();
      const gRes = await callGeminiChat(geminiKey, geminiModel, systemPrompt, prompt, imageBase64, safeMaxTokens);
      if (gRes.ok) {
        const gData = await gRes.json();
        const gParts = gData?.candidates?.[0]?.content?.parts || [];
        const reply = gParts.map((p) => p?.text || '').join('').trim();
        if (reply) {
          return res.status(200).json({ reply, model: geminiModel, provider: 'gemini' });
        }
        return res.status(502).json({ error: 'Réponse vide du modèle Gemini', code: 'UPSTREAM_ERROR' });
      }
      const gErr = (await gRes.text()) || `Erreur Gemini (${gRes.status})`;
      return res.status(gRes.status).json({ error: gErr, code: 'UPSTREAM_ERROR' });
    }

    return res.status(lastStatus).json({ error: lastError, code: 'UPSTREAM_ERROR' });
  } catch (err) {
    return res.status(500).json({ error: err.message, code: 'SERVER_ERROR' });
  }
}
