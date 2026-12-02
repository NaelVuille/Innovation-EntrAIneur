import { findUserByEmail, supabaseFetch, toPublicUser } from './_store.js';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const emailParam = (req.query?.email || '').trim().toLowerCase();
      if (emailParam) {
        const row = await findUserByEmail(emailParam);
        if (!row) return res.status(404).json({ error: 'Utilisateur introuvable' });
        return res.status(200).json({ ok: true, user: toPublicUser(row) });
      }

      const { ok, data, status } = await supabaseFetch('cadence_users?select=name,email,profile');
      if (!ok) return res.status(status).json({ error: data });
      const users = Array.isArray(data) ? data.map(toPublicUser) : [];
      return res.status(200).json({ ok: true, users });
    }

    if (req.method === 'PUT') {
      const payload = req.body || {};
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email) return res.status(400).json({ error: 'E-mail requis' });

      const existing = await findUserByEmail(email);
      if (!existing) return res.status(404).json({ error: 'Utilisateur introuvable' });

      const nextName = payload.name ? String(payload.name) : existing.name;
      const mergedProfile = {
        ...toPublicUser(existing),
        ...payload,
        name: nextName,
        email
      };

      const { ok, data, status } = await supabaseFetch(
        `cadence_users?email=eq.${encodeURIComponent(email)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ name: nextName, profile: mergedProfile })
        }
      );

      if (!ok) return res.status(status).json({ error: data });
      const updated = Array.isArray(data) && data[0] ? toPublicUser(data[0]) : mergedProfile;
      return res.status(200).json({ ok: true, user: updated });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
