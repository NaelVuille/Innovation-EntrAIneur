import {
  fetchUsersByEmails as fetchUsersRowsByEmails,
  findUserByEmail,
  getEffectiveResetWeek,
  getWeekStartDateStr,
  normalizeUserProgress,
  reconcileFriendLists,
  toPublicUser,
  uniqueEmails,
  updateUserProfileRow
} from './_store.js';

function getWeeklyPoints(u, currentWeek) {
  return getEffectiveResetWeek(u) === currentWeek ? u.points || 0 : 0;
}

async function fetchUsersByEmails(emails) {
  const rows = await fetchUsersRowsByEmails(emails);
  if (!Array.isArray(rows)) return [];
  return rows.map(toPublicUser);
}

async function buildFriendsView(me) {
  const currentWeek = getWeekStartDateStr();
  const friendEmails = uniqueEmails(me.friends);
  const incomingEmails = uniqueEmails(me.friendRequestsReceived);
  const outgoingEmails = uniqueEmails(me.friendRequestsSent);

  const related = await fetchUsersByEmails([...friendEmails, ...incomingEmails, ...outgoingEmails]);
  const byEmail = new Map(related.map((u) => [u.email, u]));

  const friends = [
    { name: me.name, email: me.email, points: getWeeklyPoints(me, currentWeek), breaks: me.breaks || 0, isUser: true },
    ...friendEmails
      .map((em) => byEmail.get(em))
      .filter(Boolean)
      .map((u) => ({ name: u.name, email: u.email, points: getWeeklyPoints(u, currentWeek), breaks: u.breaks || 0, isUser: false }))
  ].sort((a, b) => b.points - a.points);

  const incoming = incomingEmails.map((em) => {
    const u = byEmail.get(em);
    return { email: em, name: u ? u.name : em };
  });

  const outgoing = outgoingEmails.map((em) => {
    const u = byEmail.get(em);
    return { email: em, name: u ? u.name : em };
  });

  return { friends, incoming, outgoing };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const email = String(req.query?.email || '').trim().toLowerCase();
      if (!email) return res.status(400).json({ error: 'E-mail requis' });

      const meRow = await findUserByEmail(email);
      if (!meRow) return res.status(404).json({ error: 'Utilisateur introuvable' });

      const { profile: normalizedMe, changed: progChanged } = normalizeUserProgress(toPublicUser(meRow));
      const { profile: cleanedMe, changed } = await reconcileFriendLists(normalizedMe);
      if (changed || progChanged) {
        await updateUserProfileRow(email, { ...(meRow.profile || {}), ...cleanedMe });
      }

      const view = await buildFriendsView(cleanedMe);
      return res.status(200).json({ ok: true, ...view });
    }

    if (req.method === 'POST') {
      const { action, email, targetEmail } = req.body || {};
      const meEmail = String(email || '').trim().toLowerCase();
      const target = String(targetEmail || '').trim().toLowerCase();

      if (!meEmail || !target) {
        return res.status(400).json({ error: 'Adresse e-mail requise.' });
      }
      if (meEmail === target) {
        return res.status(400).json({ error: 'Vous ne pouvez pas vous ajouter vous-même.' });
      }

      const [meRow, targetRow] = await Promise.all([
        findUserByEmail(meEmail),
        findUserByEmail(target)
      ]);

      if (!meRow) return res.status(404).json({ error: 'Compte introuvable.' });
      if (!targetRow) {
        return res.status(404).json({ error: 'Aucun compte trouvé avec cette adresse e-mail.' });
      }

      const me = toPublicUser(meRow);
      const other = toPublicUser(targetRow);

      me.friends = uniqueEmails(me.friends);
      me.friendRequestsSent = uniqueEmails(me.friendRequestsSent);
      me.friendRequestsReceived = uniqueEmails(me.friendRequestsReceived);

      other.friends = uniqueEmails(other.friends);
      other.friendRequestsSent = uniqueEmails(other.friendRequestsSent);
      other.friendRequestsReceived = uniqueEmails(other.friendRequestsReceived);

      let message = '';

      if (action === 'request') {
        if (me.friends.includes(target)) {
          return res.status(400).json({ error: 'Cette personne est déjà dans vos amis.' });
        }
        if (me.friendRequestsSent.includes(target)) {
          return res.status(400).json({ error: 'Demande déjà envoyée à cette personne.' });
        }
        if (me.friendRequestsReceived.includes(target)) {
          // Si l'autre a déjà envoyé une demande, on accepte directement mutuellement
          me.friendRequestsReceived = me.friendRequestsReceived.filter((e) => e !== target);
          other.friendRequestsSent = other.friendRequestsSent.filter((e) => e !== meEmail);
          me.friends.push(target);
          other.friends.push(meEmail);
          message = `${other.name} ajouté(e) à vos amis.`;
        } else {
          me.friendRequestsSent.push(target);
          other.friendRequestsReceived.push(meEmail);
          message = `Demande d’amitié envoyée à ${other.name}.`;
        }
      } else if (action === 'accept') {
        me.friendRequestsReceived = me.friendRequestsReceived.filter((e) => e !== target);
        other.friendRequestsSent = other.friendRequestsSent.filter((e) => e !== meEmail);
        if (!me.friends.includes(target)) me.friends.push(target);
        if (!other.friends.includes(meEmail)) other.friends.push(meEmail);
        message = `${other.name} fait maintenant partie de vos amis.`;
      } else if (action === 'decline') {
        me.friendRequestsReceived = me.friendRequestsReceived.filter((e) => e !== target);
        other.friendRequestsSent = other.friendRequestsSent.filter((e) => e !== meEmail);
        message = 'Demande refusée.';
      } else if (action === 'remove') {
        me.friends = me.friends.filter((e) => e !== target);
        other.friends = other.friends.filter((e) => e !== meEmail);
        message = 'Ami retiré de votre liste.';
      } else {
        return res.status(400).json({ error: 'Action invalide.' });
      }

      await Promise.all([
        updateUserProfileRow(meEmail, me),
        updateUserProfileRow(target, other)
      ]);

      const view = await buildFriendsView(me);
      return res.status(200).json({ ok: true, message, ...view });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
