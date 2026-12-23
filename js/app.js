(() => {
  'use strict';

  const core = window.CadenceCore;
  const i18n = window.CadenceI18n;
  const LEVEL_PROFILES = core.LEVEL_PROFILES;
  const EXERCISES = window.CADENCE_EXERCISES;

  const tr = (key, vars) => (i18n ? i18n.t(key, vars) : key);

  function getLocalizedLevelProfile(levelKey) {
    const base = LEVEL_PROFILES[levelKey] || LEVEL_PROFILES.modere;
    return i18n ? i18n.getLevelProfile(levelKey, base) : base;
  }

  function updateTodayDateLabel() {
    const lang = i18n ? i18n.getLanguage() : 'fr';
    const bcp = window.CadenceAI?.parseVoiceLanguage?.(`(${lang})`)?.bcp47 || lang;
    const fmt = new Intl.DateTimeFormat(bcp, {
      weekday: 'short',
      day: '2-digit',
      month: 'short'
    }).format(new Date());
    const el = $('#todayDateLabel');
    if (el) el.textContent = fmt.toUpperCase();
  }

  let authMode = 'email';
  let currentUser = null;

  const TIMER_STORAGE_PREFIX = 'cadence_timers_v1_';
  const SIT_TOTAL_SEC = 45 * 60;
  let sitInterval = null;
  let sitRemainingSec = SIT_TOTAL_SEC;
  let sitRunning = false;
  let sitEndAt = null;

  let activeExercise = null;
  let exInterval = null;
  let exRemainingSec = 120;
  let exTotalSec = 120;
  let exElapsedSec = 0;
  let exRunning = false;
  let exEndAt = null;
  let exCompletedInSession = false;
  let activeViewId = 'view-today';
  let timersReady = false;
  let aiCheckInFlight = false;
  let struggleCountInExercise = 0;
  let downgradeDismissedInExercise = false;
  let lastSpokenFeedbackNorm = '';
  let voiceEnabled = true;
  let availableVoices = [];
  let voicesLoadPromise = null;

  let cameraStream = null;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function updateGauge(fillEl, remaining, total) {
    if (!fillEl || total <= 0) return;
    const pct = Math.max(0, Math.min(100, (remaining / total) * 100));
    fillEl.style.width = `${pct}%`;
  }

  function formatMMSS(totalSec) {
    const clamped = Math.max(0, Math.floor(totalSec));
    const m = String(Math.floor(clamped / 60)).padStart(2, '0');
    const s = String(clamped % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function playChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(528, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    } catch {
      // Audio bloqué
    }
  }

  function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }

  function showSystemNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = {
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'entraineur-timer',
      renotify: true
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => {
          if (reg && typeof reg.showNotification === 'function') {
            return reg.showNotification(title, opts);
          }
          new Notification(title, opts);
        })
        .catch(() => {
          try {
            new Notification(title, opts);
          } catch {
            // Ignoré
          }
        });
      return;
    }
    try {
      new Notification(title, opts);
    } catch {
      // Ignoré
    }
  }

  function notifyUser(title, body, onlyWhenInactive = true) {
    playChime();
    if ('vibrate' in navigator) {
      navigator.vibrate([120, 80, 120]);
    }
    const isInactive = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus());
    if (!onlyWhenInactive || isInactive) {
      showSystemNotification(title, body);
    }
  }

  // =========================================================================
  // AUTHENTIFICATION & REDIRECTION VERS estimation.html
  // =========================================================================
  function updatePasswordRulesUI() {
    const box = $('#passwordRulesBox');
    if (!box) return;
    const isReg = authMode === 'register';
    box.hidden = !isReg;
    if (!isReg) return;

    const { rules } = core.validatePassword($('#authPassword').value, $('#authEmail').value);
    Object.entries(rules).forEach(([key, met]) => {
      const li = box.querySelector(`[data-rule="${key}"]`);
      if (li) li.classList.toggle('is-met', met);
    });
  }

  function setPasswordVisibility(visible) {
    const pwdInput = $('#authPassword');
    const eyeBtn = $('#btnTogglePasswordView');
    if (!pwdInput || !eyeBtn) return;
    pwdInput.type = visible ? 'text' : 'password';
    eyeBtn.setAttribute('aria-pressed', String(visible));
    eyeBtn.setAttribute('aria-label', visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
  }

  function setAuthMode(mode) {
    authMode = mode;
    const isEmail = mode === 'email';
    const isLogin = mode === 'login';
    const isReg = mode === 'register';

    setPasswordVisibility(false);

    $('#emailFieldGroup').hidden = !isEmail;
    $('#authEmail').required = isEmail;
    $('#authChosenEmailBar').hidden = isEmail;
    if (!isEmail) {
      $('#authChosenEmailText').textContent = $('#authEmail').value.trim().toLowerCase();
    }

    $('#registerNameField').hidden = !isReg;
    $('#authName').required = isReg;
    const regLangField = $('#registerLanguageField');
    if (regLangField) regLangField.hidden = !isReg;
    if (isEmail && $('#authLanguage')) $('#authLanguage').value = 'fr';

    $('#passwordFieldGroup').hidden = isEmail;
    const pwdInput = $('#authPassword');
    pwdInput.required = isLogin || isReg;
    pwdInput.minLength = isReg ? 8 : 1;
    pwdInput.placeholder = isReg ? tr('auth.pwdCreatePlaceholder') : tr('auth.pwdPlaceholder');
    pwdInput.autocomplete = isReg ? 'new-password' : 'current-password';
    $('#authPasswordLabel').textContent = isReg ? tr('auth.pwdCreateLabel') : tr('auth.pwdLabel');

    if (isEmail) {
      $('#authStepLabel').textContent = tr('auth.stepEmailLabel');
      $('#authStepTitle').textContent = tr('auth.stepEmailTitle');
      $('#btnAuthSubmitText').textContent = tr('auth.next');
      pwdInput.value = '';
    } else if (isLogin) {
      $('#authStepLabel').textContent = tr('auth.stepLoginLabel');
      $('#authStepTitle').textContent = tr('auth.stepLoginTitle');
      $('#btnAuthSubmitText').textContent = tr('auth.loginBtn');
    } else {
      $('#authStepLabel').textContent = tr('auth.stepRegLabel');
      $('#authStepTitle').textContent = tr('auth.stepRegTitle');
      $('#btnAuthSubmitText').textContent = tr('auth.registerBtn');
    }

    $('#authError').hidden = true;
    updatePasswordRulesUI();
  }

  function showAuthScreen() {
    $('#authScreen').hidden = false;
    $('#mainAppContainer').hidden = true;
  }

  function getTimerStorageKey() {
    return currentUser?.email ? `${TIMER_STORAGE_PREFIX}${currentUser.email}` : null;
  }

  function saveTimerState() {
    if (!timersReady) return;
    const key = getTimerStorageKey();
    if (!key) return;
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          activeViewId,
          sitRunning,
          sitRemainingSec,
          sitEndAt,
          exId: activeExercise ? activeExercise.id : null,
          exRunning,
          exRemainingSec,
          exTotalSec,
          exElapsedSec,
          exCompletedInSession,
          exEndAt
        })
      );
    } catch {
      // Stockage indisponible
    }
  }

  function getActiveVoiceName() {
    const targetId = String(currentUser?.voiceId || '');
    const found = availableVoices.find((v) => String(v.voiceId || '') === targetId);
    if (found?.name) return found.name;
    const sel = $('#selectCoachVoice');
    if (sel && sel.selectedIndex >= 0) {
      const opt = sel.options[sel.selectedIndex];
      return opt?.dataset?.voiceName || opt?.textContent || '';
    }
    return '';
  }

  function renderVoiceSelector() {
    const voiceSel = $('#selectCoachVoice');
    if (!voiceSel || !availableVoices.length) return;
    const userLang = core.normalizeLanguageCode(currentUser?.language);
    const groupsMap = new Map();
    availableVoices.forEach((v) => {
      const langCode = core.getVoiceLangCode(v.name);
      if (!groupsMap.has(langCode)) groupsMap.set(langCode, []);
      groupsMap.get(langCode).push(v);
    });

    const baseOrder = i18n?.LANG_ORDER || ['fr', 'en', 'ja', 'de', 'es', 'it', 'pt', 'ko', 'zh', 'ar'];
    const langCodes = [...groupsMap.keys()].sort((a, b) => {
      if (a === userLang && b !== userLang) return -1;
      if (b === userLang && a !== userLang) return 1;
      const ia = baseOrder.indexOf(a);
      const ib = baseOrder.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

    const stripLangTag = (name) => String(name || '').replace(/\s*\(\s*[a-z]{2}\s*\)\s*$/i, '').trim() || String(name || 'Voix');
    const renderOpts = (list) =>
      [...list]
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        .map((v) => {
          const fullName = v.name || 'Voix (Fr)';
          const cleanLabel = stripLangTag(fullName);
          return `<option value="${esc(v.voiceId || '')}" data-voice-name="${esc(fullName)}">${esc(cleanLabel)}</option>`;
        })
        .join('');

    if (langCodes.length > 1) {
      voiceSel.innerHTML = langCodes
        .map((code) => {
          const langLabel = i18n ? i18n.getLangDisplayName(code) : code.toUpperCase();
          return `<optgroup label="${esc(langLabel)}">${renderOpts(groupsMap.get(code))}</optgroup>`;
        })
        .join('');
    } else {
      voiceSel.innerHTML = renderOpts(availableVoices);
    }

    const desiredId = String(currentUser?.voiceId || '');
    const allOpts = Array.from(voiceSel.options);
    if (desiredId && allOpts.some((o) => o.value === desiredId)) {
      voiceSel.value = desiredId;
    } else {
      const jaouedOpt = allOpts.find((o) => /^jaoued\b/i.test(o.textContent || ''));
      voiceSel.value = jaouedOpt ? jaouedOpt.value : allOpts[0]?.value || '';
    }
  }

  async function loadAvailableVoices() {
    if (!voicesLoadPromise) {
      voicesLoadPromise = core.fetchVoices()
        .then((voices) => {
          if (Array.isArray(voices) && voices.length) {
            availableVoices = voices;
          }
          renderVoiceSelector();
          return availableVoices;
        })
        .finally(() => {
          voicesLoadPromise = null;
        });
    }
    return voicesLoadPromise;
  }

  async function resolveActiveVoiceName() {
    if (availableVoices.length === 0) {
      await loadAvailableVoices();
    }
    return getActiveVoiceName();
  }

  function enterMainApp() {
    $('#authScreen').hidden = true;
    $('#mainAppContainer').hidden = false;

    if (core.normalizeUserProgress(currentUser)) {
      core.persistUser(currentUser);
    }

    if (i18n) {
      i18n.setLanguage(core.normalizeLanguageCode(currentUser.language));
      i18n.applyPageTranslations();
    }
    updateTodayDateLabel();
    loadAvailableVoices();

    timersReady = false;
    syncUserInterface();
    const restored = restoreTimerState();
    timersReady = true;
    if (!restored) {
      switchView('view-today');
    } else {
      saveTimerState();
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const email = $('#authEmail').value.trim().toLowerCase();
    const password = $('#authPassword').value;
    const name = $('#authName').value.trim();
    const errorEl = $('#authError');
    const submitBtn = $('#btnAuthSubmit');
    errorEl.hidden = true;

    if (authMode === 'email') {
      if (!email || !email.includes('@')) {
        errorEl.textContent = 'Veuillez entrer une adresse e-mail valide.';
        errorEl.hidden = false;
        return;
      }
      submitBtn.disabled = true;
      $('#btnAuthSubmitText').textContent = 'Vérification…';
      const check = await core.checkEmailExists(email);
      submitBtn.disabled = false;

      if (!check.ok) {
        $('#btnAuthSubmitText').textContent = 'Suivant';
        errorEl.textContent = check.error || 'Vérification impossible.';
        errorEl.hidden = false;
        return;
      }

      if (check.exists) {
        setAuthMode('login');
        $('#authPassword').focus();
      } else {
        setAuthMode('register');
        $('#authName').focus();
      }
      return;
    }

    if (authMode === 'register') {
      const language = $('#authLanguage')?.value || 'fr';
      const res = await core.registerUser({ name: name || 'Utilisateur', email, password, language });
      if (!res.ok) {
        errorEl.textContent = res.error;
        errorEl.hidden = false;
        return;
      }
      currentUser = res.user;
      window.location.href = './estimation.html';
      return;
    }

    const res = await core.loginUser({ email, password });
    if (!res.ok) {
      errorEl.textContent = res.error;
      errorEl.hidden = false;
      return;
    }

    currentUser = res.user;
    if (!core.hasAssignedEstimation(currentUser)) {
      window.location.href = './estimation.html';
      return;
    }

    enterMainApp();
  }

  function logout() {
    clearInterval(sitInterval);
    clearInterval(exInterval);
    sitRunning = false;
    sitEndAt = null;
    sitRemainingSec = SIT_TOTAL_SEC;
    exRunning = false;
    exEndAt = null;
    timersReady = false;
    activeViewId = 'view-today';
    stopCamera();
    core.clearSession();
    currentUser = null;
    $('#authForm').reset();
    setAuthMode('email');
    showAuthScreen();
  }

  // =========================================================================
  // EXERCICES EN COLONNES, COMPTEUR HARDWARE & SÉANCE
  // =========================================================================
  function getUserVariant(ex) {
    const lvl = currentUser?.physicalLevel || 'modere';
    return ex.variants[lvl] || ex.variants.modere;
  }

  function switchView(viewId) {
    activeViewId = viewId;
    if (viewId === 'view-coach') {
      if (exCompletedInSession) {
        selectNextExercise();
      }
      if (currentUser?.autoCamera && !cameraStream) {
        startCamera();
      }
    }
    if (viewId === 'view-social' && currentUser) {
      core.fetchFriends(currentUser.email).then(renderFriendsView);
    }
    $$('.view-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.id === viewId);
    });
    const navMatchId = viewId === 'view-coach' ? 'view-today' : viewId;
    $$('[data-nav-target]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.navTarget === navMatchId));
    });
    saveTimerState();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function selectNextExercise() {
    const ordered = getSortedExercises();
    const uncompleted = ordered.find(
      (e) => e.id !== activeExercise?.id && !currentUser.completedTodayIds.includes(e.id)
    );
    if (uncompleted) {
      selectExercise(uncompleted);
      return;
    }
    const idx = ordered.findIndex((e) => e.id === activeExercise?.id);
    const next = ordered[(idx + 1) % ordered.length];
    selectExercise(next);
  }

  function updateSitDisplay() {
    $('#sitTimerDisplay').textContent = formatMMSS(sitRemainingSec);
    updateGauge($('#sitGaugeFill'), sitRemainingSec, SIT_TOTAL_SEC);
    $('#sitTimerStatus').textContent = sitRunning ? tr('today.cycleRunning') : tr('today.every45');
    $('#btnToggleSitTimer').querySelector('span').textContent = sitRunning
      ? tr('today.pauseReminder')
      : tr('today.enableReminder');
  }

  function recommendExerciseAfterTimer() {
    const priorityZone = core.getPriorityZone(currentUser);
    const pool = EXERCISES.filter((ex) => ex.zone === priorityZone);
    const recommended =
      pool.find((ex) => !currentUser.completedTodayIds.includes(ex.id)) ||
      pool[0] ||
      EXERCISES[0];

    const profile = LEVEL_PROFILES[currentUser.physicalLevel] || LEVEL_PROFILES.modere;
    const zoneLabel = core.CATEGORY_META[priorityZone]?.label || 'Posture';
    const variant = getUserVariant(recommended);

    selectExercise(recommended);
    switchView('view-coach');

    notifyUser(
      `EntrAIneur — Pause recommandée (${zoneLabel})`,
      `${variant.title} (${variant.durationLabel}) adapté à votre ${profile.title.toLowerCase()}.`
    );

    $('#aiFeedbackText').textContent =
      `Fin des 45 min — Exercice recommandé selon votre état physique (${profile.title} · priorité ${zoneLabel}) : « ${variant.title} » (${variant.durationLabel}).`;
  }

  function tickSitTimer() {
    if (!sitRunning || !sitEndAt) return;
    const nextRem = Math.max(0, Math.ceil((sitEndAt - Date.now()) / 1000));
    if (nextRem > 0 && nextRem === sitRemainingSec) return;
    sitRemainingSec = nextRem;
    if (sitRemainingSec <= 0) {
      clearInterval(sitInterval);
      sitRunning = false;
      sitEndAt = null;
      sitRemainingSec = SIT_TOTAL_SEC;
      saveTimerState();
      recommendExerciseAfterTimer();
    }
    updateSitDisplay();
  }

  function startSitInterval() {
    clearInterval(sitInterval);
    sitInterval = setInterval(tickSitTimer, 500);
  }

  function toggleSitTimer() {
    if (sitRunning) {
      clearInterval(sitInterval);
      sitRemainingSec = sitEndAt
        ? Math.max(0, Math.ceil((sitEndAt - Date.now()) / 1000))
        : sitRemainingSec;
      sitRunning = false;
      sitEndAt = null;
      updateSitDisplay();
      saveTimerState();
      return;
    }

    requestNotificationPermission();

    sitRunning = true;
    sitEndAt = Date.now() + sitRemainingSec * 1000;
    updateSitDisplay();
    saveTimerState();
    startSitInterval();
  }

  function getSortedExercises() {
    const zone = currentUser?.zone || 'dos';
    return EXERCISES.filter((ex) => ex.zone === zone);
  }

  function renderExercises() {
    const lvlKey = currentUser.physicalLevel || 'modere';
    const profile = getLocalizedLevelProfile(lvlKey);
    const ordered = getSortedExercises().slice(0, 4);

    if (i18n && i18n.getLanguage() !== 'fr') {
      i18n.prefetchZoneExercises(ordered, lvlKey, () => {
        if (currentUser) {
          renderExercises();
          if (activeExercise && activeViewId === 'view-coach') {
            const loc = i18n.getLocalizedExerciseVariant(activeExercise, lvlKey, getUserVariant(activeExercise));
            $('#activeExZone').textContent = `${loc.zoneLabel} · ${loc.durationLabel}`;
            $('#activeExTitle').textContent = loc.title;
            $('#activeExInstructions').textContent = loc.instructions;
          }
        }
      });
    }

    $('#exerciseList').innerHTML = ordered
      .map((ex) => {
        const baseVar = getUserVariant(ex);
        const variant = i18n
          ? i18n.getLocalizedExerciseVariant(ex, lvlKey, baseVar)
          : { ...baseVar, zoneLabel: ex.zoneLabel };
        const count = Number(
          currentUser.completedTodayCounts?.[ex.id] ??
          (currentUser.completedTodayIds.includes(ex.id) ? 1 : 0)
        );
        return `
          <article class="exercise-row js-launch-ex" data-ex-id="${ex.id}" role="button" tabindex="0">
            <div>
              <div class="ex-top-meta">
                <span class="ex-duration tabular">${esc(variant.zoneLabel)} · ${variant.durationLabel}</span>
                <div style="display:flex; gap: 0.4rem; align-items:center;">
                  <span class="badge-level">${esc(profile.difficultyTag)}</span>
                  ${count > 0 ? `<span class="badge-done">${esc(tr('ex.doneCount', { count }))}</span>` : ''}
                </div>
              </div>
              <div class="ex-title">${esc(variant.title)}</div>
              <p class="ex-sub">${esc(variant.instructions)}</p>
            </div>
            <div class="ex-bottom-row">
              <span class="muted tabular">${esc(tr('ex.pts', { pts: variant.points }))}</span>
              <span class="ex-action-btn">${esc(count > 0 ? tr('ex.redo') : tr('ex.start'))}</span>
            </div>
          </article>
        `;
      })
      .join('');

    $$('.js-launch-ex').forEach((row) => {
      const launch = () => {
        const found = EXERCISES.find((e) => e.id === row.dataset.exId);
        if (found) {
          selectExercise(found);
          switchView('view-coach');
        }
      };
      row.addEventListener('click', launch);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          launch();
        }
      });
    });
  }

  function updateLiveCheckLabel() {
    const el = $('#liveCheckStatus');
    if (!el) return;
    if (exCompletedInSession) {
      el.textContent = tr('session.liveDone');
      return;
    }
    if (!cameraStream) {
      el.textContent = tr('session.liveOff');
      return;
    }
    if (!exRunning) {
      el.textContent = tr('session.liveReady');
      return;
    }
    const nextIn = 5 - (exElapsedSec % 5);
    el.textContent = aiCheckInFlight ? tr('session.liveAnalyzing') : tr('session.liveNext', { s: nextIn });
  }

  function getMinCompleteSec() {
    return Math.max(10, Math.ceil(exTotalSec * 0.75));
  }

  function updateCompleteButtonState() {
    const btn = $('#btnCompleteExercise');
    if (!btn || exCompletedInSession) return;
    const minSec = getMinCompleteSec();
    const ready = exElapsedSec >= minSec;
    btn.disabled = !ready;
    const alreadyDone = Boolean(
      activeExercise &&
      Array.isArray(currentUser?.completedTodayIds) &&
      currentUser.completedTodayIds.includes(activeExercise.id)
    );
    if (!ready) {
      const waitLeft = Math.max(1, minSec - exElapsedSec);
      btn.querySelector('span').textContent = tr('session.waitLeft', { s: waitLeft });
    } else {
      btn.querySelector('span').textContent = alreadyDone ? tr('session.redoZero') : tr('session.done');
    }
  }

  function selectExercise(ex) {
    clearInterval(exInterval);
    window.CadenceAI.stopSpeaking();
    exRunning = false;
    exEndAt = null;
    exCompletedInSession = false;
    exElapsedSec = 0;
    aiCheckInFlight = false;
    struggleCountInExercise = 0;
    downgradeDismissedInExercise = false;
    lastSpokenFeedbackNorm = '';
    const downBanner = $('#coachDowngradeBanner');
    if (downBanner) {
      downBanner.hidden = true;
      downBanner.innerHTML = '';
    }
    activeExercise = ex;
    const lvlKey = currentUser?.physicalLevel || 'modere';
    const baseVar = getUserVariant(ex);
    const variant = i18n
      ? i18n.getLocalizedExerciseVariant(ex, lvlKey, baseVar)
      : { ...baseVar, zoneLabel: ex.zoneLabel };
    exRemainingSec = variant.durationSec;
    exTotalSec = variant.durationSec;

    $('#activeExZone').textContent = `${variant.zoneLabel} · ${variant.durationLabel}`;
    $('#activeExTitle').textContent = variant.title;
    $('#activeExInstructions').textContent = variant.instructions;
    $('#exTimerDisplay').textContent = formatMMSS(exRemainingSec);
    updateGauge($('#exGaugeFill'), exRemainingSec, exTotalSec);

    $('#btnStartExercise').disabled = false;
    $('#btnStartExText').textContent = tr('session.start');
    updateCompleteButtonState();
    $('#aiFeedbackText').textContent = tr('session.defaultHint');
    updateLiveCheckLabel();
    saveTimerState();
  }

  let lastCheckBucket = 0;

  function tickExTimer() {
    if (!exRunning || !exEndAt) return;
    const nextRem = Math.max(0, Math.ceil((exEndAt - Date.now()) / 1000));
    if (nextRem > 0 && nextRem === exRemainingSec) return;

    exRemainingSec = nextRem;
    exElapsedSec = Math.max(0, exTotalSec - exRemainingSec);
    $('#exTimerDisplay').textContent = formatMMSS(exRemainingSec);
    updateGauge($('#exGaugeFill'), exRemainingSec, exTotalSec);
    updateLiveCheckLabel();
    updateCompleteButtonState();

    if (exRemainingSec <= 0) {
      clearInterval(exInterval);
      exRunning = false;
      exEndAt = null;
      completeActiveExercise();
      return;
    }

    const bucket = Math.floor(exElapsedSec / 5);
    if (cameraStream && bucket > 0 && bucket !== lastCheckBucket && !aiCheckInFlight) {
      lastCheckBucket = bucket;
      handleAnalyzePosture(true);
    }
  }

  function startExInterval() {
    clearInterval(exInterval);
    lastCheckBucket = Math.floor(exElapsedSec / 5);
    exInterval = setInterval(tickExTimer, 500);
  }

  function markExerciseCompletedUI() {
    exCompletedInSession = true;
    clearInterval(exInterval);
    exRunning = false;
    exEndAt = null;
    exRemainingSec = 0;
    $('#exTimerDisplay').textContent = '00:00';
    updateGauge($('#exGaugeFill'), 0, exTotalSec);
    $('#btnStartExercise').disabled = true;
    $('#btnCompleteExercise').disabled = true;
    $('#btnStartExText').textContent = 'Temps écoulé';
    $('#btnCompleteExercise').querySelector('span').textContent = 'Séance validée';
    updateLiveCheckLabel();
  }

  function restoreTimerState() {
    const key = getTimerStorageKey();
    if (!key) return false;
    let saved = null;
    try {
      const raw = localStorage.getItem(key);
      saved = raw ? JSON.parse(raw) : null;
    } catch {
      saved = null;
    }
    if (!saved || typeof saved !== 'object') return false;

    const now = Date.now();
    let sitTriggeredCoach = false;

    if (saved.sitRunning && saved.sitEndAt) {
      const remSit = Math.max(0, Math.ceil((saved.sitEndAt - now) / 1000));
      if (remSit > 0) {
        sitRemainingSec = remSit;
        sitEndAt = saved.sitEndAt;
        sitRunning = true;
        updateSitDisplay();
        startSitInterval();
      } else {
        sitRemainingSec = SIT_TOTAL_SEC;
        sitRunning = false;
        sitEndAt = null;
        recommendExerciseAfterTimer();
        updateSitDisplay();
        sitTriggeredCoach = true;
      }
    } else if (typeof saved.sitRemainingSec === 'number' && saved.sitRemainingSec > 0 && saved.sitRemainingSec < SIT_TOTAL_SEC) {
      sitRemainingSec = saved.sitRemainingSec;
      sitRunning = false;
      sitEndAt = null;
      updateSitDisplay();
    }

    if (!sitTriggeredCoach && saved.exId) {
      const foundEx = EXERCISES.find((e) => e.id === saved.exId);
      if (foundEx) {
        selectExercise(foundEx);
        const variant = getUserVariant(foundEx);
        if (saved.exTotalSec === variant.durationSec) {
          if (saved.exCompletedInSession) {
            markExerciseCompletedUI();
          } else if (saved.exRunning && saved.exEndAt) {
            const remEx = Math.max(0, Math.ceil((saved.exEndAt - now) / 1000));
            exTotalSec = variant.durationSec;
            exRemainingSec = remEx;
            exElapsedSec = Math.max(0, exTotalSec - remEx);
            if (remEx > 0) {
              exRunning = true;
              exEndAt = saved.exEndAt;
              $('#exTimerDisplay').textContent = formatMMSS(exRemainingSec);
              updateGauge($('#exGaugeFill'), exRemainingSec, exTotalSec);
              $('#btnStartExText').textContent = 'Pause';
              updateLiveCheckLabel();
              updateCompleteButtonState();
              startExInterval();
            } else {
              completeActiveExercise();
            }
          } else if (typeof saved.exRemainingSec === 'number' && saved.exRemainingSec > 0 && saved.exRemainingSec < variant.durationSec) {
            exRemainingSec = saved.exRemainingSec;
            exElapsedSec = Math.max(0, variant.durationSec - exRemainingSec);
            exRunning = false;
            exEndAt = null;
            $('#exTimerDisplay').textContent = formatMMSS(exRemainingSec);
            updateGauge($('#exGaugeFill'), exRemainingSec, exTotalSec);
            $('#btnStartExText').textContent = 'Reprendre';
            updateLiveCheckLabel();
            updateCompleteButtonState();
          }
        }
      }
    }

    const allowedViews = ['view-today', 'view-coach', 'view-stats', 'view-social', 'view-profile'];
    if (!sitTriggeredCoach && allowedViews.includes(saved.activeViewId)) {
      switchView(saved.activeViewId);
      return true;
    }
    return sitTriggeredCoach;
  }

  function toggleExerciseTimer() {
    if (exCompletedInSession) return;

    if (exRunning) {
      clearInterval(exInterval);
      exRemainingSec = exEndAt
        ? Math.max(0, Math.ceil((exEndAt - Date.now()) / 1000))
        : exRemainingSec;
      exElapsedSec = Math.max(0, exTotalSec - exRemainingSec);
      exRunning = false;
      exEndAt = null;
      window.CadenceAI.stopSpeaking();
      $('#btnStartExText').textContent = 'Reprendre';
      updateLiveCheckLabel();
      saveTimerState();
      return;
    }

    requestNotificationPermission();

    const isFreshStart = exElapsedSec === 0;
    exRunning = true;
    exEndAt = Date.now() + exRemainingSec * 1000;
    $('#btnStartExText').textContent = 'Pause';
    updateLiveCheckLabel();
    updateCompleteButtonState();
    saveTimerState();

    if (isFreshStart && activeExercise && currentUser) {
      core.startExerciseSession(currentUser.email, activeExercise.id);
    }

    if (isFreshStart && voiceEnabled && activeExercise) {
      const variant = getUserVariant(activeExercise);
      const coachStyle = currentUser?.coachStyle || (currentUser?.teasingCoach ? 'teasing' : 'default');
      resolveActiveVoiceName().then((voiceName) =>
        window.CadenceAI.generateSpokenIntro({
          exerciseTitle: variant.title,
          instructions: variant.instructions,
          voiceName,
          coachStyle,
          customCoachContext: currentUser?.customCoachContext || ''
        }).then((introText) => {
          if (exRunning && voiceEnabled && introText) {
            window.CadenceAI.speak(introText, currentUser?.voiceId, voiceName);
          }
        })
      );
    }

    startExInterval();
  }

  async function completeActiveExercise() {
    if (exCompletedInSession || !activeExercise || !currentUser) return;
    if (exElapsedSec < getMinCompleteSec()) {
      $('#aiFeedbackText').textContent = `Faites encore ${getMinCompleteSec() - exElapsedSec} s avant de valider.`;
      updateCompleteButtonState();
      return;
    }

    const variant = getUserVariant(activeExercise);
    $('#btnCompleteExercise').disabled = true;

    const res = await core.completeExerciseSession(currentUser.email, activeExercise.id, variant);
    if (!res.ok) {
      $('#aiFeedbackText').textContent = res.error || 'Validation refusée par le serveur.';
      updateCompleteButtonState();
      return;
    }

    if (res.user) {
      currentUser = res.user;
    }
    markExerciseCompletedUI();
    saveTimerState();

    const pts = Number(res.pointsAdded || 0);
    const doneMsg = res.alreadyCompleted
      ? `Exercice refait : déjà validé aujourd’hui (+0 pt bonus).`
      : `Séance validée : bravo ${currentUser.name}, +${pts} points gagnés.`;

    notifyUser('Pause validée', res.alreadyCompleted ? 'Déjà validé aujourd’hui (+0 pt).' : `+${pts} pts ajoutés.`);
    $('#aiFeedbackText').textContent = doneMsg;
    if (voiceEnabled) {
      const voiceName = await resolveActiveVoiceName();
      const praiseText = await window.CadenceAI.generateCompletionSpeech({
        userName: currentUser.name,
        alreadyCompleted: Boolean(res.alreadyCompleted),
        voiceName
      });
      window.CadenceAI.speak(praiseText, currentUser?.voiceId, voiceName);
    }

    renderExercises();
    renderStats();
    renderUpgradeBanners();
  }

  function stopCamera() {
    const viewport = $('#cameraViewport');
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    $('#coachVideo').srcObject = null;
    viewport.setAttribute('data-camera-state', 'off');
    $('#btnCameraText').textContent = tr('session.camOnBtn');
    updateLiveCheckLabel();
  }

  async function startCamera() {
    if (cameraStream) return true;
    const viewport = $('#cameraViewport');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('#aiFeedbackText').textContent =
        'Capteur caméra indisponible. Poursuivez le chronomètre normalement.';
      return false;
    }

    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });
      const video = $('#coachVideo');
      video.srcObject = cameraStream;
      await video.play().catch(() => {});
      viewport.setAttribute('data-camera-state', 'active');
      $('#btnCameraText').textContent = tr('session.camOffBtn');
      updateLiveCheckLabel();
      return true;
    } catch {
      $('#aiFeedbackText').textContent =
        'Accès caméra refusé. Utilisez le mode chronomètre sans capteur.';
      return false;
    }
  }

  async function toggleCamera() {
    if (cameraStream) {
      stopCamera();
      return;
    }
    await startCamera();
  }

  function captureEphemeralFrame() {
    if (!cameraStream) return null;
    const video = $('#coachVideo');
    if (!video.videoWidth) return null;

    const canvas = $('#coachCanvas');
    canvas.width = 480;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * 480) || 360;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return dataUrl;
  }

  async function handleAnalyzePosture(isAutoLive = false) {
    if (aiCheckInFlight || !activeExercise) return;
    aiCheckInFlight = true;
    const box = $('#aiFeedbackBox');
    const variant = getUserVariant(activeExercise);
    box.classList.add('is-loading');
    updateLiveCheckLabel();

    if (!isAutoLive) {
      $('#aiFeedbackText').textContent = 'Analyse en cours…';
    }

    try {
      const frame = captureEphemeralFrame();
      if (isAutoLive && !frame) {
        return;
      }
      const voiceName = await resolveActiveVoiceName();
      const res = await window.CadenceAI.analyzePosture({
        exerciseTitle: variant.title,
        exerciseZone: activeExercise.zoneLabel,
        zoneId: activeExercise.zone,
        instructions: variant.instructions,
        imageBase64: frame,
        liveCheck: isAutoLive === true,
        coachStyle: currentUser?.coachStyle || (currentUser?.teasingCoach ? 'teasing' : 'default'),
        customCoachContext: currentUser?.customCoachContext || '',
        teasing: Boolean(currentUser?.teasingCoach),
        voiceName
      });

      $('#aiFeedbackText').textContent = res.reply;
      const normReply = String(res.reply || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
      const shouldSpeak =
        voiceEnabled &&
        !exCompletedInSession &&
        (res.ok || !isAutoLive) &&
        (!isAutoLive || normReply !== lastSpokenFeedbackNorm);

      if (shouldSpeak) {
        lastSpokenFeedbackNorm = normReply;
        window.CadenceAI.speak(res.reply, currentUser?.voiceId, voiceName);
      }

      if (res.ok && res.struggling && !downgradeDismissedInExercise && currentUser && activeExercise) {
        struggleCountInExercise += 1;
        if (!isAutoLive || struggleCountInExercise >= 2) {
          const proposal = core.getCategoryDowngradeProposal(currentUser, activeExercise.zone);
          if (proposal) {
            renderCoachDowngradeBanner(proposal);
          }
        }
      }
    } finally {
      box.classList.remove('is-loading');
      aiCheckInFlight = false;
      updateLiveCheckLabel();
    }
  }

  function renderCoachDowngradeBanner(proposal) {
    const el = $('#coachDowngradeBanner');
    if (!el || !proposal) return;
    el.hidden = false;
    el.innerHTML = `
      <div>
        <span class="meta-label" style="color: var(--danger);">Exercice difficile · ${esc(proposal.label)}</span>
        <p style="margin-top: 0.3rem; font-weight: 600;">
          L’IA remarque que vous avez de la peine sur cet exercice. Voulez-vous descendre d’un niveau dans cette catégorie (${proposal.currentScore}/5 → ${proposal.nextScore}/5 : « ${esc(proposal.nextOptionTitle)} ») ?
        </p>
      </div>
      <div class="upgrade-actions">
        <button type="button" class="btn btn-primary js-downgrade-yes">Oui, descendre (-1)</button>
        <button type="button" class="btn js-downgrade-no">Non, garder ce niveau</button>
      </div>
    `;

    el.querySelector('.js-downgrade-yes')?.addEventListener('click', async () => {
      if (!core.applyCategoryDowngrade(currentUser, proposal.zone)) return;
      struggleCountInExercise = 0;
      downgradeDismissedInExercise = false;
      el.hidden = true;
      el.innerHTML = '';
      await core.persistUser(currentUser);
      const nextId = activeExercise?.id;
      syncUserInterface();
      const adapted = EXERCISES.find((e) => e.id === nextId);
      if (adapted) {
        selectExercise(adapted);
      }
      notifyUser('Niveau adapté', `${proposal.label} abaissé de -1 point.`);
    });

    el.querySelector('.js-downgrade-no')?.addEventListener('click', () => {
      downgradeDismissedInExercise = true;
      el.hidden = true;
      el.innerHTML = '';
    });
  }

  function toggleVoice() {
    voiceEnabled = !voiceEnabled;
    const btn = $('#btnToggleVoice');
    if (btn) {
      btn.textContent = voiceEnabled ? tr('session.voiceOn') : tr('session.voiceOff');
      btn.setAttribute('aria-pressed', String(voiceEnabled));
    }
    if (!voiceEnabled) {
      window.CadenceAI.stopSpeaking();
    }
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderFriendsView(data) {
    const resetEl = $('#socialLastResetLabel');
    if (resetEl) {
      const weekStr = currentUser?.lastResetWeek;
      const d = weekStr ? new Date(`${weekStr}T00:00:00Z`) : new Date();
      const lang = i18n ? i18n.getLanguage() : 'fr';
      const bcp = window.CadenceAI?.parseVoiceLanguage?.(`(${lang})`)?.bcp47 || lang;
      const fmt = new Intl.DateTimeFormat(bcp, {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC'
      }).format(d);
      resetEl.textContent = tr('social.lastReset', { date: fmt });
    }

    const friends = Array.isArray(data?.friends) && data.friends.length
      ? data.friends
      : [{ name: currentUser.name, email: currentUser.email, points: currentUser.points, isUser: true }];
    const incoming = Array.isArray(data?.incoming) ? data.incoming : [];
    const outgoing = Array.isArray(data?.outgoing) ? data.outgoing : [];

    const reqBox = $('#friendRequestsBox');
    if (reqBox) {
      if (incoming.length === 0 && outgoing.length === 0) {
        reqBox.hidden = true;
        reqBox.innerHTML = '';
      } else {
        reqBox.hidden = false;
        const inHtml = incoming
          .map(
            (req) => `
            <div class="friend-req-row">
              <span><strong>${esc(req.name)}</strong> (${esc(req.email)}) souhaite vous ajouter</span>
              <div class="friend-req-actions">
                <button type="button" class="btn btn-primary btn-compact js-friend-accept" data-email="${esc(req.email)}">Accepter</button>
                <button type="button" class="btn btn-compact js-friend-decline" data-email="${esc(req.email)}">Refuser</button>
              </div>
            </div>
          `
          )
          .join('');
        const outHtml = outgoing
          .map(
            (req) => `
            <div class="friend-req-row muted">
              <span>Demande en attente pour <strong>${esc(req.name)}</strong> (${esc(req.email)})</span>
            </div>
          `
          )
          .join('');
        reqBox.innerHTML = inHtml + outHtml;

        reqBox.querySelectorAll('.js-friend-accept').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const res = await core.sendFriendAction('accept', currentUser.email, btn.dataset.email);
            if (res.ok) renderFriendsView(res);
          });
        });

        reqBox.querySelectorAll('.js-friend-decline').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const res = await core.sendFriendAction('decline', currentUser.email, btn.dataset.email);
            if (res.ok) renderFriendsView(res);
          });
        });
      }
    }

    const emptyHint =
      friends.length <= 1
        ? `<p class="muted" style="font-size: 0.86rem; margin-top: 0.75rem;">${esc(tr('social.empty'))}</p>`
        : '';

    $('#leaderboardList').innerHTML =
      friends
        .map(
          (p, idx) => `
          <div class="peer-row ${p.isUser ? 'is-me' : ''}">
            <span>0${idx + 1}</span>
            <span>${esc(p.name)}</span>
            <span class="tabular">${p.points} PTS</span>
            ${
              p.isUser
                ? '<span></span>'
                : `<button type="button" class="btn-link-muted js-friend-remove" data-email="${esc(p.email)}" title="${esc(tr('social.remove'))}">${esc(tr('social.remove'))}</button>`
            }
          </div>
        `
        )
        .join('') + emptyHint;

    $('#leaderboardList').querySelectorAll('.js-friend-remove').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await core.sendFriendAction('remove', currentUser.email, btn.dataset.email);
        if (res.ok) renderFriendsView(res);
      });
    });
  }

  async function renderStats() {
    const level = Math.floor(currentUser.points / 100) + 1;
    const progress = currentUser.points % 100;

    $('#statPoints').textContent = currentUser.points;
    $('#statBreaks').textContent = currentUser.breaks;
    $('#statMinutes').textContent = currentUser.minutes;
    $('#levelBadge').textContent = tr('stats.level', { n: String(level).padStart(2, '0') });
    $('#levelProgressBar').style.width = `${progress}%`;

    const friendsData = await core.fetchFriends(currentUser.email);
    renderFriendsView(friendsData);

    const catGrid = $('#categoryStatsGrid');
    if (catGrid) {
      const catPts = currentUser.categoryPoints || {};
      const catMin = currentUser.categoryMinutes || {};
      catGrid.innerHTML = Object.entries(core.CATEGORY_META)
        .map(([zone, meta]) => {
          const pts = Number(catPts[zone] || 0);
          const mins = Number(catMin[zone] || 0);
          const label = i18n ? tr(`cat.${zone}`) : meta.label;
          return `
            <div class="category-stat-tile">
              <span class="meta-label">${esc(label)}</span>
              <strong style="display:block; margin-top: 0.3rem; font-size: 1.05rem;">${pts} pts · ${mins} min</strong>
            </div>
          `;
        })
        .join('');
    }
  }

  function renderUpgradeBanners() {
    const proposal = core.getPendingCategoryUpgrade(currentUser);
    const targets = ['#todayUpgradeBanner', '#coachUpgradeBanner'];

    targets.forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      if (!proposal) {
        el.hidden = true;
        el.innerHTML = '';
        return;
      }

      el.hidden = false;
      el.innerHTML = `
        <div>
          <span class="meta-label" style="color: var(--accent);">Palier atteint · ${proposal.label}</span>
          <p style="margin-top: 0.3rem; font-weight: 600;">
            Vous cumulez ${proposal.catPts} pts et ${proposal.catMin} min dans cette catégorie. Voulez-vous augmenter votre niveau de +1 point (${proposal.currentScore}/5 → ${proposal.nextScore}/5 : « ${proposal.nextOptionTitle} ») ?
          </p>
        </div>
        <div class="upgrade-actions">
          <button type="button" class="btn btn-primary js-upgrade-yes">Oui, augmenter (+1)</button>
          <button type="button" class="btn js-upgrade-no">Non, rester à ce niveau</button>
        </div>
      `;

      el.querySelector('.js-upgrade-yes').addEventListener('click', async () => {
        core.applyCategoryUpgrade(currentUser, proposal.zone, true);
        await core.persistUser(currentUser);
        syncUserInterface();
      });

      el.querySelector('.js-upgrade-no').addEventListener('click', async () => {
        core.applyCategoryUpgrade(currentUser, proposal.zone, false);
        await core.persistUser(currentUser);
        renderUpgradeBanners();
      });
    });
  }

  function renderProfileSettings() {
    const profile = getLocalizedLevelProfile(currentUser.physicalLevel || 'modere');
    $('#headerProfileBadge').textContent = profile.badge;
    $('#heroUserName').textContent = currentUser.name;
    const helloEl = $('#todayDateLabel')?.parentElement?.querySelector('h1');
    if (helloEl && i18n) {
      helloEl.innerHTML = tr('today.hello', { name: `<span id="heroUserName">${esc(currentUser.name)}</span>` });
    }
    $('#heroConditionSummary').textContent = `${profile.title} · ${profile.summary}`;
    $('#profileAccountMeta').textContent = `${currentUser.name} // ${currentUser.email}`.toUpperCase();
    $('#profileLevelTitle').textContent = profile.title;
    $('#profileLevelDesc').textContent = profile.summary;
    const autoCamToggle = $('#toggleAutoCamera');
    if (autoCamToggle) {
      autoCamToggle.checked = Boolean(currentUser.autoCamera);
    }
    const isDark = typeof currentUser.darkMode === 'boolean'
      ? currentUser.darkMode
      : core.getStoredTheme() === 'dark';
    core.applyTheme(isDark);
    const darkToggle = $('#toggleDarkMode');
    if (darkToggle) {
      darkToggle.checked = isDark;
    }
    const langSel = $('#selectAccountLanguage');
    if (langSel) {
      langSel.value = core.normalizeLanguageCode(currentUser.language);
    }
    const styleSel = $('#selectCoachStyle');
    const customGroup = $('#customCoachContextGroup');
    const customInput = $('#customCoachContext');
    const activeStyle = currentUser.coachStyle || (currentUser.teasingCoach ? 'teasing' : 'default');
    if (styleSel) styleSel.value = activeStyle;
    if (customGroup) customGroup.hidden = activeStyle !== 'custom';
    if (customInput) customInput.value = currentUser.customCoachContext || '';

    if ($('#selectCoachVoice')) {
      loadAvailableVoices();
    }

    core.renderAssessmentForm(
      $('#settingsAssessmentForm'),
      currentUser.assessmentAnswers,
      tr('settings.saveBtn'),
      async (answers) => {
        currentUser.assessmentAnswers = answers;
        currentUser.physicalLevel = core.computePhysicalLevel(answers);
        await core.persistUser(currentUser);
        syncUserInterface();
        $('#settingsSaveConfirm').hidden = false;
        setTimeout(() => {
          $('#settingsSaveConfirm').hidden = true;
        }, 3500);
      }
    );
  }

  function syncUserInterface() {
    $$('input[name="zone"]').forEach((r) => {
      r.checked = r.value === (currentUser.zone || 'dos');
    });
    renderProfileSettings();
    renderExercises();
    selectExercise(getSortedExercises()[0]);
    renderStats();
    renderUpgradeBanners();
    updateSitDisplay();
  }

  async function shareChallenge() {
    const text = `Rejoins-moi sur EntrAIneur ! Ajoute mon e-mail (${currentUser.email}) dans Social pour comparer nos pauses posture (${currentUser.points} PTS).`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Défi EntrAIneur', text, url: window.location.href });
        return;
      } catch {
        // Annulé
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      alert('Invitation copiée.');
    } catch {
      alert(text);
    }
  }

  async function handleAddFriend(e) {
    e.preventDefault();
    if (!currentUser) return;
    const input = $('#friendEmailInput');
    const msgEl = $('#friendActionMsg');
    const targetEmail = input.value.trim().toLowerCase();
    msgEl.hidden = true;

    const res = await core.sendFriendAction('request', currentUser.email, targetEmail);
    if (!res.ok) {
      msgEl.textContent = res.error;
      msgEl.style.color = 'var(--accent)';
      msgEl.hidden = false;
      return;
    }

    input.value = '';
    msgEl.textContent = res.message || 'Demande envoyée.';
    msgEl.style.color = 'var(--ink)';
    msgEl.hidden = false;
    renderFriendsView(res);
  }

  async function init() {
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let swReloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !swReloading) {
          swReloading = true;
          window.location.reload();
        }
      });
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    }

    if (i18n) {
      i18n.applyPageTranslations();
    }
    updateTodayDateLabel();

    $('#authLanguage')?.addEventListener('change', (e) => {
      if (i18n) {
        i18n.setLanguage(core.normalizeLanguageCode(e.target.value));
        i18n.applyPageTranslations();
        setAuthMode(authMode);
      }
    });

    $('#btnChangeEmail')?.addEventListener('click', () => {
      setAuthMode('email');
      $('#authEmail')?.focus();
    });
    $('#btnTogglePasswordView')?.addEventListener('click', () => {
      const pwdInput = $('#authPassword');
      if (!pwdInput) return;
      setPasswordVisibility(pwdInput.type === 'password');
    });
    $('#authPassword').addEventListener('input', updatePasswordRulesUI);
    $('#authEmail').addEventListener('input', updatePasswordRulesUI);
    $('#authForm').addEventListener('submit', handleAuthSubmit);
    $('#btnLogout').addEventListener('click', logout);

    const deleteModal = $('#deleteAccountModal');
    const closeDeleteModal = () => {
      if (!deleteModal) return;
      deleteModal.hidden = true;
      const errEl = $('#deleteAccountError');
      if (errEl) errEl.hidden = true;
    };
    $('#btnDeleteAccount')?.addEventListener('click', () => {
      if (!deleteModal || !currentUser) return;
      const errEl = $('#deleteAccountError');
      if (errEl) errEl.hidden = true;
      deleteModal.hidden = false;
      $('#btnCancelDeleteAccount')?.focus();
    });
    $('#btnCancelDeleteAccount')?.addEventListener('click', closeDeleteModal);
    deleteModal?.addEventListener('click', (e) => {
      if (e.target === deleteModal) closeDeleteModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && deleteModal && !deleteModal.hidden) {
        closeDeleteModal();
      }
    });
    $('#btnConfirmDeleteAccount')?.addEventListener('click', async () => {
      if (!currentUser) return;
      const btn = $('#btnConfirmDeleteAccount');
      const errEl = $('#deleteAccountError');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Suppression…';
      }
      const res = await core.deleteAccount(currentUser.email);
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Oui, supprimer';
      }
      if (!res.ok) {
        if (errEl) {
          errEl.textContent = res.error || 'Suppression impossible.';
          errEl.hidden = false;
        }
        return;
      }
      closeDeleteModal();
      logout();
    });

    $$('[data-nav-target]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.navTarget));
    });

    $$('input[name="zone"]').forEach((r) => {
      r.addEventListener('change', () => {
        if (!currentUser) return;
        currentUser.zone = r.value;
        core.persistUser(currentUser);
        renderExercises();
      });
    });

    $('#btnToggleSitTimer').addEventListener('click', toggleSitTimer);
    $('#btnToggleCamera').addEventListener('click', toggleCamera);
    $('#toggleAutoCamera')?.addEventListener('change', async (e) => {
      if (!currentUser) return;
      currentUser.autoCamera = Boolean(e.target.checked);
      await core.persistUser(currentUser);
    });
    $('#toggleDarkMode')?.addEventListener('change', async (e) => {
      const dark = Boolean(e.target.checked);
      core.applyTheme(dark);
      if (!currentUser) return;
      currentUser.darkMode = dark;
      await core.persistUser(currentUser);
    });
    $('#selectAccountLanguage')?.addEventListener('change', async (e) => {
      if (!currentUser) return;
      currentUser.language = core.normalizeLanguageCode(e.target.value);
      if (i18n) {
        i18n.setLanguage(currentUser.language);
        i18n.applyPageTranslations();
      }
      updateTodayDateLabel();
      syncUserInterface();
      renderVoiceSelector();
      const vBtn = $('#btnToggleVoice');
      if (vBtn) vBtn.textContent = voiceEnabled ? tr('session.voiceOn') : tr('session.voiceOff');
      await core.persistUser(currentUser);
    });
    $('#selectCoachStyle')?.addEventListener('change', async (e) => {
      if (!currentUser) return;
      const val = e.target.value;
      currentUser.coachStyle = val;
      currentUser.teasingCoach = val === 'teasing';
      const customGroup = $('#customCoachContextGroup');
      if (customGroup) customGroup.hidden = val !== 'custom';
      await core.persistUser(currentUser);
    });
    $('#customCoachContext')?.addEventListener('change', async (e) => {
      if (!currentUser) return;
      currentUser.customCoachContext = e.target.value.trim().slice(0, 220);
      await core.persistUser(currentUser);
    });
    $('#selectCoachVoice')?.addEventListener('change', async (e) => {
      if (!currentUser) return;
      currentUser.voiceId = e.target.value;
      await core.persistUser(currentUser);
    });
    $('#btnTestCoachVoice')?.addEventListener('click', async () => {
      const btn = $('#btnTestCoachVoice');
      const sel = $('#selectCoachVoice');
      const voiceId = sel?.value || '';
      const opt = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
      const voiceName = opt?.dataset?.voiceName || opt?.textContent || '';
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Lecture…';
      }
      await window.CadenceAI.speakSample(voiceId, voiceName);
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Tester';
      }
    });
    $('#btnStartExercise').addEventListener('click', toggleExerciseTimer);
    $('#btnAnalyzePosture').addEventListener('click', () => handleAnalyzePosture(false));
    $('#btnToggleVoice').addEventListener('click', toggleVoice);
    $('#btnCompleteExercise').addEventListener('click', completeActiveExercise);
    $('#btnBackToPauses').addEventListener('click', () => switchView('view-today'));
    $('#btnNextExercise').addEventListener('click', selectNextExercise);
    $('#btnShareChallenge').addEventListener('click', shareChallenge);
    $('#friendAddForm').addEventListener('submit', handleAddFriend);
    window.addEventListener('pagehide', saveTimerState);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        saveTimerState();
      } else if (timersReady) {
        tickSitTimer();
        tickExTimer();
      }
    });

    setAuthMode('email');

    const saved = await core.getSessionUser();
    if (saved) {
      if (!core.hasAssignedEstimation(saved)) {
        window.location.replace('./estimation.html');
        return;
      }
      currentUser = saved;
      enterMainApp();
    } else {
      showAuthScreen();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
