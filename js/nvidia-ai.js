/**
 * Client IA & Voix — Passe par /api/coach (Vision/Texte NVIDIA) et /api/tts (Fish Audio)
 * Aucune fausse analyse caméra en local : si le serveur Vision ne répond pas, l'état est signalé clairement.
 */
window.CadenceAI = (() => {
  let currentAudio = null;
  let currentObjectUrl = null;
  let ttsAbort = null;
  const sampleAudioCache = new Map();

  function extractErrorDetail(rawError, status) {
    const text = String(rawError || '').trim();
    if (!text) return status ? `HTTP ${status}` : 'erreur réseau';
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error?.message) return String(parsed.error.message);
      if (typeof parsed?.error === 'string') return extractErrorDetail(parsed.error, status);
      if (parsed?.message) return String(parsed.message);
    } catch {}
    return text.length > 160 ? `${text.slice(0, 157)}...` : text;
  }

  async function callCoachEndpoint(payload) {
    let status = 0;
    let detail = '';
    let errorCode = '';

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
      errorCode = data?.code ? String(data.code) : '';
      detail = extractErrorDetail(data?.error, status);
    } catch (err) {
      detail = err?.message || 'Serveur injoignable';
    }

    const isMissingKey =
      errorCode === 'MISSING_API_KEY' ||
      (status === 503 && /non configur|absente|manquante/i.test(detail));

    if (payload.imageBase64) {
      const msg = isMissingKey
        ? 'Analyse IA caméra inactive : clé API manquante sur le serveur.'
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

  const LANGUAGE_MAP = {
    fr: {
      code: 'fr',
      name: 'French',
      bcp47: 'fr-FR',
      cjk: false,
      sample: 'Ceci est la voix du coach',
      done: (n) => `Bravo ${n}, séance validée !`,
      redone: 'Exercice refait, bien joué !'
    },
    en: {
      code: 'en',
      name: 'English',
      bcp47: 'en-US',
      cjk: false,
      sample: "This is the coach's voice",
      done: (n) => `Great job ${n}, session complete!`,
      redone: 'Nice work repeating this exercise!'
    },
    jp: {
      code: 'ja',
      name: 'Japanese',
      bcp47: 'ja-JP',
      cjk: true,
      sample: 'こちらがコーチの声です',
      done: (n) => `${n}さん、お疲れさま！セッション完了です。`,
      redone: 'もう一度やり切りましたね、素晴らしい！'
    },
    ja: {
      code: 'ja',
      name: 'Japanese',
      bcp47: 'ja-JP',
      cjk: true,
      sample: 'こちらがコーチの声です',
      done: (n) => `${n}さん、お疲れさま！セッション完了です。`,
      redone: 'もう一度やり切りましたね、素晴らしい！'
    },
    de: {
      code: 'de',
      name: 'German',
      bcp47: 'de-DE',
      cjk: false,
      sample: 'Das ist die Stimme des Coaches',
      done: (n) => `Stark ${n}, Pause geschafft!`,
      redone: 'Super, Übung wiederholt!'
    },
    es: {
      code: 'es',
      name: 'Spanish',
      bcp47: 'es-ES',
      cjk: false,
      sample: 'Esta es la voz del entrenador',
      done: (n) => `¡Bien hecho ${n}, pausa completada!`,
      redone: '¡Genial, ejercicio repetido!'
    },
    it: {
      code: 'it',
      name: 'Italian',
      bcp47: 'it-IT',
      cjk: false,
      sample: 'Questa è la voce del coach',
      done: (n) => `Ottimo ${n}, pausa completata!`,
      redone: 'Bravissimo, esercizio ripetuto!'
    },
    pt: {
      code: 'pt',
      name: 'Portuguese',
      bcp47: 'pt-BR',
      cjk: false,
      sample: 'Esta é a voz do treinador',
      done: (n) => `Muito bem ${n}, pausa concluída!`,
      redone: 'Mandou bem repetindo o exercício!'
    },
    kr: {
      code: 'ko',
      name: 'Korean',
      bcp47: 'ko-KR',
      cjk: true,
      sample: '코치의 목소리입니다',
      done: (n) => `${n}님 잘했어요, 운동 완료!`,
      redone: '다시 해냈어요, 훌륭해요!'
    },
    ko: {
      code: 'ko',
      name: 'Korean',
      bcp47: 'ko-KR',
      cjk: true,
      sample: '코치의 목소리입니다',
      done: (n) => `${n}님 잘했어요, 운동 완료!`,
      redone: '다시 해냈어요, 훌륭해요!'
    },
    zh: {
      code: 'zh',
      name: 'Chinese',
      bcp47: 'zh-CN',
      cjk: true,
      sample: '这是教练的声音',
      done: (n) => `做得好 ${n}，练习完成！`,
      redone: '太棒了，又完成了一次！'
    },
    cn: {
      code: 'zh',
      name: 'Chinese',
      bcp47: 'zh-CN',
      cjk: true,
      sample: '这是教练的声音',
      done: (n) => `做得好 ${n}，练习完成！`,
      redone: '太棒了，又完成了一次！'
    },
    ar: {
      code: 'ar',
      name: 'Arabic',
      bcp47: 'ar-SA',
      cjk: false,
      sample: 'هذا هو صوت المدرب',
      done: (n) => `أحسنت يا ${n}، تم إكمال التمرين!`,
      redone: 'رائع، أحسنت في إعادة التمرين!'
    },
    nl: {
      code: 'nl',
      name: 'Dutch',
      bcp47: 'nl-NL',
      cjk: false,
      sample: 'Dit is de stem van de coach',
      done: (n) => `Goed bezig ${n}, pauze voltooid!`,
      redone: 'Knap, oefening herhaald!'
    },
    ru: {
      code: 'ru',
      name: 'Russian',
      bcp47: 'ru-RU',
      cjk: false,
      sample: 'Это голос тренера',
      done: (n) => `Отлично, ${n}, разминка завершена!`,
      redone: 'Супер, упражнение повторено!'
    },
    pl: {
      code: 'pl',
      name: 'Polish',
      bcp47: 'pl-PL',
      cjk: false,
      sample: 'To jest głos trenera',
      done: (n) => `Świetnie ${n}, przerwa zaliczona!`,
      redone: 'Brawo za powtórzenie ćwiczenia!'
    }
  };

  function parseVoiceLanguage(voiceName = '') {
    const match = String(voiceName || '').trim().match(/\(\s*([a-z]{2})\s*\)\s*$/i);
    if (!match) return LANGUAGE_MAP.fr;
    const rawCode = match[1].toLowerCase();
    if (LANGUAGE_MAP[rawCode]) return LANGUAGE_MAP[rawCode];
    return {
      code: rawCode,
      name: `the language with ISO code ${rawCode.toUpperCase()}`,
      bcp47: rawCode,
      cjk: false,
      sample: 'Ceci est la voix du coach',
      done: null,
      redone: null
    };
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

  function getZoneCameraGuidanceEn(zoneId, instructions) {
    const lower = String(instructions || '').toLowerCase();
    const isAlternating = /alternez|cycles|répétitions|puis|chaque côté|droite|gauche|pouce|lointain|clignements/.test(lower);
    const alternatingNote = isAlternating
      ? ' IMPORTANT: this exercise alternates phases/reps. A single photo shows one instant: if the user is clearly doing either phase, that is NORMAL—approve it!'
      : '';

    if (zoneId === 'yeux') {
      return (
        'Webcam context: EYE exercise. Seeing only face, eyes, and shoulders is normal and sufficient. Never ask to see the rest of the body. Validate if relaxed and following instructions.' +
        alternatingNote
      );
    }
    if (zoneId === 'dos') {
      if (lower.includes('debout') || lower.includes('mur') || lower.includes('derrière')) {
        return (
          'Webcam context: standing back/arms exercise. Validate if visible shoulders/arms align well, otherwise correct or ask to step back slightly if out of frame.' +
          alternatingNote
        );
      }
      return (
        'Webcam context: neck/shoulders exercise doable while seated. Seeing head, neck, and shoulders is completely enough to validate.' +
        alternatingNote
      );
    }
    return (
      'Webcam context: only ask to step back if legs/feet are strictly needed and hidden; otherwise evaluate honestly what is visible without inventing flaws.' +
      alternatingNote
    );
  }

  function buildPersonaInstructionEn(coachStyle, customCoachContext) {
    if (coachStyle === 'teasing') {
      return 'You are a human posture coach: candid, playful, slightly teasing, concise, and natural (no robotic phrasing).';
    }
    if (coachStyle === 'custom' && String(customCoachContext || '').trim()) {
      const cleanCustom = String(customCoachContext).trim().slice(0, 220);
      return `You are a posture coach adopting this user-requested style/context: "${cleanCustom}". Stay focused on posture checking with natural phrasing.`;
    }
    return 'You are a warm, supportive, clear human posture coach (no mockery, no robotic phrasing).';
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
    teasing,
    voiceName = ''
  }) {
    const resolvedStyle = coachStyle || (teasing ? 'teasing' : 'default');
    const lang = parseVoiceLanguage(voiceName);
    const isForeign = lang.code !== 'fr';

    const liveLenRule = lang.cjk
      ? `1 very short natural spoken sentence in ${lang.name}`
      : `MAX 9 WORDS in ${lang.name}`;
    const stdLenRule = lang.cjk
      ? `1 short natural spoken sentence in ${lang.name}`
      : `MAX 12 WORDS in ${lang.name}`;

    let systemPrompt;
    let prompt;

    if (isForeign) {
      const personaEn = buildPersonaInstructionEn(resolvedStyle, customCoachContext);
      const zoneGuideEn = getZoneCameraGuidanceEn(zoneId, instructions);
      const difficultyEn =
        'If the user clearly struggles or cannot hold the position, start your reply with [DIFFICILE] followed by a space then your short tip (otherwise never output [DIFFICILE]).';

      systemPrompt = imageBase64
        ? liveCheck
          ? `STRICT LANGUAGE REQUIREMENT: Respond EXCLUSIVELY in ${lang.name} (${lang.code.toUpperCase()}). NEVER use a single French word (except optional [DIFFICILE] tag). ${personaEn} ${zoneGuideEn} Rules: 1) Only if the frame is dark/empty/no person, say you cannot see them. 2) If posture matches what is visible, clearly approve it (never invent fake flaws). 3) Only if a real visible flaw contradicts the exercise, say what to fix. ${difficultyEn} Output ${liveLenRule} ONLY in ${lang.name}, no quotes or markdown.`
          : `STRICT LANGUAGE REQUIREMENT: Respond EXCLUSIVELY in ${lang.name} (${lang.code.toUpperCase()}). NEVER use a single French word (except optional [DIFFICILE] tag). ${personaEn} ${zoneGuideEn} Evaluate the photo honestly: approve if well executed on the target area, or correct one real visible flaw. ${difficultyEn} Output ${stdLenRule} ONLY in ${lang.name}, no markdown.`
        : `STRICT LANGUAGE REQUIREMENT: Respond EXCLUSIVELY in ${lang.name} (${lang.code.toUpperCase()}). NEVER use a single French word. ${personaEn} Give 1 clear tip for doing this exercise without a camera. Output ${stdLenRule} ONLY in ${lang.name}, no markdown.`;

      prompt = imageBase64
        ? [
            `CURRENT EXERCISE: "${exerciseTitle}" (${exerciseZone}).`,
            `EXERCISE DESCRIPTION (translate internally to ${lang.name}): ${instructions}`,
            `TASK: Judge the user's real posture in the image against this exercise and answer 100% in ${lang.name} ONLY.`
          ].join('\n')
        : `Exercise without camera: "${exerciseTitle}" (${exerciseZone}). Instructions: ${instructions}. Answer 100% in ${lang.name} ONLY.`;
    } else {
      const zoneGuide = getZoneCameraGuidance(zoneId, instructions);
      const persona = buildPersonaInstruction(resolvedStyle, customCoachContext);
      const difficultyTagRule =
        "Si la personne semble clairement avoir de la peine, force beaucoup ou n'arrive pas à tenir cet exercice, commence ta réponse exactement par [DIFFICILE] suivi d'un espace puis ton conseil court (sinon ne mets jamais [DIFFICILE]).";

      systemPrompt = imageBase64
        ? liveCheck
          ? `${persona} ${zoneGuide} Règles strictes : 1) Uniquement si l'image est noire/vide/sans personne, signale qu'on ne te voit pas. 2) Si la personne respecte la consigne sur ce qu'on voit, valide clairement (n'invente jamais de faux défaut et ne critique jamais le cadrage si le visage/haut du corps suffit). 3) Seulement si un vrai défaut visible contredit la consigne, dis quoi corriger. ${difficultyTagRule} MAX 9 MOTS en français après l'éventuel tag, sans guillemets ni markdown.`
          : `${persona} ${zoneGuide} Regarde honnêtement l'image : valide si c'est bien exécuté sur la zone attendue, ou corrige un vrai défaut visible. ${difficultyTagRule} MAX 12 MOTS en français, sans markdown.`
        : `${persona} Donne 1 repère clair pour réussir cet exercice sans caméra. MAX 12 MOTS en français, sans markdown.`;

      prompt = imageBase64
        ? [
            `EXERCICE ACTUEL : "${exerciseTitle}" (catégorie : ${exerciseZone}).`,
            `CE QUI EST DEMANDÉ : ${instructions}`,
            `CONSIGNE D'ANALYSE : Vérifie uniquement par rapport à CET exercice précis. Regarde la posture réelle sur l'image (tête, nuque, épaules, dos, regard/yeux selon l'exercice) et juge justement : si c'est bien réalisé sur ce qui est visible, valide-le ; sinon corrige précisément le point qui ne correspond pas à la consigne.`
          ].join('\n')
        : `Exercice sans caméra : "${exerciseTitle}" (${exerciseZone}). Consigne : ${instructions}.`;
    }

    return callCoachEndpoint({
      mode: imageBase64 ? 'vision' : 'text',
      exerciseTitle,
      systemPrompt,
      prompt,
      imageBase64: imageBase64 || null
    });
  }

  async function generateSpokenIntro({
    exerciseTitle,
    instructions,
    voiceName = '',
    coachStyle = 'default',
    customCoachContext = ''
  }) {
    const lang = parseVoiceLanguage(voiceName);
    const frenchText = `${exerciseTitle}. ${instructions}`;
    if (lang.code === 'fr') return frenchText;

    const personaEn = buildPersonaInstructionEn(coachStyle, customCoachContext);
    const res = await callCoachEndpoint({
      mode: 'text',
      exerciseTitle,
      systemPrompt: `STRICT LANGUAGE REQUIREMENT: Respond EXCLUSIVELY in ${lang.name} (${lang.code.toUpperCase()}). NEVER use a single French word. ${personaEn} Announce the exercise title and short spoken instructions clearly in 1 to 2 natural sentences, with no quotes or markdown.`,
      prompt: `Translate and announce this exercise for the user to start right now:\nTitle: ${exerciseTitle}\nInstructions: ${instructions}`,
      imageBase64: null
    });
    return res.ok && res.reply ? res.reply : frenchText;
  }

  async function generateCompletionSpeech({
    userName = '',
    alreadyCompleted = false,
    voiceName = ''
  }) {
    const lang = parseVoiceLanguage(voiceName);
    const safeName = String(userName || '').trim();
    if (!alreadyCompleted && typeof lang.done === 'function') {
      return lang.done(safeName);
    }
    if (alreadyCompleted && lang.redone) {
      return lang.redone;
    }

    const frenchText = alreadyCompleted
      ? 'Exercice refait, bien joué !'
      : `Bravo ${safeName}, séance validée !`;
    const res = await callCoachEndpoint({
      mode: 'text',
      exerciseTitle: 'Completion',
      systemPrompt: `STRICT LANGUAGE REQUIREMENT: Respond EXCLUSIVELY in ${lang.name} (${lang.code.toUpperCase()}). NEVER use French words. Output 1 short encouraging spoken sentence, no quotes or markdown.`,
      prompt: alreadyCompleted
        ? 'Say a very short praise that the user repeated the exercise well.'
        : `Say a very short congratulations to ${safeName || 'the user'} for completing the posture break.`,
      imageBase64: null
    });
    return res.ok && res.reply ? res.reply : frenchText;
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

  function speakWithBrowserFallback(text, bcp47 = 'fr-FR') {
    if (!('speechSynthesis' in window)) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = bcp47 || 'fr-FR';
    utter.rate = 1.03;
    window.speechSynthesis.speak(utter);
  }

  async function playBlob(blob, fallbackText, bcp47 = 'fr-FR') {
    currentObjectUrl = URL.createObjectURL(blob);
    currentAudio = new Audio(currentObjectUrl);
    currentAudio.onended = () => {
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl = null;
      }
    };
    await currentAudio.play().catch(() => {
      speakWithBrowserFallback(fallbackText, bcp47);
    });
  }

  async function speakSample(voiceId = '', voiceName = '') {
    const cleanVoiceId = String(voiceId || '').trim();
    const lang = parseVoiceLanguage(voiceName);
    const sampleText = lang.sample || 'Ceci est la voix du coach';
    const cacheKey = `${cleanVoiceId}:${lang.code}`;
    stopSpeaking();

    if (sampleAudioCache.has(cacheKey)) {
      await playBlob(sampleAudioCache.get(cacheKey), sampleText, lang.bcp47);
      return;
    }

    ttsAbort = new AbortController();
    const urls = [];
    if (cleanVoiceId) {
      if (lang.code === 'fr') {
        urls.push(`./audio/voices/${encodeURIComponent(cleanVoiceId)}.mp3`);
      }
      urls.push(
        `./api/tts?sample=1&voiceId=${encodeURIComponent(cleanVoiceId)}&text=${encodeURIComponent(sampleText)}`
      );
    } else {
      urls.push(`./api/tts?sample=1&text=${encodeURIComponent(sampleText)}`);
    }

    for (const url of urls) {
      try {
        const res = await fetch(url, { signal: ttsAbort.signal });
        if (res.ok) {
          const blob = await res.blob();
          if (blob && blob.size > 0) {
            sampleAudioCache.set(cacheKey, blob);
            await playBlob(blob, sampleText, lang.bcp47);
            return;
          }
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    speakWithBrowserFallback(sampleText, lang.bcp47);
  }

  async function speak(text, voiceId = '', voiceName = '') {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    const lang = parseVoiceLanguage(voiceName);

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
          await playBlob(blob, cleanText, lang.bcp47);
          return;
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }

    speakWithBrowserFallback(cleanText, lang.bcp47);
  }

  return {
    analyzePosture,
    generateSpokenIntro,
    generateCompletionSpeech,
    parseVoiceLanguage,
    speak,
    speakSample,
    stopSpeaking
  };
})();
