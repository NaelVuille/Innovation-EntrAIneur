import {
  createUserRow,
  defaultProfile,
  findUserByEmail,
  hashPassword,
  listVoices,
  normalizeLanguageCode,
  pickDefaultVoiceIdForLanguage,
  toPublicUser,
  validatePasswordStrength
} from '../_store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { name, email, password, language } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const cleanName = String(name || '').trim() || 'Utilisateur';
    const cleanLang = normalizeLanguageCode(language);

    if (!cleanEmail) {
      return res.status(400).json({ error: 'Adresse e-mail requise.' });
    }

    const pwdError = validatePasswordStrength(cleanPass, cleanEmail);
    if (pwdError) {
      return res.status(400).json({ error: pwdError });
    }

    const existing = await findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'Un compte existe déjà avec cet e-mail. Connectez-vous.' });
    }

    const { salt, hash } = hashPassword(cleanPass);
    const profile = defaultProfile(cleanName, cleanEmail);
    profile.language = cleanLang;
    let voices = [];
    try {
      voices = await listVoices();
    } catch {
      voices = [];
    }
    profile.voiceId = pickDefaultVoiceIdForLanguage(voices, cleanLang);

    const { ok, data, status } = await createUserRow({
      email: cleanEmail,
      name: cleanName,
      password_hash: hash,
      password_salt: salt,
      profile
    });

    if (!ok) return res.status(status).json({ error: data });
    const created = Array.isArray(data) && data[0] ? toPublicUser(data[0]) : profile;
    return res.status(201).json({ ok: true, user: created });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
