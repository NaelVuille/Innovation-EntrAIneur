(async () => {
  'use strict';

  const core = window.CadenceCore;
  const user = await core.getSessionUser();

  if (!user) {
    window.location.replace('./index.html');
    return;
  }

  if (core.hasAssignedEstimation(user)) {
    window.location.replace('./index.html');
    return;
  }

  const i18n = window.CadenceI18n;
  const userLang = core.normalizeLanguageCode(user.language);
  if (i18n) {
    i18n.setLanguage(userLang);
    i18n.applyPageTranslations();
  }

  const displayName = user.name || user.email || '…';
  const headingEl = document.getElementById('estimationHeading');
  if (headingEl && i18n) {
    headingEl.textContent = i18n.t('est.heading', { name: displayName });
  } else {
    document.getElementById('estimationUserName').textContent = user.name || 'à vous';
  }
  document.getElementById('estimationHeaderMeta').textContent = `${user.name || user.email}`;

  document.getElementById('btnSwitchAccount').addEventListener('click', () => {
    core.clearSession();
    window.location.href = './index.html';
  });

  core.renderAssessmentForm(
    document.getElementById('estimationPageForm'),
    user.assessmentAnswers,
    i18n ? i18n.t('est.submit') : 'Enregistrer et commencer mes pauses',
    async (answers) => {
      user.assessmentAnswers = answers;
      user.physicalLevel = core.computePhysicalLevel(answers);
      user.assessmentCompleted = true;
      await core.persistUser(user);
      window.location.href = './index.html';
    }
  );
})();
