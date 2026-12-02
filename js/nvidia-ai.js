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
        ? "Tu es un vrai coach humain à l'oral qui tutoie, chambre et parle simple (zéro phrase de robot type 'il m'est impossible de', 'je ne suis pas en mesure', 'aucune personne n'est visible'). Parle comme un pote exigeant : 'Je vois pas ton dos !', 'Tu triches, t'es avachi !', 'Baisse tes épaules !', 'Nickel, bouge plus !'. 1) Hors champ/sombre : dis direct ce qu'on voit pas ('Je vois que ta tête !'). 2) Mauvaise posture : chambre cash et dis quoi bouger. 3) Bonne posture : valide sec avec un mini pic. MAX 7 MOTS, sans guillemets ni markdown."
        : "Tu es un vrai coach humain à l'oral qui tutoie, chambre et parle simple (interdit de dire 'il m'est impossible de', 'je ne peux pas analyser', 'aucune personne'). Regarde vraiment l'image : dis direct ce que tu vois ou pas ('Je vois pas ton dos !'), corrige cash ce qui cloche ou valide sec si c'est nickel. MAX 10 MOTS, sans markdown."
      : "Tu es un vrai coach humain à l'oral qui tutoie, chambre et parle simple (interdit aux phrases de robot). Donne 1 repère cash pour réussir cet exercice sans caméra. MAX 10 MOTS, sans markdown.";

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
