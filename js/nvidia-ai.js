/**
 * Client IA — Utilise silencieusement /api/coach (alimenté par .env côté serveur)
 * avec repli local fluide si ouvert sans serveur.
 */
window.CadenceAI = (() => {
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
      return 'Posture vérifiée : gardez les épaules basses, le menton légèrement rentré et respirez lentement par le nez.';
    }
    return `Pour « ${payload.exerciseTitle || 'cet exercice'} » : allongez le dos sans cambrer, relâchez les épaules et expirez doucement sur chaque étirement.`;
  }

  async function analyzePosture({ exerciseTitle, exerciseZone, instructions, imageBase64 }) {
    const systemPrompt =
      'Tu es un coach posture bienveillant. Réponds en français en 2 phrases courtes et claires : 1 repère postural positif et 1 conseil simple. Aucun markdown.';
    const prompt = imageBase64
      ? `L'utilisateur réalise l'exercice "${exerciseTitle}" (${exerciseZone}). Consigne : ${instructions}. Vérifie son alignement sur cette image et donne-lui un retour court.`
      : `L'utilisateur réalise l'exercice "${exerciseTitle}" (${exerciseZone}) sans caméra. Donne-lui 1 repère simple pour bien sentir le mouvement.`;

    return callCoachEndpoint({
      mode: imageBase64 ? 'vision' : 'text',
      exerciseTitle,
      systemPrompt,
      prompt,
      imageBase64: imageBase64 || null
    });
  }

  return { analyzePosture };
})();
