/**
 * Client IA & Voix — Passe par /api/coach (Vision/Texte) et /api/tts (Fish Audio)
 * avec repli local fluide et synthèse vocale navigateur si hors-ligne.
 */
window.CadenceAI = (() => {
  let currentAudio = null;
  let currentObjectUrl = null;
  let ttsAbort = null;
  let fallbackIndex = 0;

  async function callCoachEndpoint(payload) {
    try {
      const res = await fetch('./api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const data = await res.json();
        if (data && data.reply) {
          return { ok: true, reply: data.reply };
        }
      }
    } catch {
      // Hors-ligne ou prototype statique sans relais
    }

    return {
      ok: false,
      reply: buildLocalFallback(payload)
    };
  }

  function buildLocalFallback(payload) {
    if (payload.imageBase64) {
      const liveHints = [
        'C’est nickel, gardez les épaules basses et ce rythme régulier !',
        'Rentrez légèrement le menton et relâchez la nuque.',
        'Très bien, gardez le dos allongé et respirez calmement.'
      ];
      const msg = liveHints[fallbackIndex % liveHints.length];
      fallbackIndex += 1;
      return msg;
    }
    return `Pour « ${payload.exerciseTitle || 'cet exercice'} » : allongez le dos, relâchez les épaules et expirez doucement.`;
  }

  async function analyzePosture({ exerciseTitle, exerciseZone, instructions, imageBase64, liveCheck }) {
    const systemPrompt = liveCheck
      ? 'Tu es un coach posture en direct pendant un exercice. Réponds en français en UNE SEULE phrase très courte (maximum 14 mots, sans markdown) : si la posture convient bien à l’exercice, dis clairement que c’est nickel (ex: "C’est nickel, continuez comme ça !") ; sinon dis précisément ce qui ne va pas et comment le corriger tout de suite.'
      : 'Tu es un coach posture bienveillant. Réponds en français en 2 phrases courtes : dis si la posture est nickel ou ce qu’il faut corriger (épaules, nuque, dos). Aucun markdown.';

    const prompt = imageBase64
      ? `Exercice en cours : "${exerciseTitle}" (${exerciseZone}). Consigne : ${instructions}. Vérifie la posture sur cette image.`
      : `L'utilisateur fait l'exercice "${exerciseTitle}" (${exerciseZone}) sans caméra. Donne-lui 1 repère clair pour savoir s’il le fait bien.`;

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
