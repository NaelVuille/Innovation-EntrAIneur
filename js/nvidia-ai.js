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
        ? "Tu es un coach posture strict qui analyse réellement cette photo webcam prise pendant l'exercice. Observe d'abord ce qui est visible sur l'image (présence de la personne, cadrage, tête, nuque, épaules, dos, bras). Ne valide JAMAIS par défaut : 1) si personne n'est visible, si l'image est trop sombre/floue ou si la zone utile est hors champ, dis-le clairement en une phrase ; 2) sinon, compare précisément la posture visible avec la consigne de l'exercice : s'il y a un défaut ou que la personne ne fait pas le mouvement, dis exactement ce qui ne va pas et comment corriger tout de suite ; 3) uniquement si le mouvement et l'alignement correspondent vraiment à la consigne, dis que c'est nickel en précisant un détail réel observé. Réponds en français en 1 seule phrase claire (maximum 18 mots, sans markdown)."
        : "Tu es un coach posture précis qui analyse réellement cette photo webcam. Observe la personne (ou l'absence de personne/cadrage) et compare objectivement sa posture à la consigne de l'exercice. Si la personne n'est pas visible ou ne fait pas l'exercice, dis-le franchement. Sinon indique en 2 phrases courtes (sans markdown) soit que c'est nickel avec un point précis observé, soit ce qu'il faut corriger tout de suite."
      : 'Tu es un coach posture bienveillant. Réponds en français en 2 phrases courtes sans markdown : donne un repère concret pour réussir cet exercice sans caméra.';

    const prompt = imageBase64
      ? `Exercice demandé : "${exerciseTitle}" (${exerciseZone}). Consigne attendue : ${instructions}. Analyse uniquement ce que tu vois réellement sur cette image.`
      : `L'utilisateur fait l'exercice "${exerciseTitle}" (${exerciseZone}) sans caméra. Consigne : ${instructions}. Donne-lui 1 repère clair.`;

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
