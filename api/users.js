import { findUserByEmail, toPublicUser, updateUserProfileRow } from './_store.js';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const emailParam = (req.query?.email || '').trim().toLowerCase();
      if (!emailParam) {
        return res.status(400).json({ error: 'E-mail requis' });
      }
      const row = await findUserByEmail(emailParam);
      if (!row) return res.status(404).json({ error: 'Utilisateur introuvable' });
      return res.status(200).json({ ok: true, user: toPublicUser(row) });
    }

    if (req.method === 'PUT') {
      const payload = req.body || {};
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email) return res.status(400).json({ error: 'E-mail requis' });

      const existing = await findUserByEmail(email);
      if (!existing) return res.status(404).json({ error: 'Utilisateur introuvable' });

      const currentProfile = toPublicUser(existing);
      const nextName = payload.name ? String(payload.name) : existing.name;
      const mergedProfile = {
        ...currentProfile,
        ...payload,
        name: nextName,
        email,
        friends: currentProfile.friends,
        friendRequestsSent: currentProfile.friendRequestsSent,
        friendRequestsReceived: currentProfile.friendRequestsReceived
      };

      const { ok, data, status } = await updateUserProfileRow(email, mergedProfile);
      if (!ok) return res.status(status).json({ error: data });
      const updated = Array.isArray(data) && data[0] ? toPublicUser(data[0]) : mergedProfile;
      return res.status(200).json({ ok: true, user: updated });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
