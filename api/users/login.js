import { findUserByEmail, toPublicUser, verifyPassword } from '../_store.js';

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

    return res.status(200).json({ ok: true, user: toPublicUser(existing) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
