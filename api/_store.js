import crypto from 'node:crypto';

const TABLE = 'cadence_users';

function getConfig() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) {
    throw new Error('SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquante.');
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

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64');
  const hash = crypto.pbkdf2Sync(password, Buffer.from(salt, 'base64'), 10000, 32, 'sha256').toString('base64');
  return { salt, hash };
}

export function verifyPassword(password, saltB64, expectedHashB64) {
  try {
    const actual = crypto.pbkdf2Sync(password, Buffer.from(saltB64, 'base64'), 10000, 32, 'sha256');
    const expected = Buffer.from(expectedHashB64, 'base64');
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
    lastActiveDate: new Date().toISOString().slice(0, 10),
    completedTodayIds: []
  };
}

export function toPublicUser(row) {
  const base = defaultProfile(row.name, row.email);
  return { ...base, ...(row.profile || {}), name: row.name, email: row.email };
}

export async function findUserByEmail(email) {
  const { ok, data } = await supabaseFetch(
    `${TABLE}?email=eq.${encodeURIComponent(email)}&select=*&limit=1`
  );
  if (!ok || !Array.isArray(data) || data.length === 0) return null;
  return data[0];
}
