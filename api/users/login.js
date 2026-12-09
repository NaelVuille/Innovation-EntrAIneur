import {
  defaultProfile,
  findUserByEmail,
  normalizeUserProgress,
  toPublicUser,
  updateUserProfileRow,
  verifyPassword
} from '../_store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');

    const existing = await findUserByEmail(cleanEmail);
    if (!existing || !verifyPassword(cleanPass, existing.password_salt, existing.password_hash)) {
      return res.status(401).json({ error: 'E-mail ou mot de passe incorrect.' });
    }

    const merged = {
      ...defaultProfile(existing.name, existing.email),
      ...(existing.profile || {}),
      name: existing.name,
      email: existing.email
    };
    const { profile: normalized, changed } = normalizeUserProgress(merged);
    if (changed) {
      await updateUserProfileRow(cleanEmail, normalized);
    }

    return res.status(200).json({ ok: true, user: toPublicUser({ ...existing, profile: normalized }) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
