import crypto from 'node:crypto';
import '../js/exercises-data.js';

const TABLE = 'cadence_users';

function getConfig() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_KEY ||
    ''
  ).trim();

  const missing = [];
  if (!url) missing.push('SUPABASE_URL');
  if (!key) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length) {
    throw new Error(`Variable(s) manquante(s) sur Vercel : ${missing.join(', ')}`);
  }
  return { url, key };
}

export async function supabaseFetch(path, options = {}) {
  const { url, key } = getConfig();
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return { ok: res.ok, status: res.status, data };
}

export function validatePasswordStrength(password, email = '') {
  const pwd = String(password || '');
  if (pwd !== pwd.trim()) {
    return 'Le mot de passe ne doit pas commencer ou finir par un espace.';
  }
  if (
    pwd.length < 8 ||
    !/[A-Z]/.test(pwd) ||
    !/[a-z]/.test(pwd) ||
    !/[0-9]/.test(pwd) ||
    !/[^A-Za-z0-9]/.test(pwd)
  ) {
    return 'Le mot de passe doit contenir au moins 8 caractères, 1 majuscule, 1 minuscule, 1 chiffre et 1 caractère spécial.';
  }
  const localPart = String(email || '').split('@')[0].trim().toLowerCase();
  if (localPart.length >= 3 && pwd.toLowerCase().includes(localPart)) {
    return 'Le mot de passe ne doit pas contenir votre adresse e-mail.';
  }
  return null;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64');
  const hash = crypto.pbkdf2Sync(password, Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
  return { salt, hash: `v2:${hash}` };
}

export function verifyPassword(password, saltB64, expectedHash) {
  try {
    const isV2 = String(expectedHash || '').startsWith('v2:');
    const iterations = isV2 ? 100000 : 10000;
    const rawHashB64 = isV2 ? expectedHash.slice(3) : expectedHash;
    const actual = crypto.pbkdf2Sync(password, Buffer.from(saltB64, 'base64'), iterations, 32, 'sha256');
    const expected = Buffer.from(rawHashB64, 'base64');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function defaultProfile(name, email) {
  return {
    name: name || 'Utilisateur',
    email,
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
    lastActiveDate: new Date().toISOString().slice(0, 10),
    completedTodayIds: [],
    completedTodayCounts: {},
    friends: [],
    friendRequestsSent: [],
    friendRequestsReceived: []
  };
}

export function uniqueEmails(arr) {
  return [
    ...new Set(
      (Array.isArray(arr) ? arr : [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean)
    )
  ];
}

export function getExerciseVariantServer(exerciseId, physicalLevel) {
  const catalog = Array.isArray(globalThis.CADENCE_EXERCISES) ? globalThis.CADENCE_EXERCISES : [];
  const ex = catalog.find((item) => item.id === exerciseId);
  if (!ex) return null;
  const lvl = physicalLevel || 'modere';
  const variant = ex.variants?.[lvl] || ex.variants?.modere;
  if (!variant) return null;
  return {
    id: ex.id,
    zone: ex.zone || 'dos',
    title: variant.title,
    durationSec: Number(variant.durationSec) || 60,
    points: Number(variant.points) || 20
  };
}

export async function fetchExistingEmails(emails) {
  const list = uniqueEmails(emails);
  if (list.length === 0) return new Set();
  const inClause = list.map((e) => `"${e.replace(/"/g, '')}"`).join(',');
  const { ok, data } = await supabaseFetch(
    `${TABLE}?email=in.(${encodeURIComponent(inClause)})&select=email`
  );
  if (!ok || !Array.isArray(data)) return null;
  return new Set(data.map((r) => String(r.email || '').trim().toLowerCase()));
}

export async function reconcileFriendLists(profile) {
  const meEmail = String(profile?.email || '').trim().toLowerCase();
  const rawFriends = uniqueEmails(profile?.friends).filter((e) => e !== meEmail);
  const rawSent = uniqueEmails(profile?.friendRequestsSent).filter((e) => e !== meEmail);
  const rawRecv = uniqueEmails(profile?.friendRequestsReceived).filter((e) => e !== meEmail);

  const allRefs = uniqueEmails([...rawFriends, ...rawSent, ...rawRecv]);
  if (allRefs.length === 0) {
    const changedEmpty =
      (profile?.friends?.length || 0) !== 0 ||
      (profile?.friendRequestsSent?.length || 0) !== 0 ||
      (profile?.friendRequestsReceived?.length || 0) !== 0;
    return {
      profile: {
        ...profile,
        friends: [],
        friendRequestsSent: [],
        friendRequestsReceived: []
      },
      changed: changedEmpty
    };
  }

  const existingSet = await fetchExistingEmails(allRefs);
  if (!existingSet) {
    return { profile, changed: false };
  }

  const cleanFriends = rawFriends.filter((e) => existingSet.has(e));
  const cleanSent = rawSent.filter((e) => existingSet.has(e) && !cleanFriends.includes(e));
  const cleanRecv = rawRecv.filter((e) => existingSet.has(e) && !cleanFriends.includes(e));

  const sameArr = (a, b) =>
    Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

  const changed =
    !sameArr(profile.friends, cleanFriends) ||
    !sameArr(profile.friendRequestsSent, cleanSent) ||
    !sameArr(profile.friendRequestsReceived, cleanRecv);

  return {
    profile: {
      ...profile,
      friends: cleanFriends,
      friendRequestsSent: cleanSent,
      friendRequestsReceived: cleanRecv
    },
    changed
  };
}

export function toPublicUser(row) {
  const base = defaultProfile(row.name, row.email);
  const merged = { ...base, ...(row.profile || {}), name: row.name, email: row.email };
  delete merged.activeExerciseSession;
  delete merged.lastExerciseCompletedAt;
  return merged;
}

export async function findUserByEmail(email) {
  const { ok, data } = await supabaseFetch(
    `${TABLE}?email=eq.${encodeURIComponent(email)}&select=*&limit=1`
  );
  if (!ok || !Array.isArray(data) || data.length === 0) return null;
  return data[0];
}

export async function updateUserProfileRow(email, profile) {
  const { ok, data, status } = await supabaseFetch(
    `${TABLE}?email=eq.${encodeURIComponent(email)}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ name: profile.name, profile })
    }
  );
  return { ok, data, status };
}

export async function deleteUserAccount(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return { ok: false, status: 400, data: 'E-mail requis' };

  const delRes = await supabaseFetch(
    `${TABLE}?email=eq.${encodeURIComponent(cleanEmail)}`,
    { method: 'DELETE' }
  );
  if (!delRes.ok) {
    return delRes;
  }

  // Retire immédiatement l'utilisateur supprimé des listes d'amis et demandes en attente
  const listRes = await supabaseFetch(`${TABLE}?select=name,email,profile`);
  if (listRes.ok && Array.isArray(listRes.data)) {
    const patches = listRes.data
      .map((row) => {
        const p = row.profile || {};
        const friends = uniqueEmails(p.friends);
        const sent = uniqueEmails(p.friendRequestsSent);
        const recv = uniqueEmails(p.friendRequestsReceived);
        const touched =
          friends.includes(cleanEmail) || sent.includes(cleanEmail) || recv.includes(cleanEmail);
        if (!touched) return null;
        return updateUserProfileRow(row.email, {
          ...defaultProfile(row.name, row.email),
          ...p,
          name: row.name,
          email: row.email,
          friends: friends.filter((e) => e !== cleanEmail),
          friendRequestsSent: sent.filter((e) => e !== cleanEmail),
          friendRequestsReceived: recv.filter((e) => e !== cleanEmail)
        });
      })
      .filter(Boolean);
    await Promise.all(patches);
  }

  return { ok: true, status: 200 };
}
