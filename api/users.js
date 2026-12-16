import {
  defaultProfile,
  deleteUserAccount,
  findUserByEmail,
  getExerciseVariantServer,
  normalizeLanguageCode,
  normalizeUserProgress,
  reconcileFriendLists,
  toPublicUser,
  updateUserProfileRow
} from './_store.js';

function mergeRawProfile(row) {
  return {
    ...defaultProfile(row.name, row.email),
    ...(row.profile || {}),
    name: row.name,
    email: row.email
  };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const emailParam = (req.query?.email || '').trim().toLowerCase();
      if (!emailParam) {
        return res.status(400).json({ error: 'E-mail requis' });
      }
      const row = await findUserByEmail(emailParam);
      if (req.query?.check === '1') {
        return res.status(200).json({ ok: true, exists: Boolean(row) });
      }
      if (!row) return res.status(404).json({ error: 'Utilisateur introuvable' });

      const { profile: raw, changed: progChanged } = normalizeUserProgress(mergeRawProfile(row));
      const { profile: cleaned, changed } = await reconcileFriendLists(raw);
      if (changed || progChanged) {
        await updateUserProfileRow(emailParam, cleaned);
      }

      return res.status(200).json({ ok: true, user: toPublicUser({ ...row, profile: cleaned }) });
    }

    if (req.method === 'POST') {
      const { action, email, exerciseId } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const exId = String(exerciseId || '').trim();
      if (!cleanEmail || !exId) {
        return res.status(400).json({ error: 'E-mail et exercice requis.' });
      }

      const existing = await findUserByEmail(cleanEmail);
      if (!existing) return res.status(404).json({ error: 'Utilisateur introuvable' });

      let { profile: raw } = normalizeUserProgress(mergeRawProfile(existing));
      const variant = getExerciseVariantServer(exId, raw.physicalLevel);
      if (!variant) {
        return res.status(400).json({ error: 'Exercice inconnu.' });
      }

      if (action === 'startExercise') {
        raw.activeExerciseSession = { exerciseId: exId, startedAt: Date.now() };
        const { profile: cleaned } = await reconcileFriendLists(raw);
        const { ok, data, status } = await updateUserProfileRow(cleanEmail, cleaned);
        if (!ok) return res.status(status).json({ error: data });
        const row = Array.isArray(data) && data[0] ? data[0] : { ...existing, profile: cleaned };
        return res.status(200).json({ ok: true, user: toPublicUser(row) });
      }

      if (action === 'completeExercise') {
        const session = raw.activeExerciseSession;
        if (!session || session.exerciseId !== exId || !session.startedAt) {
          return res.status(400).json({ error: 'Démarrez le chronomètre de cet exercice avant de valider.' });
        }

        const minRequiredSec = Math.max(10, Math.ceil(variant.durationSec * 0.75));
        const elapsedMs = Date.now() - Number(session.startedAt);
        if (elapsedMs < (minRequiredSec - 2) * 1000) {
          const waitLeft = Math.max(1, Math.ceil(minRequiredSec - elapsedMs / 1000));
          return res.status(400).json({
            error: `Trop rapide : attendez encore ${waitLeft} s avant de valider cet exercice.`
          });
        }

        if (raw.lastExerciseCompletedAt && Date.now() - Number(raw.lastExerciseCompletedAt) < 10000) {
          return res.status(429).json({ error: 'Validation trop rapprochée.' });
        }

        const completedIds = Array.isArray(raw.completedTodayIds) ? [...raw.completedTodayIds] : [];
        const alreadyCompleted = completedIds.includes(exId);
        const prevCounts = raw.completedTodayCounts && typeof raw.completedTodayCounts === 'object' ? { ...raw.completedTodayCounts } : {};
        const prevCount = Number(prevCounts[exId] ?? (alreadyCompleted ? 1 : 0));
        prevCounts[exId] = prevCount + 1;
        raw.completedTodayCounts = prevCounts;

        let pointsAdded = 0;

        if (!alreadyCompleted) {
          const activeMinutes = Math.max(1, Math.round(variant.durationSec / 60));
          const zone = variant.zone || 'dos';
          pointsAdded = variant.points;

          raw.points = Number(raw.points || 0) + pointsAdded;
          raw.breaks = Number(raw.breaks || 0) + 1;
          raw.minutes = Number(raw.minutes || 0) + activeMinutes;
          raw.categoryPoints = {
            dos: 0,
            yeux: 0,
            jambes: 0,
            global: 0,
            ...(raw.categoryPoints || {})
          };
          raw.categoryMinutes = {
            dos: 0,
            yeux: 0,
            jambes: 0,
            global: 0,
            ...(raw.categoryMinutes || {})
          };
          raw.categoryPoints[zone] = Number(raw.categoryPoints[zone] || 0) + pointsAdded;
          raw.categoryMinutes[zone] = Number(raw.categoryMinutes[zone] || 0) + activeMinutes;
          completedIds.push(exId);
          raw.completedTodayIds = completedIds;
        }

        raw.activeExerciseSession = null;
        raw.lastExerciseCompletedAt = Date.now();

        const { profile: cleaned } = await reconcileFriendLists(raw);
        const { ok, data, status } = await updateUserProfileRow(cleanEmail, cleaned);
        if (!ok) return res.status(status).json({ error: data });
        const row = Array.isArray(data) && data[0] ? data[0] : { ...existing, profile: cleaned };
        return res.status(200).json({
          ok: true,
          user: toPublicUser(row),
          pointsAdded,
          alreadyCompleted
        });
      }

      return res.status(400).json({ error: 'Action invalide.' });
    }

    if (req.method === 'PUT') {
      const payload = req.body || {};
      const email = String(payload.email || '').trim().toLowerCase();
      if (!email) return res.status(400).json({ error: 'E-mail requis' });

      const existing = await findUserByEmail(email);
      if (!existing) return res.status(404).json({ error: 'Utilisateur introuvable' });

      const { profile: serverProfile } = normalizeUserProgress(mergeRawProfile(existing));
      const nextName = payload.name ? String(payload.name).trim() || existing.name : existing.name;

      // Autorise uniquement la mise à jour des préférences et de l'estimation physique (jamais points/amis directs)
      const nextProfile = {
        ...serverProfile,
        name: nextName,
        email,
        language:
          typeof payload.language === 'string'
            ? normalizeLanguageCode(payload.language)
            : serverProfile.language,
        zone: typeof payload.zone === 'string' ? payload.zone : serverProfile.zone,
        autoCamera:
          typeof payload.autoCamera === 'boolean' ? payload.autoCamera : serverProfile.autoCamera,
        darkMode:
          typeof payload.darkMode === 'boolean' ? payload.darkMode : Boolean(serverProfile.darkMode),
        teasingCoach:
          typeof payload.teasingCoach === 'boolean'
            ? payload.teasingCoach
            : serverProfile.teasingCoach,
        coachStyle: ['default', 'teasing', 'custom'].includes(payload.coachStyle)
          ? payload.coachStyle
          : serverProfile.coachStyle,
        customCoachContext:
          typeof payload.customCoachContext === 'string'
            ? payload.customCoachContext.trim().slice(0, 220)
            : serverProfile.customCoachContext,
        voiceId:
          typeof payload.voiceId === 'string'
            ? payload.voiceId.trim().slice(0, 100)
            : serverProfile.voiceId,
        assessmentCompleted:
          typeof payload.assessmentCompleted === 'boolean'
            ? payload.assessmentCompleted
            : serverProfile.assessmentCompleted,
        assessmentAnswers:
          payload.assessmentAnswers !== undefined
            ? payload.assessmentAnswers
            : serverProfile.assessmentAnswers,
        physicalLevel:
          typeof payload.physicalLevel === 'string'
            ? payload.physicalLevel
            : serverProfile.physicalLevel,
        categoryThresholds:
          payload.categoryThresholds && typeof payload.categoryThresholds === 'object'
            ? {
                dos: Math.max(
                  Number(serverProfile.categoryThresholds?.dos ?? 60),
                  Number(payload.categoryThresholds.dos ?? 60)
                ),
                yeux: Math.max(
                  Number(serverProfile.categoryThresholds?.yeux ?? 60),
                  Number(payload.categoryThresholds.yeux ?? 60)
                ),
                jambes: Math.max(
                  Number(serverProfile.categoryThresholds?.jambes ?? 60),
                  Number(payload.categoryThresholds.jambes ?? 60)
                ),
                global: Math.max(
                  Number(serverProfile.categoryThresholds?.global ?? 60),
                  Number(payload.categoryThresholds.global ?? 60)
                )
              }
            : serverProfile.categoryThresholds
      };

      const { profile: cleaned } = await reconcileFriendLists(nextProfile);
      const { ok, data, status } = await updateUserProfileRow(email, cleaned);
      if (!ok) return res.status(status).json({ error: data });
      const row = Array.isArray(data) && data[0] ? data[0] : { ...existing, profile: cleaned };
      return res.status(200).json({ ok: true, user: toPublicUser(row) });
    }

    if (req.method === 'DELETE') {
      const email = String(req.query?.email || req.body?.email || '').trim().toLowerCase();
      if (!email) return res.status(400).json({ error: 'E-mail requis' });

      const existing = await findUserByEmail(email);
      if (!existing) return res.status(404).json({ error: 'Utilisateur introuvable' });

      const del = await deleteUserAccount(email);
      if (!del.ok) return res.status(del.status || 500).json({ error: del.data || 'Erreur suppression' });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
