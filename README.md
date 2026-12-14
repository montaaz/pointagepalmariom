# Palmariom Holding — Gestion des Employés

Plateforme RH (pointage, planning, paie, avances) pour Palmariom Holding.

## Installation sur un serveur (production)

Serveur **Ubuntu 22.04 / 24.04 ou Debian 12** neuf, en **root**. Un seul script installe tout : PostgreSQL 18,
Node.js 22, PM2, l'application, le service Face ID, Caddy (serveur web), et une sauvegarde quotidienne de la base.

```bash
apt-get update && apt-get install -y git
git clone https://github.com/montaaz/pointagepalmariom.git /opt/pointagepalmariom
cd /opt/pointagepalmariom
./install.sh
```

- Le script demande **la clé de la sauvegarde** (une seule fois) : la base fournie dans `db/backup/` est chiffrée
  et restaurée avec toutes les données. Entrée vide (ou `./install.sh --fresh`) = base vide, et le mot de passe
  `admin` s'affiche à la fin.
- L'application répond ensuite sur **`http://IP-du-serveur`**.
- **Plus tard, avec un domaine** : `./install.sh --domain pointage.exemple.com` (HTTPS automatique ; le DNS doit
  pointer vers le serveur). Face ID et la caméra du téléphone exigent https.
- **Mise à jour** : `cd /opt/pointagepalmariom && git pull && ./install.sh` (données, mots de passe et `.env`
  conservés).

**Mot de passe oublié** (compte de l'application) : `./reset-password.sh` (compte `admin`),
`./reset-password.sh manager`, ou `./reset-password.sh --list` pour voir les comptes. Le nouveau mot de passe
s'affiche une fois. Les accès des employés se réinitialisent ensuite depuis la page **Congés & Accès**.

Gestion (PM2) : `pointage ls`, `pointage logs`, `pointage restart all`. Applications PM2 : `pointage-web`
(port 3000, local) et `pointage-face` (port 8090, local), relancées automatiquement au démarrage du serveur.
Sauvegardes quotidiennes : `/var/backups/pointage` (14 jours).

## Démarrage (développement)

```bash
npm install
# base de données : crée la base `palmariom`, le schéma, les index et le compte admin
psql -h localhost -U postgres -f db/create_database.sql
psql -h localhost -U postgres -d palmariom -f db/schema.sql
npm run dev
```

`.env` :

```
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/palmariom
```

## Modules (AxiomTech)

L'application est vendue par modules. Le catalogue (noms, prix, pages) est dans `lib/modules.ts`.

- **Projet de base — 4 000 DT HT (paiement unique)** : tout ce que fait l'application aujourd'hui (tableau de bord, présences, employés, planning, paie et fiches de paie, avances, réclamations, chiffres de paie, administration). Toujours actif.
- **Modules payants** : les nouveaux modules développés ensuite. Verrouillés tant qu'un fichier module n'est pas installé.

### Vendre un module à un client

1. Le client ouvre **Modules** et vous envoie son *identifiant d'installation*.
2. Vous émettez un fichier module signé :

   ```bash
   node tools/axiom-license.mjs issue --client "Nom du client" --install <identifiant> \
        --modules conges --months 0
   ```

3. Le client dépose le fichier `.axmod` sur la page **Modules** : le module est actif immédiatement.

La clé privée de signature est dans `~/.axiomtech/license-private.pem` (créée par `keygen`). Elle ne doit **jamais**
être livrée à un client ni commitée : quiconque la possède peut fabriquer des fichiers modules. Sauvegardez-la.

### Ajouter un nouveau module

1. Développer ses pages sous une nouvelle route (ex. `app/conges/`).
2. L'ajouter dans `lib/modules.ts` (`tier: "paid"`, prix, `routes`), et ses opérations API dans `OPERATION_MODULES`.
3. L'ajouter au menu dans `components/sidebar.tsx`.
4. Livrer la mise à jour, puis émettre un fichier `.axmod` contenant sa clé.

## Espace employé (pointage, planning, congés, Face ID)

Chaque employé ouvre **`/espace`** sur son téléphone : présences du mois (jours présents, retards, absences, heures),
planning (semaine type + 14 prochains jours), demandes de congé avec solde, profil.

- **Accès** : page **Congés & Accès** (admin / gérant) → *Créer l'accès*. L'identifiant et un mot de passe provisoire
  s'affichent une seule fois ; l'employé choisit son mot de passe à la première connexion. Il peut aussi se connecter
  avec son numéro de téléphone.
- **Congés** : l'employé envoie sa demande, le responsable approuve (payé / non payé) ou refuse. Un congé approuvé est
  écrit dans la paie comme une correction manuelle (`updated = TRUE`) et dans `absents` (`Manual: Congé …`).
- **Face ID** : activé par l'employé dans *Profil* (mot de passe redemandé). Fonctionne seulement sur un téléphone où
  il s'est déjà connecté avec son mot de passe. Seule une signature de 128 nombres est gardée, pas la photo.
- **Sécurité** : mots de passe hachés (scrypt), sessions en cookie `HttpOnly`, blocage 15 min après 5 erreurs, toutes
  les réponses limitées à l'employé connecté (`app/api/espace`). La page Congés & Accès exige une session serveur
  (`app/api/admin/espace`) : se reconnecter une fois après la mise à jour.

Tables : `employee_accounts`, `employee_sessions`, `admin_sessions`, `leave_requests`, colonne `users.conge_jours`
(créées automatiquement, aussi dans `db/schema.sql`).

### Service Face ID (FastAPI)

```bash
cd face-service
python3 -m venv venv && ./venv/bin/pip install -r requirements.txt
./get_models.sh                      # modèles OpenCV gratuits (YuNet + SFace, ~39 Mo)
FACE_SERVICE_KEY=<clé> ./venv/bin/uvicorn main:app --host 127.0.0.1 --port 8090
```

Dans `.env` de l'application : `FACE_SERVICE_URL=http://127.0.0.1:8090`, `FACE_SERVICE_KEY=<même clé>`,
facultatif `FACE_THRESHOLD=0.42`. Sans ce service, la connexion par mot de passe continue de fonctionner.
La caméra du téléphone exige une adresse **https**.

## Sécurité de la partie administration

- **Toute l'API (`/api/graphql`) exige une session ouverte** : cookie serveur `pa_session` (12 h), créé par la page
  de connexion. Sans session : `UNAUTHENTICATED`, et l'interface renvoie à `/login`. Seules deux opérations restent
  publiques (`login`, `getModules`), celles dont l'écran de connexion a besoin.
- **Mots de passe hachés** (scrypt) dans `logins.password`. Les anciens mots de passe en clair sont convertis
  automatiquement au premier démarrage. Un mot de passe : 8 caractères minimum ; plus de mot de passe par défaut
  égal à l'identifiant.
- **Rôles** : la gestion des comptes, des licences de modules et la suppression d'un employé sont réservées au rôle
  `admin` ; un compte `user` ne peut que consulter. Le nom inscrit dans le journal vient de la session, plus de
  l'en-tête envoyé par la page.
- **Essais limités** : 8 mots de passe faux sur un compte (ou 30 depuis une même adresse) = 15 minutes d'attente.
- Un compte bloqué, supprimé ou dont le mot de passe change est déconnecté partout.
- Requêtes venant d'un autre site refusées ; en-têtes `X-Frame-Options`, `nosniff`, `Referrer-Policy`.
- **Pointeuse / synchronisation automatique** : `MACHINE_API_KEY=<clé longue>` dans `.env`, et l'en-tête
  `x-machine-key` côté script (`db/sync_demo.sh`). Cette clé n'ouvre que `syncAttendance` et `initPayrollMonth`.
- En production (`NODE_ENV=production`) la description de l'API (introspection) est fermée.

Reste à faire avant une mise en ligne : https (obligatoire, les cookies passent alors en `Secure`), et les
permissions fines par page (`logins.permissions`) ne sont encore appliquées que par l'interface.

## Demande du client (notes « Pointeuse T.C »)

- **Planning Excel** (`/planning`) : télécharger la feuille (planning actuel), la remplir, l'importer chaque samedi.
  Cellules : `Repos`, `Matin`, `Soir` ou des horaires `08:00-16:00` ; case vide = pas de changement. L'import fait par
  un administrateur ou un gérant s'applique tout de suite. Un employé peut demander depuis son téléphone à changer un
  jour (Planning → « Demander un changement ») : la demande attend la validation du gérant de son équipe.
  Code : `lib/planning.ts`, table `planning_changes`.
- **Rapport mensuel** (`/rapport`) : par employé, jours travaillés, absences, heures de retard, congés validés,
  maladie ; export Excel et impression. Mêmes chiffres que l'espace de l'employé (`monthView` dans `lib/espace.ts`).
- **Maladie** : la demande de congé maladie exige le certificat médical (photo ou PDF, 4 Mo), visible par le
  responsable de l'équipe et par l'administrateur.
- **Accès par équipe** : Congés & Accès → *Comptes & équipes* limite un compte « gérant » à certaines équipes
  (`logins.departments`). Cette limite s'applique aux pages Congés & Accès, Planning Excel et Rapport mensuel.
