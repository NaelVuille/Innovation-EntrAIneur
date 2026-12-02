/**
 * Catalogue de 16 exercices (4 par catégorie : dos, yeux, jambes, global)
 * avec 6 variantes d'intensité correspondant aux 6 états physiques.
 */
const _cadenceRoot = typeof window !== 'undefined' ? window : globalThis;
_cadenceRoot.CADENCE_EXERCISES = (() => {
  'use strict';

  function buildExercise(id, zone, zoneLabel, variants) {
    return { id, zone, zoneLabel, variants };
  }

  function v(title, durationSec, points, instructions) {
    const m = Math.floor(durationSec / 60);
    const s = durationSec % 60;
    const durationLabel = m === 0 ? `${s} SEC` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return { title, durationSec, durationLabel, points, instructions };
  }

  return [
    // =======================================================================
    // 01. DOS ET NUQUE (4 exercices)
    // =======================================================================
    buildExercise('thoracic-open', 'dos', 'DOS & NUQUE', {
      tres_doux: v('Relâchement épaules assis', 35, 20, 'Assis dos calé, laissez tomber les épaules loin des oreilles sur 4 expirations lentes.'),
      doux: v('Ouverture d’épaules assis', 35, 30, 'Assis au bord de la chaise, mains sur les hanches, roulez doucement les épaules vers l’arrière 6 fois.'),
      modere_leger: v('Ouverture poitrine avec appui', 45, 35, 'Debout face au dossier de chaise, ouvrez les bras sur les côtés pendant 8 secondes, 4 fois.'),
      modere: v('Ouverture thoracique debout', 50, 40, 'Debout près du bureau, doigts croisés derrière le dos, tirez les épaules en arrière 10 secondes, 4 cycles.'),
      soutenu: v('Tirage scapulaire actif', 80, 48, 'Debout, coudes pliés à 90°, tirez les coudes vers l’arrière et serrez les omoplates 6 sec sur 10 cycles.'),
      tonique: v('Extension dorsale en W', 90, 55, 'Debout, bras en W levés, serrez les omoplates 5 secondes puis tendez les bras vers le ciel. 12 répétitions.')
    }),
    buildExercise('cervical-reset', 'dos', 'CERVICALES', {
      tres_doux: v('Rotation très douce du cou', 35, 20, 'Assis, tournez lentement la tête à droite puis à gauche dans une amplitude confortable sans forcer.'),
      doux: v('Inclinaisons douces de la nuque', 30, 25, 'Épaules basses, inclinez lentement l’oreille vers l’épaule 10 secondes de chaque côté.'),
      modere_leger: v('Mobilité cervicale et menton', 45, 30, 'Alternez inclinaison latérale douce et léger recul du menton sur 6 répétitions calmes.'),
      modere: v('Relâchement nuque et menton', 55, 35, 'Regard droit, reculez doucement le menton pour grandir la nuque. Tenez 5 sec, 8 répétitions.'),
      soutenu: v('Alignement cervical et trapèzes', 80, 40, 'Debout dos droit, menton rentré, abaissez activement les paumes vers le sol 8 secondes sur 8 cycles.'),
      tonique: v('Auto-grandissement contre mur', 80, 48, 'Dos droit contre un mur, menton rentré, poussez l’arrière des bras contre le mur 8 sec sur 8 cycles.')
    }),
    buildExercise('lumbar-twist', 'dos', 'LOMBAIRES', {
      tres_doux: v('Bascule douce du bassin assis', 35, 20, 'Assis pieds à plat, arrondissez puis redressez très légèrement le bas du dos 6 fois.'),
      doux: v('Torsion légère sur chaise', 40, 30, 'Assis dos long, posez la main gauche sur le genou droit et tournez doucement le buste 15 sec par côté.'),
      modere_leger: v('Étirement dos appuyé sur bureau', 70, 35, 'Mains posées sur le bord du bureau, reculez d’un pas et allongez le dos horizontalement 20 sec, 3 fois.'),
      modere: v('Extension lombaire debout', 55, 40, 'Mains posées dans le creux des reins, inclinez légèrement le haut du dos en arrière 5 sec, 8 répétitions.'),
      soutenu: v('Rotations thoraciques contrôlées', 60, 48, 'Debout pieds écartés, tournez le buste d’un côté puis de l’autre avec contrôle sur 14 répétitions.'),
      tonique: v('Charnière hanche et dos plat', 65, 55, 'Debout, inclinez le buste dos parfaitement plat à 45° en poussant les hanches vers l’arrière, 12 répétitions.')
    }),
    buildExercise('scapula-glide', 'dos', 'TRAPÈZES & ÉPAULES', {
      tres_doux: v('Haussement-relâchement assis', 30, 20, 'Inspirez en montant doucement les épaules, expirez en les laissant tomber d’un coup 5 fois.'),
      doux: v('Grands cercles d’épaules', 45, 25, 'Debout ou assis, tracez 8 grands cercles lents vers l’arrière puis 4 vers l’avant.'),
      modere_leger: v('Étirement trapèze supérieur', 75, 32, 'Main droite dans le dos, inclinez doucement la tête à gauche 15 sec, 2 fois par côté.'),
      modere: v('Glissement des omoplates', 50, 38, 'Dos droit, bras le long du corps, poussez les épaules vers l’avant puis serrez-les en arrière 12 fois.'),
      soutenu: v('Anges muraux debout', 55, 46, 'Dos et bras contre un mur, faites glisser les mains vers le haut sans décoller les coudes, 10 fois.'),
      tonique: v('Maintien bras en Y et T', 75, 54, 'Buste légèrement penché, levez les bras tendus en Y puis en T en serrant le haut du dos, 12 répétitions.')
    }),

    // =======================================================================
    // 02. YEUX FATIGUÉS (4 exercices)
    // =======================================================================
    buildExercise('ocular-20-20', 'yeux', 'YEUX FATIGUÉS', {
      tres_doux: v('Repos paumes tièdes (Palming)', 60, 20, 'Frottez vos mains puis posez les paumes en coque sur vos yeux fermés pendant 60 secondes.'),
      doux: v('Pause visuelle 20-20-20', 45, 30, 'Fixez un point à plus de 6 mètres pendant 20 secondes, puis reposez les yeux sous vos paumes.'),
      modere_leger: v('20-20-20 et relâchement frontal', 55, 32, 'Regardez au loin 20 sec, décrispez le front et la mâchoire, puis répétez 2 cycles complets.'),
      modere: v('Balayage lointain et repos', 60, 35, 'Alternez regard sur votre pouce (30 cm) et fenêtre au loin 8 fois, puis yeux fermés 30 secondes.'),
      soutenu: v('Double cycle 20-20-20 debout', 90, 40, 'Debout face à la fenêtre, alternez 20 sec au loin et 10 sec de palming sur 3 cycles.'),
      tonique: v('Focus panoramique actif', 60, 45, 'Debout, observez successivement 5 détails éloignés de gauche à droite en respirant profondément.')
    }),
    buildExercise('ocular-focus', 'yeux', 'MISE AU POINT', {
      tres_doux: v('Regard neutre hors écran', 60, 20, 'Détournez le regard de l’écran vers un mur uni ou le ciel pendant 1 minute sans fixer de texte.'),
      doux: v('Convergence douce du pouce', 35, 25, 'Tenez votre pouce à 40 cm, fixez-le 3 secondes puis regardez le mur derrière lui, 6 fois.'),
      modere_leger: v('Pompage proche-lointain', 45, 32, 'Alternez mise au point à 25 cm et à 6 mètres toutes les 4 secondes, 8 répétitions.'),
      modere: v('Trajet de mise au point en 3 plans', 50, 36, 'Enchaînez point proche (30 cm), point moyen (2 m) et horizon lointain, 6 cycles lents.'),
      soutenu: v('Accommodation dynamique', 55, 42, 'Approchez lentement un doigt jusqu’à 15 cm sans le dédoubler puis regardez au loin, 10 fois.'),
      tonique: v('Mise au point multi-angles', 65, 48, 'Debout, changez de cible proche/lointaine dans 4 directions différentes sur 12 cycles.')
    }),
    buildExercise('ocular-blink', 'yeux', 'HYDRATATION OCULAIRE', {
      tres_doux: v('Fermeture douce des paupières', 60, 20, 'Fermez doucement les yeux 10 secondes, ouvrez 5 secondes, répétez 4 fois sans plisser.'),
      doux: v('Clignements lents d’hydratation', 35, 26, 'Clignez lentement et complètement des yeux 12 fois pour répartir le film lacrymal.'),
      modere_leger: v('Clignements et soupirs visuels', 45, 32, 'Enchaînez 10 clignements lents, puis 20 secondes de regard détendu au loin.'),
      modere: v('Séquence anti-sécheresse complète', 45, 36, '15 clignements conscients, suivis d’une ouverture large des yeux 3 secondes sans bouger le front, 3 fois.'),
      soutenu: v('Contraste lumière et clignements', 45, 40, 'Alternez 15 sec d’obscurité sous les paumes et 15 clignements complets face à une lumière naturelle.'),
      tonique: v('Hydratation et posture haute', 65, 45, 'Debout, menton rentré, réalisez 20 clignements lents puis maintenez le regard à l’horizon 40 secondes.')
    }),
    buildExercise('ocular-temple', 'yeux', 'TEMPES & MOBILITÉ', {
      tres_doux: v('Lissage doux des sourcils', 35, 20, 'Avec la pulpe des index, lissez doucement de la racine du nez vers les tempes 8 fois.'),
      doux: v('Détente des tempes et mâchoire', 30, 28, 'Massez délicatement les tempes en petits cercles 20 sec puis relâchez la mâchoire.'),
      modere_leger: v('Mouvements oculaires cardinaux', 40, 32, 'Sans bouger la tête, regardez doucement haut, bas, gauche et droite 4 fois.'),
      modere: v('Cercles oculaires lents', 45, 36, 'Yeux ouverts ou fermés, tracez lentement 5 grands cercles du regard dans chaque sens.'),
      soutenu: v('Grand 8 horizontal du regard', 50, 42, 'Tracez un grand 8 couché avec les yeux sans bouger le cou, 6 fois par sens.'),
      tonique: v('Mobilité oculaire debout en 8', 50, 48, 'Debout en équilibre stable, tracez 8 grands signes infinis du regard en gardant la tête fixe.')
    }),

    // =======================================================================
    // 03. JAMBES LOURDES (4 exercices)
    // =======================================================================
    buildExercise('calf-pump', 'jambes', 'CIRCULATION MOLLETS', {
      tres_doux: v('Décollement talons assis', 40, 20, 'Assis pieds au sol, montez doucement les talons en gardant les orteils posés, 12 fois.'),
      doux: v('Flexions de chevilles assis', 50, 30, 'Assis, décollez alternativement talons puis pointes de pieds pendant 15 cycles lents.'),
      modere_leger: v('Montées sur pointes avec appui', 45, 35, 'Debout mains sur le bureau, montez sur la pointe des pieds 12 fois lentement.'),
      modere: v('Montées sur pointes au bureau', 60, 45, 'Debout doigts sur le dossier de chaise, montez sur la pointe des pieds 20 fois en contrôlant la descente.'),
      soutenu: v('Pompe veineuse sans appui', 75, 52, 'Debout sans appui, réalisez 22 montées sur pointes avec 1 seconde de maintien en haut.'),
      tonique: v('Pompe du mollet et demi-squats', 90, 60, '25 montées rythmées sur pointes sans poser les talons, suivies de 12 squats contrôlés.')
    }),
    buildExercise('ankle-roll', 'jambes', 'CHEVILLES & PIEDS', {
      tres_doux: v('Rotations douces de chevilles assis', 40, 20, 'Assis, décollez un pied de quelques centimètres et tracez 8 petits cercles lents par cheville.'),
      doux: v('Pointe-flexion alternée assis', 50, 28, 'Tendez légèrement une jambe sous le bureau et pointez puis ramenez les orteils 10 fois par côté.'),
      modere_leger: v('Déroulé du pied sur place', 60, 34, 'Debout, déroulez lentement du talon jusqu’aux orteils sur place pendant 60 secondes.'),
      modere: v('Équilibre et mobilité cheville', 60, 42, 'Main sur le bureau, tracez 10 grands cercles complets avec chaque cheville en l’air.'),
      soutenu: v('Marche talon-pointe dynamique', 90, 48, 'Alternez 15 secondes de marche sur les talons puis 15 secondes sur les pointes sur place, 3 fois.'),
      tonique: v('Sauts amortis ou déroulé rapide', 75, 56, 'Enchaînez 40 pas toniques en déroulant vite les chevilles puis 15 élévations sur une jambe (avec appui).')
    }),
    buildExercise('hip-flexor', 'jambes', 'HANCHES & BASSIN', {
      tres_doux: v('Ouverture douce des genoux assis', 35, 20, 'Assis, écartez puis rapprochez très doucement les genoux 8 fois en respirant.'),
      doux: v('Extension de jambe assis', 55, 28, 'Assis dos droit, tendez une jambe à l’horizontale 3 secondes puis reposez, 6 fois par jambe.'),
      modere_leger: v('Montées de genoux lentes avec appui', 45, 35, 'Debout main sur la chaise, montez alternativement un genou à mi-hauteur 12 fois.'),
      modere: v('Fente douce d’ouverture de hanche', 50, 44, 'Un pied devant, reculez l’autre pied et poussez doucement le bassin vers l’avant 20 sec par côté.'),
      soutenu: v('Fentes arrière alternées bureau', 55, 52, 'Reculez une jambe en fente haute contrôlée puis revenez debout, 12 répétitions alternées.'),
      tonique: v('Fentes dynamiques et maintien', 85, 60, '16 fentes arrière contrôlées puis maintenez 15 secondes en bas de chaque côté.')
    }),
    buildExercise('chair-stand', 'jambes', 'ACTIVATION CUISSES', {
      tres_doux: v('Contraction cuisses assis', 50, 20, 'Assis, contractez les cuisses 4 secondes puis relâchez complètement, 8 fois.'),
      doux: v('Relevés de chaise avec appui', 35, 30, 'En vous aidant légèrement des accoudoirs ou du bureau, levez-vous et rasseyez-vous 5 fois.'),
      modere_leger: v('Relevés de chaise lents', 45, 36, 'Bras croisés sur la poitrine, levez-vous de votre chaise et rasseyez-vous lentement 6 fois.'),
      modere: v('Demi-squats devant la chaise', 45, 45, 'Descendez effleurer l’assise de la chaise sans vous asseoir puis remontez, 10 répétitions.'),
      soutenu: v('Squats tempo contrôlé', 65, 54, 'Descendez en 3 secondes jusqu’au niveau de la chaise et remontez toniquement, 12 répétitions.'),
      tonique: v('Squats complets et chaise statique', 70, 62, '15 squats profonds suivis de 20 secondes en position assise contre un mur (ou statique).')
    }),

    // =======================================================================
    // 04. TOUT RELÂCHER (4 exercices)
    // =======================================================================
    buildExercise('wrist-breath', 'global', 'TOUT RELÂCHER', {
      tres_doux: v('Mains ouvertes et respiration', 45, 20, 'Ouvrez et fermez doucement les doigts 8 fois, puis prenez 4 longues respirations assis.'),
      doux: v('Poignets et respiration calme', 50, 30, '8 cercles lents des poignets puis 5 grandes inspirations calmes en relâchant les épaules.'),
      modere_leger: v('Poignets et lever de chaise', 55, 38, '10 cercles de poignets, puis levez-vous et asseyez-vous lentement 5 fois.'),
      modere: v('Mobilité complète et chaise', 80, 45, '10 cercles de poignets, 8 relevés de chaise sans les mains, puis 4 respirations debout.'),
      soutenu: v('Mobilité globale et fentes', 90, 55, '8 squats chaise, 8 rotations du buste debout et 6 étirements alternés des avant-bras.'),
      tonique: v('Circuit bureau actif', 95, 65, '12 squats réguliers, 10 rotations du buste debout et 30 secondes de marche tonique sur place.')
    }),
    buildExercise('full-stretch', 'global', 'ÉTIREMENT GLOBAL', {
      tres_doux: v('Auto-étirement doux assis', 45, 20, 'Assis, montez une main puis l’autre vers le plafond en inspirant sans cambrer le dos.'),
      doux: v('Étirement latéral doux', 35, 28, 'Debout ou assis, inclinez doucement le buste d’un côté bras levé 12 sec par côté.'),
      modere_leger: v('Grand étirement vertical debout', 45, 36, 'Debout doigts entrelacés, poussez les paumes vers le ciel 15 secondes sur 3 respirations.'),
      modere: v('Étoile debout et relâchement', 45, 44, 'Grandissez-vous bras en V vers le haut 15 sec, puis relâchez les bras vers le sol genoux fléchis.'),
      soutenu: v('Enchaînement vertical et latéral', 75, 52, 'Alternez extension vers le haut, flexion latérale droite/gauche et ouverture poitrine sur 3 cycles.'),
      tonique: v('Mobilité complète corps entier', 100, 62, 'Enchaînez fente avec bras levé, rotation thoracique et extension dorsale sur 4 cycles dynamiques.')
    }),
    buildExercise('desk-reset', 'global', 'RESET MULTI-ZONES', {
      tres_doux: v('Micro-reset assis 1 minute', 60, 20, 'Fermez les yeux 20 sec, relâchez la nuque 20 sec, bougez les chevilles 20 sec.'),
      doux: v('Trilogie douce bureau', 90, 30, '30 sec pause yeux au loin, 30 sec roulements d’épaules, 30 sec flexions de chevilles.'),
      modere_leger: v('Reset debout 90 secondes', 90, 36, '30 sec yeux au loin debout, 30 sec ouverture poitrine, 30 sec marche sur place.'),
      modere: v('Reset dos + yeux + jambes', 120, 45, '40 sec étirement nuque/dos, 40 sec règle 20-20-20, 40 sec montées sur pointes.'),
      soutenu: v('Reset actif 2 minutes 30', 150, 55, '50 sec rotations dos/épaules, 40 sec focus visuel debout, 60 sec squats et mollets.'),
      tonique: v('Reset intégral haute énergie', 180, 65, '60 sec mobilité colonne & épaules, 40 sec mobilité oculaire debout, 80 sec squats & fentes.')
    }),
    buildExercise('breath-walk', 'global', 'SOUFFLE & MARCHE', {
      tres_doux: v('Cohérence respiratoire assis', 60, 20, 'Inspirez 4 secondes par le nez, expirez 6 secondes doucement, pendant 6 cycles assis.'),
      doux: v('Respiration ample et pas lents', 60, 28, 'Debout, marchez très calmement sur place en expirant longuement sur 6 cycles.'),
      modere_leger: v('Marche sur place et balancier bras', 90, 35, 'Marchez sur place à côté du bureau en laissant balancer librement les bras 90 secondes.'),
      modere: v('Marche active et respiration rythmée', 120, 44, 'Marche tonique sur place pendant 90 sec suivie de 30 sec de respiration profonde bras ouverts.'),
      soutenu: v('Montées de genoux douces et souffle', 135, 52, 'Alternez 30 sec de montées de genoux rythmées et 15 sec de récupération active, 3 fois.'),
      tonique: v('Cardio bureau sans impact', 105, 62, 'Enchaînez marche rapide sur place, step-touch latéraux et 10 squats légers en rythme.')
    })
  ];
})();
