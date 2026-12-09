/**
 * Client IA & Voix — Passe par /api/coach (Vision/Texte NVIDIA) et /api/tts (Fish Audio)
 * Aucune fausse analyse caméra en local : si le serveur Vision ne répond pas, l'état est signalé clairement.
 */
window.CadenceAI = (() => {
  let currentAudio = null;
  let currentObjectUrl = null;
  let ttsAbort = null;
  const sampleAudioCache = new Map();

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
        const raw = String(data.reply).trim();
        const struggling = /^\[DIFFICILE\]/i.test(raw);
        const cleanReply = raw.replace(/^\[DIFFICILE\]\s*/i, '').trim() || raw;
        return { ok: true, reply: cleanReply, struggling, model: data.model || null };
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

  function getZoneCameraGuidance(zoneId, instructions) {
    const lower = String(instructions || '').toLowerCase();
    const isAlternating = /alternez|cycles|répétitions|puis|chaque côté|droite|gauche|pouce|lointain|clignements/.test(lower);
    const alternatingNote = isAlternating
      ? " IMPORTANT : cet exercice alterne plusieurs phases/répétitions. Une photo ne montre qu'un instant T : si la personne est clairement dans l'une des phases (ex. regarde son pouce OU regarde au loin, tête à gauche OU à droite), c'est NORMAL, ne lui demande pas de faire l'autre phase et valide !"
      : '';

    if (zoneId === 'yeux') {
      return (
        "Contexte webcam : c'est un exercice des YEUX. Voir uniquement le visage, les yeux et les épaules face caméra est le cadrage normal et suffisant ! Ne demande jamais de voir le reste du corps. Valide franchement si la personne est bien là, détendue, et suit la consigne (regard au loin/pouce/yeux fermés sans plisser le front)." +
        alternatingNote
      );
    }
    if (zoneId === 'dos') {
      if (lower.includes('debout') || lower.includes('mur') || lower.includes('derrière')) {
        return (
          "Contexte webcam : l'exercice demande un mouvement debout ou du dos/bras ; valide si les épaules/bras visibles respectent l'alignement, sinon corrige ou demande juste de reculer d'un pas si hors champ." +
          alternatingNote
        );
      }
      return (
        "Contexte webcam : exercice nuque/épaules réalisable assis. Voir la tête, le cou et les épaules suffit amplement pour juger et valider." +
        alternatingNote
      );
    }
    return (
      "Contexte webcam : si la consigne exige de voir les jambes ou les pieds et que seul le buste est visible, signale gentiment de reculer ; sinon juge honnêtement ce qui est visible sans inventer de faute." +
      alternatingNote
    );
  }

  function buildPersonaInstruction(coachStyle, customCoachContext) {
    if (coachStyle === 'teasing') {
      return "Tu es un coach humain à l'oral : tu tutoies, tu es cash, un peu taquin mais juste et naturel (zéro phrase de robot).";
    }
    if (coachStyle === 'custom' && String(customCoachContext || '').trim()) {
      const cleanCustom = String(customCoachContext).trim().slice(0, 220);
      return `Tu es un coach posture qui adopte ce style/contexte demandé par l'utilisateur : « ${cleanCustom} ». Tu restes concentré sur la vérification de l'exercice et de la posture, sans phrase de robot.`;
    }
    return "Tu es un coach posture humain, bienveillant, chaleureux et direct à l'oral (zéro moquerie, zéro ton hautain, zéro phrase de robot).";
  }

  async function analyzePosture({
    exerciseTitle,
    exerciseZone,
    zoneId,
    instructions,
    imageBase64,
    liveCheck,
    coachStyle,
    customCoachContext,
    teasing
  }) {
    const zoneGuide = getZoneCameraGuidance(zoneId, instructions);
    const resolvedStyle = coachStyle || (teasing ? 'teasing' : 'default');
    const persona = buildPersonaInstruction(resolvedStyle, customCoachContext);

    const difficultyTagRule =
      "Si la personne semble clairement avoir de la peine, force beaucoup ou n'arrive pas à tenir cet exercice, commence ta réponse exactement par [DIFFICILE] suivi d'un espace puis ton conseil court (sinon ne mets jamais [DIFFICILE]).";

    const systemPrompt = imageBase64
      ? liveCheck
        ? `${persona} ${zoneGuide} Règles strictes : 1) Uniquement si l'image est noire/vide/sans personne, signale qu'on ne te voit pas. 2) Si la personne respecte la consigne sur ce qu'on voit, valide clairement (n'invente jamais de faux défaut et ne critique jamais le cadrage si le visage/haut du corps suffit). 3) Seulement si un vrai défaut visible contredit la consigne, dis quoi corriger. ${difficultyTagRule} MAX 9 MOTS en français après l'éventuel tag, sans guillemets ni markdown.`
        : `${persona} ${zoneGuide} Regarde honnêtement l'image : valide si c'est bien exécuté sur la zone attendue, ou corrige un vrai défaut visible. ${difficultyTagRule} MAX 12 MOTS en français, sans markdown.`
      : `${persona} Donne 1 repère clair pour réussir cet exercice sans caméra. MAX 12 MOTS en français, sans markdown.`;

    const prompt = imageBase64
      ? [
          `EXERCICE ACTUEL : "${exerciseTitle}" (catégorie : ${exerciseZone}).`,
          `CE QUI EST DEMANDÉ : ${instructions}`,
          `CONSIGNE D'ANALYSE : Vérifie uniquement par rapport à CET exercice précis. Regarde la posture réelle sur l'image (tête, nuque, épaules, dos, regard/yeux selon l'exercice) et juge justement : si c'est bien réalisé sur ce qui est visible, valide-le ; sinon corrige précisément le point qui ne correspond pas à la consigne.`
        ].join('\n')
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

  async function playBlob(blob, fallbackText) {
    currentObjectUrl = URL.createObjectURL(blob);
    currentAudio = new Audio(currentObjectUrl);
    currentAudio.onended = () => {
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl = null;
      }
    };
    await currentAudio.play().catch(() => {
      speakWithBrowserFallback(fallbackText);
    });
  }

  async function speakSample(voiceId = '') {
    const cleanVoiceId = String(voiceId || '').trim();
    const sampleText = 'Ceci est la voix du coach';
    stopSpeaking();

    if (sampleAudioCache.has(cleanVoiceId)) {
      await playBlob(sampleAudioCache.get(cleanVoiceId), sampleText);
      return;
    }

    ttsAbort = new AbortController();
    const urls = cleanVoiceId
      ? [
          `./audio/voices/${encodeURIComponent(cleanVoiceId)}.mp3`,
          `./api/tts?sample=1&voiceId=${encodeURIComponent(cleanVoiceId)}`
        ]
      : [`./api/tts?sample=1`];

    for (const url of urls) {
      try {
        const res = await fetch(url, { signal: ttsAbort.signal });
        if (res.ok) {
          const blob = await res.blob();
          if (blob && blob.size > 0) {
            sampleAudioCache.set(cleanVoiceId, blob);
            await playBlob(blob, sampleText);
            return;
          }
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    speakWithBrowserFallback(sampleText);
  }

  async function speak(text, voiceId = '') {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;

    stopSpeaking();
    ttsAbort = new AbortController();

    try {
      const res = await fetch('./api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleanText, voiceId: String(voiceId || '').trim() }),
        signal: ttsAbort.signal
      });

      if (res.ok) {
        const blob = await res.blob();
        if (blob && blob.size > 0) {
          await playBlob(blob, cleanText);
          return;
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }

    speakWithBrowserFallback(cleanText);
  }

  return { analyzePosture, speak, speakSample, stopSpeaking };
})();
