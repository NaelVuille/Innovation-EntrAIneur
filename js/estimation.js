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

  document.getElementById('estimationUserName').textContent = user.name || 'à vous';
  document.getElementById('estimationHeaderMeta').textContent = `Profil de ${user.name || user.email}`;

  document.getElementById('btnSwitchAccount').addEventListener('click', () => {
    core.clearSession();
    window.location.href = './index.html';
  });

  core.renderAssessmentForm(
    document.getElementById('estimationPageForm'),
    user.assessmentAnswers,
    'Enregistrer et commencer mes pauses',
    async (answers) => {
      user.assessmentAnswers = answers;
      user.physicalLevel = core.computePhysicalLevel(answers);
      user.assessmentCompleted = true;
      await core.persistUser(user);
      window.location.href = './index.html';
    }
  );
})();
