/**
 * Client IA & Voix — Passe par /api/coach (Vision/Texte NVIDIA) et /api/tts (Fish Audio)
 * Aucune fausse analyse caméra en local : si le serveur Vision ne répond pas, l'état est signalé clairement.
 */
window.CadenceAI = (() => {
  let currentAudio = null;
  let currentObjectUrl = null;
  let ttsAbort = null;

  async function callCoachEndpoint(payload) {
    let status = 0;
    let detail = '';

    try {
      const res = await fetch('./api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      status = res.status;
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.reply) {
        return { ok: true, reply: data.reply, model: data.model || null };
      }
      detail = data?.error ? String(data.error) : `HTTP ${status}`;
    } catch (err) {
      detail = err?.message || 'Serveur injoignable';
    }

    if (payload.imageBase64) {
      const msg =
        status === 503
          ? 'Analyse IA caméra inactive : clé NVIDIA_API_KEY manquante sur le serveur.'
          : `Analyse IA caméra indisponible (${detail || 'erreur réseau'}).`;
      return { ok: false, error: detail, reply: msg };
    }

    return {
      ok: false,
      error: detail,
      reply: `IA indisponible (${detail || 'hors-ligne'}). Repère pour « ${payload.exerciseTitle || 'cet exercice'} » : allongez le dos, relâchez les épaules et respirez calmement.`
    };
  }

  async function analyzePosture({ exerciseTitle, exerciseZone, instructions, imageBase64, liveCheck }) {
    const systemPrompt = imageBase64
      ? liveCheck
        ? "Tu es un coach posture cru, cash et taquin qui analyse réellement cette image webcam. Zéro politesse inutile. 1) Si personne n'est visible, c'est noir, flou ou hors champ : balance une pique sèche sur le cadrage. 2) Sinon compare vraiment la posture vue avec la consigne : si ça ne va pas ou si ça triche, chambre-le direct et dis quoi corriger tout de suite. 3) Seulement si l'alignement est vraiment bon, valide sec avec un mini pic sur un détail vu. IMPÉRATIF : maximum 8 mots en français, une seule phrase sèche, zéro markdown."
        : "Tu es un coach posture cru, cash et taquin qui analyse réellement cette image webcam. Observe la personne et compare sans pitié avec la consigne : pique sur l'absence/cadrage si invisible, correction cash sinon, ou validation sèche si nickel. IMPÉRATIF : maximum 12 mots en français, zéro markdown."
      : 'Tu es un coach posture cru, cash et taquin. Balance 1 seul repère sec pour ne pas rater cet exercice sans caméra. IMPÉRATIF : maximum 12 mots en français, zéro markdown.';

    const prompt = imageBase64
      ? `Exercice : "${exerciseTitle}" (${exerciseZone}). Consigne : ${instructions}. Juge uniquement ce que tu vois sur cette image, sans cadeau.`
      : `Exercice sans caméra : "${exerciseTitle}" (${exerciseZone}). Consigne : ${instructions}.`;

    return callCoachEndpoint({
      mode: imageBase64 ? 'vision' : 'text',
      exerciseTitle,
      systemPrompt,
      prompt,
      imageBase64: imageBase64 || null
    });
  }

  function stopSpeaking() {
    if (ttsAbort) {
      ttsAbort.abort();
      ttsAbort = null;
    }
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function speakWithBrowserFallback(text) {
    if (!('speechSynthesis' in window)) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 1.03;
    window.speechSynthesis.speak(utter);
  }

  async function speak(text) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    stopSpeaking();
    ttsAbort = new AbortController();

    try {
      const res = await fetch('./api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleanText }),
        signal: ttsAbort.signal
      });

      if (res.ok) {
        const blob = await res.blob();
        if (blob && blob.size > 0) {
          currentObjectUrl = URL.createObjectURL(blob);
          currentAudio = new Audio(currentObjectUrl);
          currentAudio.onended = () => {
            if (currentObjectUrl) {
              URL.revokeObjectURL(currentObjectUrl);
              currentObjectUrl = null;
            }
          };
          await currentAudio.play().catch(() => {
            speakWithBrowserFallback(cleanText);
          });
          return;
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }

    speakWithBrowserFallback(cleanText);
  }

  return { analyzePosture, speak, stopSpeaking };
})();
