/**
 * Noyau partagé entre index.html et estimation.html :
 * stockage centralisé des utilisateurs dans data/users.json via /api/users,
 * questionnaire d'estimation à 7 questions × 6 options et progression par catégorie.
 */
window.CadenceCore = (() => {
  'use strict';

  const FALLBACK_ACCOUNTS_KEY = 'cadence_accounts_v1';
  const SESSION_KEY = 'cadence_session_email_v1';

  const ASSESSMENT_QUESTIONS = [
    {
      id: 'activity',
      label: '1. Activité physique par semaine',
      options: [
        { value: 'act_5', score: 5, title: '5 séances ou plus', sub: 'Rythme sportif soutenu' },
        { value: 'act_4', score: 4, title: '3 à 4 séances', sub: 'Pratique sportive régulière' },
        { value: 'act_3', score: 3, title: '2 séances modérées', sub: 'Vélo, natation ou fitness' },
        { value: 'act_2', score: 2, title: '1 séance douce', sub: 'Étirements ou marche active' },
        { value: 'act_1', score: 1, title: 'Marche légère', sub: 'Petits trajets quotidiens' },
        { value: 'act_0', score: 0, title: 'Aucune activité', sub: 'Déplacements minimaux' }
      ]
    },
    {
      id: 'mobility',
      label: '2. Souplesse et mobilité articulaire',
      options: [
        { value: 'mob_5', score: 5, title: 'Très souple', sub: 'Grande aisance articulaire' },
        { value: 'mob_4', score: 4, title: 'Bonne mobilité', sub: 'Amplitude fluide et confortable' },
        { value: 'mob_3', score: 3, title: 'Aisance correcte', sub: 'Mouvements simples sans gêne' },
        { value: 'mob_2', score: 2, title: 'Mobilité modeste', sub: 'Certains étirements tirent vite' },
        { value: 'mob_1', score: 1, title: 'Raideur fréquente', sub: 'Surtout au réveil ou le soir' },
        { value: 'mob_0', score: 0, title: 'Très raide', sub: 'Amplitude très limitée' }
      ]
    },
    {
      id: 'sitting',
      label: '3. Temps passé assis(e) devant un écran',
      options: [
        { value: 'sit_5', score: 5, title: 'Moins de 2 heures', sub: 'Très peu sédentaire' },
        { value: 'sit_4', score: 4, title: '2 à 4 heures', sub: 'Exposition modérée' },
        { value: 'sit_3', score: 3, title: '4 à 6 heures', sub: 'Alternance régulière' },
        { value: 'sit_2', score: 2, title: '6 à 8 heures', sub: 'Travail ou cours prolongés' },
        { value: 'sit_1', score: 1, title: '8 à 10 heures', sub: 'Journée complète au bureau' },
        { value: 'sit_0', score: 0, title: 'Plus de 10 heures', sub: 'Poste quasi continu' }
      ]
    },
    {
      id: 'backPain',
      label: '4. Sensibilité du dos, de la nuque et des épaules',
      options: [
        { value: 'back_5', score: 5, title: 'Aucune douleur', sub: 'Dos solide et endurant' },
        { value: 'back_4', score: 4, title: 'Dos généralement libre', sub: 'Rarement sensible' },
        { value: 'back_3', score: 3, title: 'Gêne occasionnelle', sub: 'Quelques tensions passagères' },
        { value: 'back_2', score: 2, title: 'Fatigue en fin de journée', sub: 'Raideur progressive' },
        { value: 'back_1', score: 1, title: 'Tensions fréquentes', sub: 'Nuque ou lombaires bloqués' },
        { value: 'back_0', score: 0, title: 'Douleurs quotidiennes', sub: 'Gêne marquée dès 1h assis' }
      ]
    },
    {
      id: 'eyeStrain',
      label: '5. Fatigue visuelle et maux de tête',
      options: [
        { value: 'eye_5', score: 5, title: 'Aucun inconfort', sub: 'Confort visuel constant' },
        { value: 'eye_4', score: 4, title: 'Bonne tolérance', sub: 'Rarement fatigué visuellement' },
        { value: 'eye_3', score: 3, title: 'Gêne légère parfois', sub: 'Surtout en fin de semaine' },
        { value: 'eye_2', score: 2, title: 'Fatigue après 3–4h', sub: 'Besoin de fermer les yeux' },
        { value: 'eye_1', score: 1, title: 'Yeux qui piquent chaque soir', sub: 'Sensation de vision trouble' },
        { value: 'eye_0', score: 0, title: 'Migraines fréquentes', sub: 'Yeux très irrités face aux écrans' }
      ]
    },
    {
      id: 'circulation',
      label: '6. Circulation et sensation de jambes lourdes',
      options: [
        { value: 'cir_5', score: 5, title: 'Jambes légères en permanence', sub: 'Aucun signe d’inconfort' },
        { value: 'cir_4', score: 4, title: 'Bonne circulation', sub: 'Rarement de lourdeur' },
        { value: 'cir_3', score: 3, title: 'Légère gêne si immobile', sub: 'Passe vite en bougeant' },
        { value: 'cir_2', score: 2, title: 'Jambes lourdes le soir', sub: 'Besoin de marcher régulièrement' },
        { value: 'cir_1', score: 1, title: 'Gonflements fréquents', sub: 'Chevilles ou mollets tendus' },
        { value: 'cir_0', score: 0, title: 'Fourmillements ou lourdeurs fortes', sub: 'Dès la mi-journée' }
      ]
    },
    {
      id: 'cardio',
      label: '7. Souffle et aisance dans les efforts simples',
      options: [
        { value: 'car_5', score: 5, title: 'Très endurant(e)', sub: 'Récupération rapide' },
        { value: 'car_4', score: 4, title: 'Bon cardio', sub: 'À l’aise sur efforts dynamiques' },
        { value: 'car_3', score: 3, title: 'Souffle correct', sub: 'Enchaîne 2 minutes sans peine' },
        { value: 'car_2', score: 2, title: 'Endurance modeste', sub: 'À l’aise sur rythme lent' },
        { value: 'car_1', score: 1, title: 'Souffle court', sub: 'Fatigue après 1 à 2 étages' },
        { value: 'car_0', score: 0, title: 'Essoufflé(e) très vite', sub: 'Dès quelques marches' }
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
      title: 'Condition très douce',
      difficultyTag: 'Très facile',
      summary: 'Mouvements très courts et sans effort, réalisés assis pour relâcher en douceur.'
    },
    doux: {
      badge: 'Nv.2 · Doux',
      title: 'Condition douce',
      difficultyTag: 'Facile',
      summary: 'Mouvements accessibles et progressifs, assis ou debout avec appui.'
    },
    modere_leger: {
      badge: 'Nv.3 · Modéré léger',
      title: 'Condition modérée légère',
      difficultyTag: 'Progressif',
      summary: 'Étirements simples debout à côté du bureau avec rythme calme.'
    },
    modere: {
      badge: 'Nv.4 · Modéré',
      title: 'Condition modérée',
      difficultyTag: 'Équilibré',
      summary: 'Exercices debout complets pour délier le dos et relancer la circulation.'
    },
    soutenu: {
      badge: 'Nv.5 · Soutenu',
      title: 'Condition soutenue',
      difficultyTag: 'Actif',
      summary: 'Mobilisation active et renforcement postural sur 2 minutes.'
    },
    tonique: {
      badge: 'Nv.6 · Tonique',
      title: 'Condition tonique',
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

  async function registerUser({ name, email, password }) {
    const cleanEmail = email.trim().toLowerCase();
    const check = validatePassword(password, cleanEmail);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    try {
      const res = await fetch('./api/users/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email: cleanEmail, password })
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
        return data.voices;
      }
    } catch {
      // Hors-ligne
    }
    return [{ id: 'default', name: 'Voix par défaut', voiceId: '' }];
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
    const htmlQuestions = ASSESSMENT_QUESTIONS.map((q) => {
      const selected = currentAnswers?.[q.id] || '';
      const opts = q.options
        .map(
          (opt, idx) => `
          <label class="choice-card">
            <input type="radio" name="${formEl.id}_${q.id}" value="${opt.value}" ${
            selected === opt.value ? 'checked' : ''
          } ${idx === 0 ? 'required' : ''} />
            <span class="choice-card-title">${opt.title}</span>
            <span class="choice-card-sub">${opt.sub}</span>
          </label>
        `
        )
        .join('');

      return `
        <div class="assessment-block">
          <span class="assessment-q-title">${q.label}</span>
          <div class="assessment-grid">${opts}</div>
        </div>
      `;
    }).join('');

    formEl.innerHTML = `
      ${htmlQuestions}
      <div style="margin-top: 0.5rem;">
        <button type="submit" class="btn btn-primary">${submitLabel}</button>
      </div>
    `;

    formEl.onsubmit = (e) => {
      e.preventDefault();
      const answers = {};
      ASSESSMENT_QUESTIONS.forEach((q) => {
        const checked = formEl.querySelector(`input[name="${formEl.id}_${q.id}"]:checked`);
        if (checked) answers[q.id] = checked.value;
      });
      onSubmit(answers);
    };
  }

  return {
    LEVEL_PROFILES,
    CATEGORY_META,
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
    renderAssessmentForm
  };
})();
