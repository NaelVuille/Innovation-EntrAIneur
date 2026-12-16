import crypto from 'node:crypto';
import '../js/exercises-data.js';

const TABLE = 'cadence_users';
const VOICES_TABLE = 'cadence_voices';
let tursoSchemaReady = false;

const DEFAULT_VOICES = [
  { id: 0, name: 'Jaoued (Fr)', voiceId: '0317d715ffb0420d82a76f26b4bf12c7' },
  { id: 1, name: 'Kylian (Fr)', voiceId: '83154314d3d64d56b8a434583a659a91' },
  { id: 2, name: 'Adam (Fr)', voiceId: 'd22ab117dd51441198421548aa67572f' },
  { id: 3, name: 'Johnathan (Fr)', voiceId: '1d73b332d93f4e92abc9600f72ecd9fb' },
  { id: 4, name: 'Miguel (Fr)', voiceId: 'd8f36e6da7854ecc9a16284834614e74' },
  { id: 5, name: 'Marine (Fr)', voiceId: 'fa6983af3ca24b9a844a0866af745684' },
  { id: 6, name: 'Rem (Fr)', voiceId: '382659a0bc2044b8a4fb122353bb0c5a' },
  { id: 7, name: 'Ruby (Fr)', voiceId: '292c98b45246400fb64631f79a40f628' },
  { id: 8, name: 'Dora (Fr)', voiceId: 'caa368dc4e684f4e8a5f8ac42bfe5fbb' },
  { id: 9, name: 'Marinette (Fr)', voiceId: '3b7af3b141d341a9976ca52c8e63806a' },
  { id: 10, name: 'Jason (En)', voiceId: '4756e55bfc124ae6b3f3aa994fab6a17' },
  { id: 11, name: 'Agnes (Jp)', voiceId: 'b1d9a1a7763f4e3fa88e20955f34f64b' },
  { id: 12, name: 'Nokotan (Jp)', voiceId: 'a5feaf522436447e95948b5b1425c2b6' },
  { id: 13, name: 'Light (Fr)', voiceId: 'c903b02fdeb44c8fa4485055ba31bfe4' },
  { id: 14, name: 'Goku (Fr)', voiceId: 'e3bb10d28d0c444a99892ccc0bc4d9ba' },
  { id: 15, name: 'Freezer (Fr)', voiceId: '579b13bb8a794819bb07704c5c9baa4f' },
  { id: 16, name: 'Naruto (Fr)', voiceId: '5130d06e34164556932ef8915404936d' },
  { id: 17, name: 'Orfevre (Jp)', voiceId: '734d53158ce647e6a279b2233c4dc4a7' }
];

function getTursoConfig() {
  const rawUrl = (process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || '').trim();
  const token = (process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || '').trim();
  if (!rawUrl || !token) return null;
  const httpUrl = rawUrl
    .replace(/^libsql:\/\//i, 'https://')
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://')
    .replace(/\/+$/, '');
  return { url: httpUrl, token };
}

function getSupabaseConfig() {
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
  if (!url || !key) return null;
  return { url, key };
}

function assertDbConfigured() {
  const turso = getTursoConfig();
  if (turso) return { kind: 'turso', ...turso };
  const supa = getSupabaseConfig();
  if (supa) return { kind: 'supabase', ...supa };
  throw new Error('Variable(s) manquante(s) sur Vercel : TURSO_DATABASE_URL, TURSO_AUTH_TOKEN');
}

function toTursoArg(val) {
  if (val === null || val === undefined) return { type: 'null' };
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? { type: 'integer', value: String(val) }
      : { type: 'float', value: String(val) };
  }
  return { type: 'text', value: String(val) };
}

function parseTursoResult(resultItem) {
  if (!resultItem || resultItem.type === 'error') {
    throw new Error(resultItem?.error?.message || 'Erreur SQL Turso');
  }
  const resObj = resultItem.response?.result || {};
  const cols = Array.isArray(resObj.cols) ? resObj.cols.map((c) => c.name) : [];
  const rows = Array.isArray(resObj.rows) ? resObj.rows : [];
  return rows.map((cells) => {
    const obj = {};
    cols.forEach((colName, idx) => {
      const cell = cells[idx];
      if (!cell || cell.type === 'null') {
        obj[colName] = null;
      } else if (cell.type === 'integer' || cell.type === 'float') {
        obj[colName] = Number(cell.value);
      } else {
        obj[colName] = cell.value ?? null;
      }
    });
    if (typeof obj.profile === 'string') {
      try {
        obj.profile = JSON.parse(obj.profile);
      } catch {
        obj.profile = {};
      }
    }
    return obj;
  });
}

async function tursoExecute(sql, args = []) {
  const cfg = getTursoConfig();
  if (!cfg) throw new Error('TURSO_DATABASE_URL / TURSO_AUTH_TOKEN manquantes');

  const requests = [];
  const includeSchema = !tursoSchemaReady;
  if (includeSchema) {
    requests.push({
      type: 'execute',
      stmt: {
        sql: `CREATE TABLE IF NOT EXISTS ${TABLE} (email TEXT PRIMARY KEY, name TEXT NOT NULL, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, profile TEXT NOT NULL DEFAULT '{}')`
      }
    });
    requests.push({
      type: 'execute',
      stmt: {
        sql: `CREATE TABLE IF NOT EXISTS ${VOICES_TABLE} (id INTEGER PRIMARY KEY, name TEXT NOT NULL, voice_id TEXT NOT NULL)`
      }
    });
  }
  requests.push({
    type: 'execute',
    stmt: {
      sql,
      args: args.map(toTursoArg)
    }
  });
  requests.push({ type: 'close' });

  const res = await fetch(`${cfg.url}/v2/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ requests })
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok || !data || !Array.isArray(data.results)) {
    return {
      ok: false,
      status: res.status || 502,
      error: data?.error || text || `Erreur HTTP Turso (${res.status})`,
      rows: []
    };
  }

  try {
    if (includeSchema) {
      parseTursoResult(data.results[0]);
      parseTursoResult(data.results[1]);
      tursoSchemaReady = true;
    }
    const targetResult = data.results[includeSchema ? 2 : 0];
    const rows = parseTursoResult(targetResult);
    return { ok: true, status: 200, rows };
  } catch (err) {
    return { ok: false, status: 400, error: err.message, rows: [] };
  }
}

export async function supabaseFetch(path, options = {}) {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new Error('Configuration Supabase absente');
  }
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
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

export function getWeekStartDateStr(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d.toISOString().slice(0, 10);
}

export function getEffectiveResetWeek(profile) {
  if (profile?.lastResetWeek) return String(profile.lastResetWeek);
  if (profile?.lastActiveDate) {
    const parsed = new Date(`${profile.lastActiveDate}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return getWeekStartDateStr(parsed);
    }
  }
  return getWeekStartDateStr();
}

export function normalizeUserProgress(profile) {
  const today = new Date().toISOString().slice(0, 10);
  const currentWeek = getWeekStartDateStr();
  const prevWeek = getEffectiveResetWeek(profile);
  let next = profile;
  let changed = false;

  if (prevWeek !== currentWeek) {
    next = {
      ...next,
      points: 0,
      categoryPoints: { dos: 0, yeux: 0, jambes: 0, global: 0 },
      categoryThresholds: { dos: 60, yeux: 60, jambes: 60, global: 60 },
      lastResetWeek: currentWeek
    };
    changed = true;
  } else if (!next.lastResetWeek) {
    next = { ...next, lastResetWeek: currentWeek };
    changed = true;
  }

  if (next.lastActiveDate !== today) {
    next = {
      ...next,
      lastActiveDate: today,
      completedTodayIds: [],
      completedTodayCounts: {}
    };
    changed = true;
  }

  return { profile: next, changed };
}

export function normalizeLanguageCode(code) {
  const clean = String(code || '').trim().toLowerCase();
  if (!clean) return 'fr';
  if (clean === 'jp' || clean === 'ja') return 'ja';
  if (clean === 'kr' || clean === 'ko') return 'ko';
  if (clean === 'cn' || clean === 'zh') return 'zh';
  return /^[a-z]{2}$/.test(clean) ? clean : 'fr';
}

export function formatVoiceDisplayName(name) {
  const clean = String(name || 'Voix').trim() || 'Voix';
  if (/\(\s*[a-z]{2}\s*\)\s*$/i.test(clean)) return clean;
  return `${clean} (Fr)`;
}

export function getVoiceLangCode(name) {
  const match = String(name || '').trim().match(/\(\s*([a-z]{2})\s*\)\s*$/i);
  if (!match) return 'fr';
  return normalizeLanguageCode(match[1]);
}

export function pickDefaultVoiceIdForLanguage(voices, language) {
  const list = Array.isArray(voices) ? voices : [];
  const lang = normalizeLanguageCode(language);
  const jaoued =
    list.find((v) => String(v.id) === '0' || v.id === 'default' || /^jaoued\b/i.test(String(v.name || ''))) ||
    list[0] ||
    null;
  const fallbackVoiceId = jaoued ? String(jaoued.voiceId || '') : '0317d715ffb0420d82a76f26b4bf12c7';

  if (lang === 'fr') {
    return fallbackVoiceId;
  }

  const matching = list.filter((v) => getVoiceLangCode(v.name) === lang);
  if (matching.length > 0) {
    return String(matching[0].voiceId || fallbackVoiceId);
  }
  return fallbackVoiceId;
}

export function defaultProfile(name, email) {
  return {
    name: name || 'Utilisateur',
    email,
    language: 'fr',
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
    coachStyle: 'default',
    customCoachContext: '',
    voiceId: '',
    lastActiveDate: new Date().toISOString().slice(0, 10),
    lastResetWeek: getWeekStartDateStr(),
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

export async function fetchUsersByEmails(emails) {
  const list = uniqueEmails(emails);
  if (list.length === 0) return [];
  const db = assertDbConfigured();

  if (db.kind === 'turso') {
    const placeholders = list.map(() => '?').join(', ');
    const res = await tursoExecute(
      `SELECT name, email, profile FROM ${TABLE} WHERE email IN (${placeholders})`,
      list
    );
    if (!res.ok) return null;
    return res.rows;
  }

  const inClause = list.map((e) => `"${e.replace(/"/g, '')}"`).join(',');
  const { ok, data } = await supabaseFetch(
    `${TABLE}?email=in.(${encodeURIComponent(inClause)})&select=name,email,profile`
  );
  if (!ok || !Array.isArray(data)) return null;
  return data;
}

export async function fetchExistingEmails(emails) {
  const list = uniqueEmails(emails);
  if (list.length === 0) return new Set();
  const db = assertDbConfigured();

  if (db.kind === 'turso') {
    const placeholders = list.map(() => '?').join(', ');
    const res = await tursoExecute(
      `SELECT email FROM ${TABLE} WHERE email IN (${placeholders})`,
      list
    );
    if (!res.ok) return null;
    return new Set(res.rows.map((r) => String(r.email || '').trim().toLowerCase()));
  }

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
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const db = assertDbConfigured();

  if (db.kind === 'turso') {
    const res = await tursoExecute(
      `SELECT email, name, password_hash, password_salt, profile FROM ${TABLE} WHERE email = ? LIMIT 1`,
      [cleanEmail]
    );
    if (!res.ok) throw new Error(res.error || 'Erreur lecture Turso');
    return res.rows[0] || null;
  }

  const { ok, data } = await supabaseFetch(
    `${TABLE}?email=eq.${encodeURIComponent(cleanEmail)}&select=*&limit=1`
  );
  if (!ok || !Array.isArray(data) || data.length === 0) return null;
  return data[0];
}

export async function createUserRow({ email, name, password_hash, password_salt, profile }) {
  const db = assertDbConfigured();

  if (db.kind === 'turso') {
    const res = await tursoExecute(
      `INSERT INTO ${TABLE} (email, name, password_hash, password_salt, profile) VALUES (?, ?, ?, ?, ?)`,
      [email, name, password_hash, password_salt, JSON.stringify(profile)]
    );
    if (!res.ok) {
      return { ok: false, status: res.status || 500, data: res.error };
    }
    return {
      ok: true,
      status: 201,
      data: [{ email, name, password_hash, password_salt, profile }]
    };
  }

  return supabaseFetch(TABLE, {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ email, name, password_hash, password_salt, profile })
  });
}

export async function updateUserProfileRow(email, profile) {
  const db = assertDbConfigured();

  if (db.kind === 'turso') {
    const res = await tursoExecute(
      `UPDATE ${TABLE} SET name = ?, profile = ? WHERE email = ?`,
      [profile.name, JSON.stringify(profile), email]
    );
    if (!res.ok) {
      return { ok: false, status: res.status || 500, data: res.error };
    }
    return {
      ok: true,
      status: 200,
      data: [{ email, name: profile.name, profile }]
    };
  }

  return supabaseFetch(`${TABLE}?email=eq.${encodeURIComponent(email)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ name: profile.name, profile })
  });
}

async function pruneDeletedEmailFromRows(rows, cleanEmail) {
  if (!Array.isArray(rows)) return;
  const patches = rows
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

export async function deleteUserAccount(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return { ok: false, status: 400, data: 'E-mail requis' };
  const db = assertDbConfigured();

  if (db.kind === 'turso') {
    const delRes = await tursoExecute(`DELETE FROM ${TABLE} WHERE email = ?`, [cleanEmail]);
    if (!delRes.ok) {
      return { ok: false, status: delRes.status || 500, data: delRes.error };
    }

    const listRes = await tursoExecute(
      `SELECT name, email, profile FROM ${TABLE} WHERE profile LIKE ?`,
      [`%${cleanEmail}%`]
    );
    if (listRes.ok) {
      await pruneDeletedEmailFromRows(listRes.rows, cleanEmail);
    }
    return { ok: true, status: 200 };
  }

  const delRes = await supabaseFetch(
    `${TABLE}?email=eq.${encodeURIComponent(cleanEmail)}`,
    { method: 'DELETE' }
  );
  if (!delRes.ok) {
    return delRes;
  }

  const listRes = await supabaseFetch(`${TABLE}?select=name,email,profile`);
  if (listRes.ok) {
    await pruneDeletedEmailFromRows(listRes.data, cleanEmail);
  }
  return { ok: true, status: 200 };
}

export async function listVoices() {
  const fallback = DEFAULT_VOICES.map((v) => ({
    id: String(v.id),
    name: v.name,
    voiceId: v.voiceId,
    lang: getVoiceLangCode(v.name)
  }));
  const turso = getTursoConfig();
  if (!turso) return fallback;

  const res = await tursoExecute(`SELECT id, name, voice_id FROM ${VOICES_TABLE} ORDER BY name ASC`);
  if (!res.ok) return fallback;
  if (res.rows.length === 0) {
    const placeholders = DEFAULT_VOICES.map(() => '(?, ?, ?)').join(', ');
    const params = DEFAULT_VOICES.flatMap((v) => [v.id, v.name, v.voiceId]);
    await tursoExecute(
      `INSERT OR IGNORE INTO ${VOICES_TABLE} (id, name, voice_id) VALUES ${placeholders}`,
      params
    );
    return fallback;
  }

  const updates = [];
  const list = res.rows.map((r) => {
    const rawName = String(r.name || 'Voix').trim();
    const formattedName = formatVoiceDisplayName(rawName);
    if (r.id !== undefined && r.id !== null && rawName !== formattedName) {
      updates.push(
        tursoExecute(`UPDATE ${VOICES_TABLE} SET name = ? WHERE id = ?`, [formattedName, r.id]).catch(() => {})
      );
    }
    return {
      id: r.id !== null && r.id !== undefined ? String(r.id) : String(r.voice_id || '0'),
      name: formattedName,
      voiceId: String(r.voice_id || ''),
      lang: getVoiceLangCode(formattedName)
    };
  });

  if (updates.length > 0) {
    await Promise.all(updates);
  }
  return list;
}
