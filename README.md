# EntrAIneur — Pauses actives & Posture au bureau

Application web responsive (PC et mobile, installable en PWA) conçue pour les personnes travaillant assises devant un écran. Elle propose des micro-pauses actives adaptées à votre condition physique (6 niveaux) afin de soulager le dos, la nuque, les yeux et la circulation des jambes.

---

## Fonctionnalités

- **Comptes utilisateurs & sécurité** : inscription et connexion avec mots de passe hachés (PBKDF2 + sel aléatoire), stockés en local dans `data/users.json` ou en ligne dans **Supabase**.
- **Estimation physique dédiée** (`estimation.html`) : questionnaire en **7 questions × 6 niveaux** calibrant automatiquement les exercices selon **6 états physiques** (*Très doux* à *Tonique*). Modifiable à tout moment dans **Paramètres**.
- **16 exercices (4 par catégorie)** : *Dos et nuque*, *Yeux fatigués*, *Jambes lourdes*, *Tout relâcher*. Validation unique par séance.
- **Rappel de 45 minutes** : compte à rebours avec notifications navigateur et recommandation automatique d'exercice selon votre profil physique.
- **Progression par catégorie** : suivi des points et minutes actives par zone avec proposition d'augmenter de **+1 point** (*Oui / Non*) aux paliers atteints.
- **Caméra optionnelle & Coach IA** : caméra coupée par défaut (zéro vidéo enregistrée) reliée à l'API NVIDIA NIM via `.env`.

---

## Lancement en local (Windows)

1. *(Optionnel pour l'IA)* Renseignez `NVIDIA_API_KEY=nvapi-...` dans `.env`.
2. Double-cliquez sur **`lancer-appli.bat`** (ou exécutez `start-local.ps1`).
3. Ouvrez **`http://localhost:8080/`** (les comptes sont sauvegardés dans `data/users.json`).

---

## Hébergement en ligne le plus rapide avec comptes partagés (Vercel + Supabase, gratuit)

### 1. Créer la base de comptes sur Supabase (1 minute)
1. Créez un projet gratuit sur **supabase.com**.
2. Ouvrez **SQL Editor** et exécutez :
   ```sql
   create table if not exists cadence_users (
     email text primary key,
     name text not null,
     password_hash text not null,
     password_salt text not null,
     profile jsonb not null default '{}'::jsonb
   );
   ```
3. Dans **Project Settings → API**, notez `Project URL` et la clé `service_role` (secrète).

### 2. Déployer sur Vercel (2 minutes)
1. Poussez ce dossier sur **GitHub** (`.env` et `data/users.json` sont déjà ignorés par `.gitignore`).
2. Importez le dépôt sur **vercel.com** → *Settings → Environment Variables*, ajoutez :
   - `SUPABASE_URL` = votre Project URL Supabase
   - `SUPABASE_SERVICE_ROLE_KEY` = votre clé `service_role` Supabase
   - `NVIDIA_API_KEY` = votre clé `nvapi-...` *(optionnel)*
   - `FISH_AUDIO_API_KEY` = votre clé API Fish Audio *(optionnel : voix neuronale en direct ; sans elle, la voix navigateur prend le relais)*
   - `FISH_AUDIO_VOICE_ID` = ID d'un modèle vocal Fish Audio *(optionnel)*
3. Cliquez sur **Deploy** : votre site est en ligne en `https://...`, avec les mêmes comptes partagés entre PC et téléphone.
