/**
 * Noyau partagé entre index.html et estimation.html :
 * stockage centralisé des utilisateurs dans data/users.json via /api/users,
 * questionnaire d'estimation à 7 questions × 6 options et progression par catégorie.
 */
window.CadenceCore = (() => {
  'use strict';

  const FALLBACK_ACCOUNTS_KEY = 'cadence_accounts_v1';
  const SESSION_KEY = 'cadence_session_email_v1';
  const THEME_STORAGE_KEY = 'cadence_theme_v1';

  function getStoredTheme() {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }

  function applyTheme(isDark) {
    const dark = Boolean(isDark);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', dark ? '#141813' : '#F7F7F2');
      }
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, dark ? 'dark' : 'light');
    } catch {}
  }

  const SUPPORTED_LANGUAGES = [
    { code: 'fr', label: 'Français (Fr)' },
    { code: 'en', label: 'English (En)' },
    { code: 'ja', label: '日本語 (Jp)' },
    { code: 'de', label: 'Deutsch (De)' },
    { code: 'es', label: 'Español (Es)' },
    { code: 'it', label: 'Italiano (It)' },
    { code: 'pt', label: 'Português (Pt)' },
    { code: 'ko', label: '한국어 (Kr)' },
    { code: 'zh', label: '中文 (Zh)' },
    { code: 'ar', label: 'العربية (Ar)' }
  ];

  function normalizeLanguageCode(code) {
    const clean = String(code || '').trim().toLowerCase();
    if (!clean) return 'fr';
    if (clean === 'jp' || clean === 'ja') return 'ja';
    if (clean === 'kr' || clean === 'ko') return 'ko';
    if (clean === 'cn' || clean === 'zh') return 'zh';
    return /^[a-z]{2}$/.test(clean) ? clean : 'fr';
  }

  function formatVoiceDisplayName(name) {
    const clean = String(name || 'Voix').trim() || 'Voix';
    if (/\(\s*[a-z]{2}\s*\)\s*$/i.test(clean)) return clean;
    return `${clean} (Fr)`;
  }

  function getVoiceLangCode(name) {
    const match = String(name || '').trim().match(/\(\s*([a-z]{2})\s*\)\s*$/i);
    if (!match) return 'fr';
    return normalizeLanguageCode(match[1]);
  }

  const ASSESSMENT_QUESTIONS = [
    {
      id: 'activity',
      label: '1. Votre rythme de mouvement dans la semaine',
      options: [
        { value: 'act_5', score: 5, title: 'Très actif(ve) (5+ séances)', sub: 'Rythme sportif soutenu' },
        { value: 'act_4', score: 4, title: '3 à 4 séances', sub: 'Pratique régulière' },
        { value: 'act_3', score: 3, title: '2 séances modérées', sub: 'Vélo, natation ou fitness' },
        { value: 'act_2', score: 2, title: '1 séance douce', sub: 'Étirements ou marche active' },
        { value: 'act_1', score: 1, title: 'Petits trajets à pied', sub: 'Déplacements du quotidien' },
        { value: 'act_0', score: 0, title: 'Plutôt calme en ce moment', sub: 'Peu de temps ou d’occasion pour bouger — on commence en douceur' }
      ]
    },
    {
      id: 'mobility',
      label: '2. Comment se sent votre corps dans les étirements ?',
      options: [
        { value: 'mob_5', score: 5, title: 'Très à l’aise', sub: 'Grande liberté de mouvement' },
        { value: 'mob_4', score: 4, title: 'Mouvements fluides', sub: 'Amplitude confortable' },
        { value: 'mob_3', score: 3, title: 'Aisance correcte', sub: 'Mouvements simples agréables' },
        { value: 'mob_2', score: 2, title: 'On y va progressivement', sub: 'Certains étirements tirent un peu au début' },
        { value: 'mob_1', score: 1, title: 'Besoin de délier en douceur', sub: 'Tensions passagères au réveil ou le soir' },
        { value: 'mob_0', score: 0, title: 'En reprise toute douce', sub: 'On privilégie des amplitudes courtes et confortables' }
      ]
    },
    {
      id: 'sitting',
      label: '3. Votre temps habituel devant un écran',
      options: [
        { value: 'sit_5', score: 5, title: 'Moins de 2 heures / jour', sub: 'Poste très mobile' },
        { value: 'sit_4', score: 4, title: '2 à 4 heures / jour', sub: 'Exposition modérée' },
        { value: 'sit_3', score: 3, title: '4 à 6 heures / jour', sub: 'Alternance régulière' },
        { value: 'sit_2', score: 2, title: '6 à 8 heures / jour', sub: 'Journées de travail ou d’études' },
        { value: 'sit_1', score: 1, title: '8 à 10 heures / jour', sub: 'Journée complète au bureau' },
        { value: 'sit_0', score: 0, title: 'Plus de 10 heures / jour', sub: 'Travail ou études quasi continus sur écran' }
      ]
    },
    {
      id: 'backPain',
      label: '4. Comment se sent votre dos, nuque et épaules ?',
      options: [
        { value: 'back_5', score: 5, title: 'Très détendu', sub: 'Aucune gêne particulière' },
        { value: 'back_4', score: 4, title: 'Plutôt libre', sub: 'Rarement tendu' },
        { value: 'back_3', score: 3, title: 'Petites tensions parfois', sub: 'Passagères selon les journées' },
        { value: 'back_2', score: 2, title: 'Fatigue en fin de journée', sub: 'Besoin de relâcher après les heures assis' },
        { value: 'back_1', score: 1, title: 'Tensions régulières', sub: 'Nuque ou bas du dos souvent sollicités' },
        { value: 'back_0', score: 0, title: 'Très sensible actuellement', sub: 'Priorité aux mouvements très calmes et soulageants' }
      ]
    },
    {
      id: 'eyeStrain',
      label: '5. Votre confort visuel face aux écrans',
      options: [
        { value: 'eye_5', score: 5, title: 'Très confortable', sub: 'Aucune fatigue ressentie' },
        { value: 'eye_4', score: 4, title: 'Plutôt confortable', sub: 'Rarement fatigué visuellement' },
        { value: 'eye_3', score: 3, title: 'Légère fatigue parfois', sub: 'Surtout en fin de journée' },
        { value: 'eye_2', score: 2, title: 'Yeux fatigués après 3–4h', sub: 'Besoin de pauses visuelles régulières' },
        { value: 'eye_1', score: 1, title: 'Yeux sensibles le soir', sub: 'Picotements ou besoin de reposer le regard' },
        { value: 'eye_0', score: 0, title: 'Très sollicités', sub: 'Maux de tête ou forte fatigue devant les écrans' }
      ]
    },
    {
      id: 'circulation',
      label: '6. Comment se sentent vos jambes au bureau ?',
      options: [
        { value: 'cir_5', score: 5, title: 'Toujours légères', sub: 'Aucun inconfort en fin de journée' },
        { value: 'cir_4', score: 4, title: 'Confortables', sub: 'Rarement lourdes' },
        { value: 'cir_3', score: 3, title: 'Besoin de bouger un peu', sub: 'Légère gêne si je reste immobile longtemps' },
        { value: 'cir_2', score: 2, title: 'Fatiguées le soir', sub: 'Envie d’activer doucement les jambes' },
        { value: 'cir_1', score: 1, title: 'Souvent tendues', sub: 'Chevilles ou mollets qui tirent en fin de journée' },
        { value: 'cir_0', score: 0, title: 'Sensibles dès la mi-journée', sub: 'Priorité aux mouvements doux pour relancer la circulation' }
      ]
    },
    {
      id: 'cardio',
      label: '7. Quel rythme d’effort vous est agréable ?',
      options: [
        { value: 'car_5', score: 5, title: 'Rythme tonique', sub: 'J’aime les pauses dynamiques qui réveillent' },
        { value: 'car_4', score: 4, title: 'Rythme actif', sub: 'À l’aise avec des mouvements soutenus' },
        { value: 'car_3', score: 3, title: 'Rythme équilibré', sub: 'Enchaîner 1 à 2 minutes confortablement' },
        { value: 'car_2', score: 2, title: 'Rythme posé', sub: 'Préférence pour des mouvements calmes et fluides' },
        { value: 'car_1', score: 1, title: 'Rythme doux', sub: 'Petits exercices courts sans essoufflement' },
        { value: 'car_0', score: 0, title: 'Tout en douceur', sub: 'Pauses très calmes, axées respiration et détente' }
      ]
    }
  ];

  const CATEGORY_META = {
    dos: { questionId: 'backPain', label: 'Dos et nuque' },
    yeux: { questionId: 'eyeStrain', label: 'Yeux fatigués' },
    jambes: { questionId: 'circulation', label: 'Jambes lourdes' },
    global: { questionId: 'mobility', label: 'Mobilité globale' }
  };

  const LEVEL_PROFILES = {
    tres_doux: {
      badge: 'Nv.1 · Très doux',
      title: 'Rythme très doux',
      difficultyTag: 'Très doux',
      summary: 'Mouvements très courts et sans effort, réalisés assis pour relâcher en douceur.'
    },
    doux: {
      badge: 'Nv.2 · Doux',
      title: 'Rythme doux',
      difficultyTag: 'Doux',
      summary: 'Mouvements accessibles et progressifs, assis ou debout avec appui.'
    },
    modere_leger: {
      badge: 'Nv.3 · Modéré léger',
      title: 'Rythme progressif',
      difficultyTag: 'Progressif',
      summary: 'Étirements simples debout à côté du bureau avec rythme calme.'
    },
    modere: {
      badge: 'Nv.4 · Modéré',
      title: 'Rythme équilibré',
      difficultyTag: 'Équilibré',
      summary: 'Exercices debout complets pour délier le dos et relancer la circulation.'
    },
    soutenu: {
      badge: 'Nv.5 · Soutenu',
      title: 'Rythme actif',
      difficultyTag: 'Actif',
      summary: 'Mobilisation active et renforcement postural sur 2 minutes.'
    },
    tonique: {
      badge: 'Nv.6 · Tonique',
      title: 'Rythme dynamique',
      difficultyTag: 'Dynamique',
      summary: 'Variantes rythmées et gainage postural soutenu.'
    }
  };

  async function hashTextSHA256(text) {
    if (window.crypto && window.crypto.subtle) {
      const data = new TextEncoder().encode(text);
      const digest = await window.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return text;
  }

  function loadFallbackAccounts() {
    try {
      return JSON.parse(localStorage.getItem(FALLBACK_ACCOUNTS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveFallbackAccounts(accounts) {
    localStorage.setItem(FALLBACK_ACCOUNTS_KEY, JSON.stringify(accounts));
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function validatePassword(password, email = '') {
    const pwd = String(password || '');
    const rules = {
      length: pwd.length >= 8,
      upper: /[A-Z]/.test(pwd),
      lower: /[a-z]/.test(pwd),
      digit: /[0-9]/.test(pwd),
      special: /[^A-Za-z0-9]/.test(pwd)
    };
    const noEdgeSpaces = pwd === pwd.trim();
    const localPart = String(email || '').split('@')[0].trim().toLowerCase();
    const containsEmail = localPart.length >= 3 && pwd.toLowerCase().includes(localPart);

    let error = '';
    if (!noEdgeSpaces) {
      error = 'Le mot de passe ne doit pas commencer ou finir par un espace.';
    } else if (!rules.length || !rules.upper || !rules.lower || !rules.digit || !rules.special) {
      error = 'Le mot de passe doit contenir au moins 8 caractères, 1 majuscule, 1 minuscule, 1 chiffre et 1 caractère spécial.';
    } else if (containsEmail) {
      error = 'Le mot de passe ne doit pas contenir votre adresse e-mail.';
    }

    return {
      valid: !error,
      error,
      rules
    };
  }

  async function checkEmailExists(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return { ok: false, error: 'Adresse e-mail requise.' };
    try {
      const res = await fetch(`./api/users?email=${encodeURIComponent(cleanEmail)}&check=1`, {
        cache: 'no-store'
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && typeof data.exists === 'boolean') {
        return { ok: true, exists: data.exists };
      }
      return { ok: false, error: data?.error || 'Impossible de vérifier l’adresse e-mail.' };
    } catch {
      const accounts = loadFallbackAccounts();
      return { ok: true, exists: Boolean(accounts[cleanEmail]) };
    }
  }

  function getWeekStartDateStr(date = new Date()) {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const day = d.getUTCDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diffToMonday);
    return d.toISOString().slice(0, 10);
  }

  function getEffectiveResetWeek(user) {
    if (user?.lastResetWeek) return String(user.lastResetWeek);
    if (user?.lastActiveDate) {
      const parsed = new Date(`${user.lastActiveDate}T00:00:00Z`);
      if (!Number.isNaN(parsed.getTime())) return getWeekStartDateStr(parsed);
    }
    return getWeekStartDateStr();
  }

  function normalizeUserProgress(user) {
    if (!user) return false;
    const today = new Date().toISOString().slice(0, 10);
    const currentWeek = getWeekStartDateStr();
    const prevWeek = getEffectiveResetWeek(user);
    let changed = false;

    if (prevWeek !== currentWeek) {
      user.points = 0;
      user.categoryPoints = { dos: 0, yeux: 0, jambes: 0, global: 0 };
      user.categoryThresholds = { dos: 60, yeux: 60, jambes: 60, global: 60 };
      user.lastResetWeek = currentWeek;
      changed = true;
    } else if (!user.lastResetWeek) {
      user.lastResetWeek = currentWeek;
      changed = true;
    }

    if (user.lastActiveDate !== today) {
      user.lastActiveDate = today;
      user.completedTodayIds = [];
      user.completedTodayCounts = {};
      changed = true;
    }
    return changed;
  }

  async function registerUser({ name, email, password, language = 'fr' }) {
    const cleanEmail = email.trim().toLowerCase();
    const cleanLang = normalizeLanguageCode(language);
    const check = validatePassword(password, cleanEmail);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    try {
      const res = await fetch('./api/users/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email: cleanEmail, password, language: cleanLang })
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Erreur lors de la création.' };
      }
      localStorage.setItem(SESSION_KEY, data.user.email);
      return { ok: true, user: data.user };
    } catch {
      const accounts = loadFallbackAccounts();
      if (accounts[cleanEmail]) {
        return { ok: false, error: 'Un compte existe déjà avec cet e-mail. Connectez-vous.' };
      }
      const passwordHash = await hashTextSHA256(`${cleanEmail}:${password}`);
      const user = {
        name: name || 'Utilisateur',
        email: cleanEmail,
        language: cleanLang,
        voiceId: '',
        passwordHash,
        assessmentCompleted: false,
        assessmentAnswers: null,
        physicalLevel: null,
        points: 0,
        breaks: 0,
        minutes: 0,
        categoryPoints: { dos: 0, yeux: 0, jambes: 0, global: 0 },
        categoryMinutes: { dos: 0, yeux: 0, jambes: 0, global: 0 },
        categoryThresholds: { dos: 60, yeux: 60, jambes: 60, global: 60 },
        zone: 'dos',
        autoCamera: false,
        darkMode: false,
        teasingCoach: false,
        lastActiveDate: new Date().toISOString().slice(0, 10),
        lastResetWeek: getWeekStartDateStr(),
        completedTodayIds: [],
        completedTodayCounts: {},
      };
      accounts[cleanEmail] = user;
      saveFallbackAccounts(accounts);
      localStorage.setItem(SESSION_KEY, cleanEmail);
      return { ok: true, user };
    }
  }

  async function loginUser({ email, password }) {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const res = await fetch('./api/users/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password })
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'E-mail ou mot de passe incorrect.' };
      }
      localStorage.setItem(SESSION_KEY, data.user.email);
      return { ok: true, user: data.user };
    } catch {
      const accounts = loadFallbackAccounts();
      const existing = accounts[cleanEmail];
      const passwordHash = await hashTextSHA256(`${cleanEmail}:${password}`);
      if (!existing || existing.passwordHash !== passwordHash) {
        return { ok: false, error: 'E-mail ou mot de passe incorrect.' };
      }
      localStorage.setItem(SESSION_KEY, cleanEmail);
      return { ok: true, user: existing };
    }
  }

  async function getSessionUser() {
    const email = localStorage.getItem(SESSION_KEY);
    if (!email) return null;

    try {
      const res = await fetch(`./api/users?email=${encodeURIComponent(email)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        return data.user || null;
      }
      if (res.status === 404) {
        clearSession();
        localStorage.removeItem(FALLBACK_ACCOUNTS_KEY);
        return null;
      }
    } catch {
      const accounts = loadFallbackAccounts();
      return accounts[email] || null;
    }
    return null;
  }

  async function persistUser(user) {
    if (!user) return { ok: false };
    localStorage.setItem(SESSION_KEY, user.email);
    try {
      const res = await fetch('./api/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(user)
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && data.user) {
          Object.assign(user, data.user);
          return { ok: true, user };
        }
      }
    } catch {
      const accounts = loadFallbackAccounts();
      const cleanedFriends = (Array.isArray(user.friends) ? user.friends : []).filter((e) => Boolean(accounts[e]));
      const cleanedSent = (Array.isArray(user.friendRequestsSent) ? user.friendRequestsSent : []).filter((e) => Boolean(accounts[e]));
      const cleanedRecv = (Array.isArray(user.friendRequestsReceived) ? user.friendRequestsReceived : []).filter((e) => Boolean(accounts[e]));
      user.friends = cleanedFriends;
      user.friendRequestsSent = cleanedSent;
      user.friendRequestsReceived = cleanedRecv;
      accounts[user.email] = { ...(accounts[user.email] || {}), ...user };
      saveFallbackAccounts(accounts);
    }
    return { ok: true, user };
  }

  async function startExerciseSession(email, exerciseId) {
    if (!email || !exerciseId) return { ok: false };
    try {
      const res = await fetch('./api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'startExercise', email, exerciseId })
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        return { ok: true, user: data?.user || null };
      }
    } catch {
      const accounts = loadFallbackAccounts();
      if (accounts[email]) {
        accounts[email].activeExerciseSession = { exerciseId, startedAt: Date.now() };
        saveFallbackAccounts(accounts);
      }
    }
    return { ok: false };
  }

  async function completeExerciseSession(email, exerciseId, fallbackVariant) {
    if (!email || !exerciseId) return { ok: false, error: 'Paramètres manquants.' };
    try {
      const res = await fetch('./api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'completeExercise', email, exerciseId })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, error: data?.error || 'Validation refusée.' };
      }
      return {
        ok: true,
        user: data.user,
        pointsAdded: Number(data.pointsAdded || 0),
        alreadyCompleted: Boolean(data.alreadyCompleted)
      };
    } catch {
      const accounts = loadFallbackAccounts();
      const u = accounts[email];
      if (!u) return { ok: false, error: 'Compte introuvable.' };
      const sess = u.activeExerciseSession;
      const dur = Number(fallbackVariant?.durationSec || 60);
      const minReq = Math.max(10, Math.ceil(dur * 0.75));
      if (!sess || sess.exerciseId !== exerciseId || Date.now() - Number(sess.startedAt || 0) < (minReq - 2) * 1000) {
        return { ok: false, error: 'Faites au moins 75% de l’exercice avant de valider.' };
      }
      u.completedTodayIds = Array.isArray(u.completedTodayIds) ? u.completedTodayIds : [];
      u.completedTodayCounts = u.completedTodayCounts && typeof u.completedTodayCounts === 'object' ? u.completedTodayCounts : {};
      const already = u.completedTodayIds.includes(exerciseId);
      const prevCnt = Number(u.completedTodayCounts[exerciseId] ?? (already ? 1 : 0));
      u.completedTodayCounts[exerciseId] = prevCnt + 1;
      let pointsAdded = 0;
      if (!already && fallbackVariant) {
        const mins = Math.max(1, Math.round(dur / 60));
        pointsAdded = Number(fallbackVariant.points || 20);
        u.points = Number(u.points || 0) + pointsAdded;
        u.breaks = Number(u.breaks || 0) + 1;
        u.minutes = Number(u.minutes || 0) + mins;
        u.completedTodayIds.push(exerciseId);
      }
      u.activeExerciseSession = null;
      accounts[email] = u;
      saveFallbackAccounts(accounts);
      return { ok: true, user: u, pointsAdded, alreadyCompleted: already };
    }
  }

  async function deleteAccount(email) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return { ok: false, error: 'E-mail requis.' };
    try {
      const res = await fetch(`./api/users?email=${encodeURIComponent(cleanEmail)}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, error: data?.error || 'Suppression impossible.' };
      }
      clearSession();
      localStorage.removeItem(`cadence_timers_v1_${cleanEmail}`);
      return { ok: true };
    } catch {
      const accounts = loadFallbackAccounts();
      delete accounts[cleanEmail];
      Object.keys(accounts).forEach((k) => {
        const acc = accounts[k];
        if (!acc) return;
        acc.friends = (acc.friends || []).filter((e) => e !== cleanEmail);
        acc.friendRequestsSent = (acc.friendRequestsSent || []).filter((e) => e !== cleanEmail);
        acc.friendRequestsReceived = (acc.friendRequestsReceived || []).filter((e) => e !== cleanEmail);
      });
      saveFallbackAccounts(accounts);
      clearSession();
      localStorage.removeItem(`cadence_timers_v1_${cleanEmail}`);
      return { ok: true };
    }
  }

  function buildLocalFriendsView(me, accounts) {
    const currentWeek = getWeekStartDateStr();
    const weeklyPts = (u) => (getEffectiveResetWeek(u) === currentWeek ? u.points || 0 : 0);
    const friendEmails = [...new Set(Array.isArray(me.friends) ? me.friends : [])];
    const inEmails = [...new Set(Array.isArray(me.friendRequestsReceived) ? me.friendRequestsReceived : [])];
    const outEmails = [...new Set(Array.isArray(me.friendRequestsSent) ? me.friendRequestsSent : [])];

    const friends = [
      { name: me.name, email: me.email, points: weeklyPts(me), breaks: me.breaks || 0, isUser: true },
      ...friendEmails
        .map((em) => accounts[em])
        .filter(Boolean)
        .map((u) => ({ name: u.name, email: u.email, points: weeklyPts(u), breaks: u.breaks || 0, isUser: false }))
    ].sort((a, b) => b.points - a.points);

    const incoming = inEmails.map((em) => ({ email: em, name: accounts[em]?.name || em }));
    const outgoing = outEmails.map((em) => ({ email: em, name: accounts[em]?.name || em }));
    return { ok: true, friends, incoming, outgoing };
  }

  async function fetchVoices() {
    try {
      const res = await fetch('./api/tts', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.voices)) {
        return data.voices.map((v) => {
          const formattedName = formatVoiceDisplayName(v.name || 'Voix');
          return {
            ...v,
            name: formattedName,
            voiceId: String(v.voiceId || ''),
            lang: getVoiceLangCode(formattedName)
          };
        });
      }
    } catch {
      // Hors-ligne
    }
    return [{ id: 'default', name: 'Jaoued (Fr)', voiceId: '', lang: 'fr' }];
  }

  async function fetchFriends(email) {
    if (!email) return { ok: false, friends: [], incoming: [], outgoing: [] };
    try {
      const res = await fetch(`./api/friends?email=${encodeURIComponent(email)}`, { cache: 'no-store' });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      const accounts = loadFallbackAccounts();
      const me = accounts[email];
      if (me) return buildLocalFriendsView(me, accounts);
    }
    return { ok: false, friends: [], incoming: [], outgoing: [] };
  }

  async function sendFriendAction(action, email, targetEmail) {
    const cleanTarget = String(targetEmail || '').trim().toLowerCase();
    try {
      const res = await fetch('./api/friends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, email, targetEmail: cleanTarget })
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || 'Action impossible.' };
      }
      return data;
    } catch {
      const accounts = loadFallbackAccounts();
      const me = accounts[email];
      const other = accounts[cleanTarget];
      if (!me) return { ok: false, error: 'Compte introuvable.' };
      if (email === cleanTarget) return { ok: false, error: 'Vous ne pouvez pas vous ajouter vous-même.' };
      if (!other) return { ok: false, error: 'Aucun compte trouvé avec cette adresse e-mail.' };

      me.friends = me.friends || [];
      me.friendRequestsSent = me.friendRequestsSent || [];
      me.friendRequestsReceived = me.friendRequestsReceived || [];
      other.friends = other.friends || [];
      other.friendRequestsSent = other.friendRequestsSent || [];
      other.friendRequestsReceived = other.friendRequestsReceived || [];

      let message = '';
      if (action === 'request') {
        if (me.friends.includes(cleanTarget)) return { ok: false, error: 'Déjà dans vos amis.' };
        if (me.friendRequestsSent.includes(cleanTarget)) return { ok: false, error: 'Demande déjà envoyée.' };
        me.friendRequestsSent.push(cleanTarget);
        other.friendRequestsReceived.push(email);
        message = `Demande envoyée à ${other.name}.`;
      } else if (action === 'accept') {
        me.friendRequestsReceived = me.friendRequestsReceived.filter((e) => e !== cleanTarget);
        other.friendRequestsSent = other.friendRequestsSent.filter((e) => e !== email);
        if (!me.friends.includes(cleanTarget)) me.friends.push(cleanTarget);
        if (!other.friends.includes(email)) other.friends.push(email);
        message = `${other.name} ajouté(e) à vos amis.`;
      } else if (action === 'decline') {
        me.friendRequestsReceived = me.friendRequestsReceived.filter((e) => e !== cleanTarget);
        other.friendRequestsSent = other.friendRequestsSent.filter((e) => e !== email);
        message = 'Demande refusée.';
      } else if (action === 'remove') {
        me.friends = me.friends.filter((e) => e !== cleanTarget);
        other.friends = other.friends.filter((e) => e !== email);
        message = 'Ami retiré.';
      }

      accounts[email] = me;
      accounts[cleanTarget] = other;
      saveFallbackAccounts(accounts);
      return { ...buildLocalFriendsView(me, accounts), message };
    }
  }

  function hasAssignedEstimation(user) {
    return Boolean(
      user &&
      user.assessmentCompleted === true &&
      user.physicalLevel &&
      Object.prototype.hasOwnProperty.call(LEVEL_PROFILES, user.physicalLevel)
    );
  }

  function getQuestionScore(answers, questionId) {
    const q = ASSESSMENT_QUESTIONS.find((item) => item.id === questionId);
    if (!q || !answers) return 0;
    const opt = q.options.find((o) => o.value === answers[questionId]);
    return opt ? opt.score : 0;
  }

  function computePhysicalLevel(answers) {
    let total = 0;
    ASSESSMENT_QUESTIONS.forEach((q) => {
      total += getQuestionScore(answers, q.id);
    });
    // Score sur 35 (7 questions × 0..5) réparti en 6 états progressifs
    if (total <= 5) return 'tres_doux';
    if (total <= 11) return 'doux';
    if (total <= 17) return 'modere_leger';
    if (total <= 23) return 'modere';
    if (total <= 29) return 'soutenu';
    return 'tonique';
  }

  function getPriorityZone(user) {
    if (!user || !user.assessmentAnswers) return user?.zone || 'dos';
    let worstZone = user.zone || 'dos';
    let worstScore = 99;
    for (const [zone, meta] of Object.entries(CATEGORY_META)) {
      const score = getQuestionScore(user.assessmentAnswers, meta.questionId);
      if (score < worstScore) {
        worstScore = score;
        worstZone = zone;
      }
    }
    return worstZone;
  }

  function getPendingCategoryUpgrade(user) {
    if (!user || !hasAssignedEstimation(user)) return null;
    const catPts = user.categoryPoints || {};
    const catMin = user.categoryMinutes || {};
    const catThr = user.categoryThresholds || {};

    for (const [zone, meta] of Object.entries(CATEGORY_META)) {
      const pts = Number(catPts[zone] || 0);
      const mins = Number(catMin[zone] || 0);
      const threshold = Number(catThr[zone] ?? 60);
      const currentScore = getQuestionScore(user.assessmentAnswers, meta.questionId);

      if (currentScore < 5 && pts >= threshold && mins >= 2) {
        const q = ASSESSMENT_QUESTIONS.find((item) => item.id === meta.questionId);
        const nextOpt = q?.options.find((o) => o.score === currentScore + 1);
        return {
          zone,
          label: meta.label,
          questionId: meta.questionId,
          currentScore,
          nextScore: currentScore + 1,
          nextOptionTitle: nextOpt ? nextOpt.title : '',
          catPts: pts,
          catMin: mins
        };
      }
    }
    return null;
  }

  function stepCategoryScore(user, zone, delta) {
    const meta = CATEGORY_META[zone];
    if (!meta || !user) return false;
    const q = ASSESSMENT_QUESTIONS.find((item) => item.id === meta.questionId);
    const currentScore = getQuestionScore(user.assessmentAnswers, meta.questionId);
    const targetScore = Math.max(0, Math.min(5, currentScore + delta));
    if (targetScore === currentScore) return false;
    const nextOpt = q?.options.find((o) => o.score === targetScore);
    if (!nextOpt) return false;
    user.assessmentAnswers = { ...(user.assessmentAnswers || {}), [meta.questionId]: nextOpt.value };
    user.physicalLevel = computePhysicalLevel(user.assessmentAnswers);
    return true;
  }

  function applyCategoryUpgrade(user, zone, accepted) {
    const meta = CATEGORY_META[zone];
    if (!meta || !user) return;
    if (!user.categoryThresholds) {
      user.categoryThresholds = { dos: 60, yeux: 60, jambes: 60, global: 60 };
    }
    if (!user.categoryPoints) {
      user.categoryPoints = { dos: 0, yeux: 0, jambes: 0, global: 0 };
    }

    const currentPts = Number(user.categoryPoints[zone] || 0);

    if (accepted) {
      stepCategoryScore(user, zone, 1);
      user.categoryThresholds[zone] = currentPts + 80;
    } else {
      user.categoryThresholds[zone] = currentPts + 60;
    }
  }

  function getCategoryDowngradeProposal(user, zone) {
    if (!user || !hasAssignedEstimation(user)) return null;
    const meta = CATEGORY_META[zone];
    if (!meta) return null;
    const currentScore = getQuestionScore(user.assessmentAnswers, meta.questionId);
    if (currentScore <= 0) return null;
    const q = ASSESSMENT_QUESTIONS.find((item) => item.id === meta.questionId);
    const prevOpt = q?.options.find((o) => o.score === currentScore - 1);
    return {
      zone,
      label: meta.label,
      questionId: meta.questionId,
      currentScore,
      nextScore: currentScore - 1,
      nextOptionTitle: prevOpt ? prevOpt.title : ''
    };
  }

  function applyCategoryDowngrade(user, zone) {
    return stepCategoryScore(user, zone, -1);
  }

  function renderAssessmentForm(formEl, currentAnswers, submitLabel, onSubmit) {
    const i18n = window.CadenceI18n;
    const htmlQuestions = ASSESSMENT_QUESTIONS.map((rawQ) => {
      const q = i18n ? i18n.getQuestionCopy(rawQ) : rawQ;
      const sortedOpts = [...q.options].sort((a, b) => a.score - b.score);
      const selectedVal = currentAnswers?.[q.id] || '';
      const matchedOpt = sortedOpts.find((o) => o.value === selectedVal);
      const initialScore = matchedOpt ? matchedOpt.score : 3;
      const currentOpt = sortedOpts.find((o) => o.score === initialScore) || sortedOpts[0];
      const leftOpt = sortedOpts[0];
      const rightOpt = sortedOpts[sortedOpts.length - 1];
      const pct = (initialScore / 5) * 100;

      return `
        <div class="assessment-slider-card" data-question-id="${q.id}">
          <div class="slider-head">
            <span class="assessment-q-title">${q.label}</span>
            <span class="slider-current-title">${currentOpt.title}</span>
          </div>
          ${currentOpt.sub ? `<p class="slider-current-sub">${currentOpt.sub}</p>` : '<p class="slider-current-sub" hidden></p>'}
          <input
            type="range"
            class="assessment-range"
            min="0"
            max="5"
            step="0.01"
            value="${initialScore}"
            data-score="${initialScore}"
            name="${formEl.id}_${q.id}"
            data-question-id="${q.id}"
            aria-label="${q.label}"
            style="--slider-pct: ${pct}%"
          />
          <div class="slider-scale-labels">
            <span>${leftOpt.title}</span>
            <span>${rightOpt.title}</span>
          </div>
        </div>
      `;
    }).join('');

    formEl.innerHTML = `
      ${htmlQuestions}
      <div class="assessment-submit-row">
        <button type="submit" class="btn btn-primary">${submitLabel}</button>
      </div>
    `;

    formEl.querySelectorAll('.assessment-range').forEach((slider) => {
      slider.addEventListener('input', () => {
        const qId = slider.dataset.questionId;
        const rawQ = ASSESSMENT_QUESTIONS.find((item) => item.id === qId);
        const q = rawQ && i18n ? i18n.getQuestionCopy(rawQ) : rawQ;
        const rawVal = Number(slider.value);
        const pct = Math.max(0, Math.min(100, (rawVal / 5) * 100));
        slider.style.setProperty('--slider-pct', `${pct}%`);

        const score = Math.max(0, Math.min(5, Math.round(rawVal)));
        if (slider.dataset.score === String(score)) return;
        slider.dataset.score = String(score);

        const opt = q?.options.find((o) => o.score === score);
        const card = slider.closest('.assessment-slider-card');
        if (card && opt) {
          const titleEl = card.querySelector('.slider-current-title');
          const subEl = card.querySelector('.slider-current-sub');
          if (titleEl) titleEl.textContent = opt.title;
          if (subEl) {
            subEl.textContent = opt.sub || '';
            subEl.hidden = !opt.sub;
          }
        }
      });

      slider.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
          return;
        }
        e.preventDefault();
        const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
        const currentScore = Math.max(0, Math.min(5, Math.round(Number(slider.value))));
        const nextScore = Math.max(0, Math.min(5, currentScore + delta));
        slider.value = String(nextScore);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    formEl.onsubmit = (e) => {
      e.preventDefault();
      const answers = {};
      ASSESSMENT_QUESTIONS.forEach((q) => {
        const slider = formEl.querySelector(`.assessment-range[data-question-id="${q.id}"]`);
        const score = slider ? Math.max(0, Math.min(5, Math.round(Number(slider.value)))) : 3;
        const opt = q.options.find((o) => o.score === score);
        if (opt) answers[q.id] = opt.value;
      });
      onSubmit(answers);
    };
  }

  return {
    LEVEL_PROFILES,
    CATEGORY_META,
    SUPPORTED_LANGUAGES,
    normalizeLanguageCode,
    formatVoiceDisplayName,
    getVoiceLangCode,
    validatePassword,
    checkEmailExists,
    registerUser,
    loginUser,
    getSessionUser,
    persistUser,
    startExerciseSession,
    completeExerciseSession,
    deleteAccount,
    fetchVoices,
    fetchFriends,
    sendFriendAction,
    clearSession,
    hasAssignedEstimation,
    computePhysicalLevel,
    getPriorityZone,
    getPendingCategoryUpgrade,
    applyCategoryUpgrade,
    getCategoryDowngradeProposal,
    applyCategoryDowngrade,
    normalizeUserProgress,
    renderAssessmentForm,
    getStoredTheme,
    applyTheme
  };
})();
