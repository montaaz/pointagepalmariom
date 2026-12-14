#!/usr/bin/env bash
# =============================================================================
#  Palmariom Holding — Pointage & RH : installateur complet
#  Pour un serveur Ubuntu 22.04 / 24.04 ou Debian 12 neuf.
#
#  Installe : PostgreSQL 18, Node.js 22, l'application (Next.js), le service
#  Face ID (Python), Caddy (HTTPS automatique), les services systemd et une
#  sauvegarde quotidienne de la base.
#
#  Utilisation (en root) :
#    git clone https://github.com/montaaz/pointagepalmariom.git /opt/pointagepalmariom
#    cd /opt/pointagepalmariom
#    sudo ./install.sh --domain pointage.exemple.com --email vous@exemple.com \
#                      --db-backup /root/palmariom.dump
#
#  Options :
#    --domain NOM        Nom de domaine (HTTPS automatique). Sans domaine : http://IP
#    --email ADRESSE     Adresse pour le certificat HTTPS (facultatif)
#    --db-backup FICHIER Sauvegarde à restaurer (.dump, .sql ou .sql.gz)
#    --force-restore     Remplace une base qui contient déjà des données
#    --no-face           N'installe pas le service Face ID
#
#  Relancer le script met à jour l'application (après un « git pull ») sans
#  toucher aux données ni aux mots de passe déjà créés.
# =============================================================================
set -Eeuo pipefail

APP_NAME="pointage"
INSTALL_DIR="${INSTALL_DIR:-/opt/pointagepalmariom}"
APP_USER="pointage"
APP_HOME="/var/lib/pointage"
DB_NAME="palmariom"
DB_USER="palmariom"
APP_PORT=3000              # fixe : l'application s'appelle elle-même sur localhost:3000
FACE_PORT=8090
PG_VERSION=18
NODE_MAJOR=22
BACKUP_DIR="/var/backups/pointage"

DOMAIN="${DOMAIN:-}"
EMAIL="${EMAIL:-}"
DB_BACKUP="${DB_BACKUP:-}"
FORCE_RESTORE=0
WITH_FACE=1

# ---------------------------------------------------------------- affichage ---
c_ok=$'\e[32m'; c_warn=$'\e[33m'; c_err=$'\e[31m'; c_b=$'\e[1m'; c_0=$'\e[0m'
step() { echo; echo "${c_b}==> $*${c_0}"; }
ok()   { echo "${c_ok}  ✓ $*${c_0}"; }
warn() { echo "${c_warn}  ! $*${c_0}"; }
die()  { echo "${c_err}  ✗ $*${c_0}" >&2; exit 1; }
trap 'die "Échec à la ligne $LINENO : $BASH_COMMAND"' ERR

# ------------------------------------------------------------------ options ---
while [ $# -gt 0 ]; do
  case "$1" in
    --domain)        DOMAIN="${2:?--domain demande une valeur}"; shift 2 ;;
    --email)         EMAIL="${2:?--email demande une valeur}"; shift 2 ;;
    --db-backup)     DB_BACKUP="${2:?--db-backup demande un fichier}"; shift 2 ;;
    --force-restore) FORCE_RESTORE=1; shift ;;
    --no-face)       WITH_FACE=0; shift ;;
    -h|--help)       sed -n '2,27p' "$0"; exit 0 ;;
    *)               die "Option inconnue : $1 (voir --help)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Lancez ce script en root : sudo ./install.sh"
[ -r /etc/os-release ] && . /etc/os-release
case "${ID:-}" in ubuntu|debian) ;; *) die "Système non pris en charge (${PRETTY_NAME:-inconnu}). Ubuntu ou Debian requis." ;; esac
if [ -n "$DB_BACKUP" ]; then
  DB_BACKUP="$(realpath "$DB_BACKUP")"
  [ -r "$DB_BACKUP" ] || die "Sauvegarde introuvable : $DB_BACKUP"
fi
export DEBIAN_FRONTEND=noninteractive
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$SRC_DIR/package.json" ] && [ -f "$SRC_DIR/db/schema.sql" ] || die "Lancez le script depuis le dossier du projet."

echo "${c_b}Installation de Pointage Palmariom sur ${PRETTY_NAME}${c_0}"
echo "  Dossier : $INSTALL_DIR   Domaine : ${DOMAIN:-aucun (http://IP)}   Sauvegarde : ${DB_BACKUP:-aucune}"

# ------------------------------------------------------------ 1. paquets ---
step "1/10 Paquets système"
apt-get update -qq
apt-get install -y -qq curl ca-certificates gnupg git rsync openssl build-essential \
  python3 python3-venv python3-pip postgresql-common debian-keyring debian-archive-keyring \
  apt-transport-https cron >/dev/null
ok "paquets de base installés"

# Petite machine : de la mémoire d'échange évite l'échec de la compilation Next.js.
if [ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -lt 3000 ] && ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ok "mémoire d'échange de 2 Go ajoutée (moins de 3 Go de RAM)"
fi

# ---------------------------------------------------------- 2. PostgreSQL ---
step "2/10 PostgreSQL $PG_VERSION"
if ! dpkg -s "postgresql-$PG_VERSION" >/dev/null 2>&1; then
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
  apt-get install -y -qq "postgresql-$PG_VERSION" >/dev/null
fi
systemctl enable --now postgresql >/dev/null
ok "$(sudo -u postgres psql -tAc 'select version()' | cut -d, -f1)"

# ------------------------------------------------------------- 3. Node.js ---
step "3/10 Node.js $NODE_MAJOR"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
ok "node $(node -v), npm $(npm -v)"

# --------------------------------------------------------------- 4. Caddy ---
step "4/10 Caddy (serveur web, HTTPS)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' -o /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
ok "$(caddy version | cut -d' ' -f1)"

# ------------------------------------------------ 5. utilisateur & fichiers ---
step "5/10 Utilisateur système et fichiers de l'application"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_HOME" --create-home --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$INSTALL_DIR" "$APP_HOME"
if [ "$SRC_DIR" != "$INSTALL_DIR" ]; then
  rsync -a --delete --exclude .git --exclude .env --exclude node_modules --exclude .next \
    --exclude face-service/venv --exclude face-service/models "$SRC_DIR"/ "$INSTALL_DIR"/
  ok "projet copié dans $INSTALL_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$INSTALL_DIR" "$APP_HOME"
# Le dépôt appartient maintenant à « $APP_USER » : root doit pouvoir continuer à faire « git pull ».
[ -d "$INSTALL_DIR/.git" ] && { git config --system --get-all safe.directory 2>/dev/null | grep -qxF "$INSTALL_DIR" || git config --system --add safe.directory "$INSTALL_DIR"; }
ok "utilisateur « $APP_USER »"

# ------------------------------------------------------------ 6. réglages ---
step "6/10 Fichier de réglages (.env)"
ENV_FILE="$INSTALL_DIR/.env"
getenv() { grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- || true; }
if [ -f "$ENV_FILE" ]; then
  DB_PASS="$(getenv DATABASE_URL | sed -E 's#^[^:]+://[^:]+:([^@]+)@.*#\1#')"
  MACHINE_KEY="$(getenv MACHINE_API_KEY)"; FACE_KEY="$(getenv FACE_SERVICE_KEY)"
  ok "réglages existants conservés"
fi
DB_PASS="${DB_PASS:-$(openssl rand -hex 24)}"
MACHINE_KEY="${MACHINE_KEY:-$(openssl rand -hex 32)}"
FACE_KEY="${FACE_KEY:-$(openssl rand -hex 32)}"
INSECURE=""; [ -z "$DOMAIN" ] && INSECURE="ESPACE_INSECURE_COOKIES=1"
cat > "$ENV_FILE" <<EOF
# Généré par install.sh — ne pas publier ce fichier.
NODE_ENV=production
TZ=Africa/Tunis
DATABASE_URL=postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME
NEXT_PUBLIC_API_URL=http://127.0.0.1:$APP_PORT
# Clé de la pointeuse / synchronisation automatique (en-tête x-machine-key)
MACHINE_API_KEY=$MACHINE_KEY
FACE_SERVICE_URL=http://127.0.0.1:$FACE_PORT
FACE_SERVICE_KEY=$FACE_KEY
FACE_THRESHOLD=0.42
$INSECURE
EOF
chown "$APP_USER:$APP_USER" "$ENV_FILE"; chmod 600 "$ENV_FILE"
ok "$ENV_FILE (lisible seulement par « $APP_USER »)"

# ----------------------------------------------------- 7. base de données ---
step "7/10 Base de données « $DB_NAME »"
psql_su() { sudo -u postgres psql -v ON_ERROR_STOP=1 -qtA "$@"; }
psql_su -c "DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$DB_USER') THEN CREATE ROLE $DB_USER LOGIN; END IF;
END \$\$;"
psql_su -c "ALTER ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASS';"
db_exists() { [ "$(psql_su -c "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'")" = "1" ]; }
db_tables() { psql_su -d "$DB_NAME" -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"; }
create_db() { psql_su -c "CREATE DATABASE $DB_NAME OWNER $DB_USER ENCODING 'UTF8' TEMPLATE template0;"; }
db_exists || create_db

as_app_db() { PGPASSWORD="$DB_PASS" "$@" -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME"; }
restore_backup() {
  case "$DB_BACKUP" in
    *.dump|*.backup)
      as_app_db pg_restore --no-owner --no-privileges --exit-on-error < "$DB_BACKUP" ;;
    *.sql.gz|*.sql)
      # Lignes réservées au super-utilisateur ou à une autre version : retirées.
      { case "$DB_BACKUP" in *.gz) gzip -dc "$DB_BACKUP" ;; *) cat "$DB_BACKUP" ;; esac; } \
        | sed -E '/^\\(un)?restrict /d; /^ALTER [A-Z ]+ OWNER TO /d; /^(GRANT|REVOKE) /d; /^COMMENT ON EXTENSION /d; /^CREATE EXTENSION IF NOT EXISTS plpgsql/d' \
        | as_app_db psql -v ON_ERROR_STOP=1 -q >/dev/null ;;
    *) die "Format de sauvegarde inconnu : $DB_BACKUP (.dump, .sql ou .sql.gz)" ;;
  esac
}

FIRST_ADMIN_PASS=""
TABLES="$(db_tables)"
if [ -n "$DB_BACKUP" ]; then
  if [ "$TABLES" -gt 0 ] && [ "$FORCE_RESTORE" -ne 1 ]; then
    warn "La base contient déjà $TABLES tables : sauvegarde NON restaurée (ajoutez --force-restore pour la remplacer)."
  else
    if [ "$TABLES" -gt 0 ]; then
      SAFETY="$BACKUP_DIR/avant-restauration-$(date +%F-%H%M).dump"
      mkdir -p "$BACKUP_DIR" && chown postgres:postgres "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"
      sudo -u postgres pg_dump -Fc "$DB_NAME" > "$SAFETY"
      ok "base actuelle sauvegardée : $SAFETY"
      systemctl stop "$APP_NAME-web" 2>/dev/null || true
      psql_su -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB_NAME' AND pid <> pg_backend_pid();" >/dev/null
      psql_su -c "DROP DATABASE $DB_NAME;"
      create_db
    fi
    restore_backup
    ok "sauvegarde restaurée : $(db_tables) tables"
  fi
elif [ "$TABLES" -eq 0 ]; then
  PGOPTIONS="-c client_min_messages=error" as_app_db psql -v ON_ERROR_STOP=1 -q -f "$INSTALL_DIR/db/schema.sql" >/dev/null
  # Remplace le mot de passe par défaut du schéma ; l'application le chiffre (scrypt) au démarrage.
  FIRST_ADMIN_PASS="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
  as_app_db psql -v ON_ERROR_STOP=1 -q -c "UPDATE public.logins SET password = '$FIRST_ADMIN_PASS' WHERE username = 'admin';"
  ok "base neuve créée (schéma + compte admin)"
else
  ok "base existante conservée ($TABLES tables)"
fi

# ---------------------------------------------------------- 8. compilation ---
step "8/10 Compilation de l'application (quelques minutes)"
as_app() { sudo -u "$APP_USER" -H bash -c "cd '$INSTALL_DIR' && $*"; }
as_app "npm ci --no-audit --no-fund --loglevel=error"
as_app "set -a && . ./.env && set +a && npm run build" > /tmp/pointage-build.log 2>&1 \
  || { tail -40 /tmp/pointage-build.log; die "La compilation a échoué (journal complet : /tmp/pointage-build.log)"; }
ok "application compilée"

if [ "$WITH_FACE" -eq 1 ]; then
  as_app "cd face-service && python3 -m venv venv && ./venv/bin/pip install -q --upgrade pip && ./venv/bin/pip install -q -r requirements.txt && ./get_models.sh >/dev/null"
  ok "service Face ID prêt (modèles OpenCV téléchargés)"
fi

# ----------------------------------------------------- 9. services systemd ---
step "9/10 Services (démarrage automatique)"
cat > "/etc/systemd/system/$APP_NAME-web.service" <<EOF
[Unit]
Description=Pointage Palmariom — application web
After=network-online.target postgresql.service
Wants=network-online.target postgresql.service

[Service]
Type=simple
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$INSTALL_DIR
EnvironmentFile=$INSTALL_DIR/.env
ExecStart=$INSTALL_DIR/node_modules/.bin/next start -H 127.0.0.1 -p $APP_PORT
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
if [ "$WITH_FACE" -eq 1 ]; then
cat > "/etc/systemd/system/$APP_NAME-face.service" <<EOF
[Unit]
Description=Pointage Palmariom — service Face ID
After=network-online.target

[Service]
Type=simple
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$INSTALL_DIR/face-service
EnvironmentFile=$INSTALL_DIR/.env
ExecStart=$INSTALL_DIR/face-service/venv/bin/uvicorn main:app --host 127.0.0.1 --port $FACE_PORT
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
fi
systemctl daemon-reload
systemctl enable "$APP_NAME-web" >/dev/null 2>&1 && systemctl restart "$APP_NAME-web"
if [ "$WITH_FACE" -eq 1 ]; then systemctl enable "$APP_NAME-face" >/dev/null 2>&1 && systemctl restart "$APP_NAME-face"; fi

# Serveur web : HTTPS automatique avec un domaine, sinon http sur le port 80.
[ -f /etc/caddy/Caddyfile ] && ! grep -q 'pointage-palmariom' /etc/caddy/Caddyfile \
  && cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.avant-pointage-$(date +%F-%H%M)"
{
  echo "# pointage-palmariom — généré par install.sh"
  [ -n "$EMAIL" ] && printf '{\n\temail %s\n}\n\n' "$EMAIL"
  echo "${DOMAIN:-:80} {"
  echo "	encode zstd gzip"
  echo "	request_body {"
  echo "		max_size 20MB"
  echo "	}"
  echo "	reverse_proxy 127.0.0.1:$APP_PORT"
  echo "}"
} > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || die "Configuration Caddy invalide (/etc/caddy/Caddyfile)"
systemctl enable caddy >/dev/null 2>&1 && systemctl reload-or-restart caddy

if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null && ok "pare-feu : ports 80 et 443 ouverts"
fi

# Sauvegarde quotidienne à 2 h 30, gardée 14 jours.
mkdir -p "$BACKUP_DIR" && chown postgres:postgres "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"
cat > /etc/cron.d/pointage-backup <<EOF
30 2 * * * postgres pg_dump -Fc $DB_NAME > $BACKUP_DIR/$DB_NAME-\$(date +\%F).dump && find $BACKUP_DIR -name '$DB_NAME-*.dump' -mtime +14 -delete
EOF
ok "sauvegarde quotidienne dans $BACKUP_DIR"

# --------------------------------------------------------- 10. vérification ---
step "10/10 Vérification"
for _ in $(seq 1 60); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$APP_PORT/login" || true)"
  [ "$code" = "200" ] && break; sleep 2
done
[ "${code:-}" = "200" ] || { journalctl -u "$APP_NAME-web" -n 30 --no-pager; die "L'application ne répond pas (journalctl -u $APP_NAME-web)"; }
ok "application en ligne"
if [ "$WITH_FACE" -eq 1 ]; then
  systemctl is-active --quiet "$APP_NAME-face" && ok "service Face ID actif" || warn "service Face ID arrêté : journalctl -u $APP_NAME-face"
fi

IP="$(curl -4fs --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')"
URL="${DOMAIN:+https://$DOMAIN}"; URL="${URL:-http://$IP}"
echo
echo "${c_ok}${c_b}Installation terminée.${c_0}"
echo "  Adresse        : $URL"
if [ -n "$FIRST_ADMIN_PASS" ]; then
  echo "  Connexion      : admin / $FIRST_ADMIN_PASS   ${c_warn}(notez-le, il ne sera plus affiché ; changez-le après la 1re connexion)${c_0}"
fi
echo "  Réglages       : $ENV_FILE"
echo "  Journaux       : journalctl -u $APP_NAME-web -f"
echo "  Sauvegardes    : $BACKUP_DIR"
echo "  Mise à jour    : cd $INSTALL_DIR && git pull && sudo ./install.sh${DOMAIN:+ --domain $DOMAIN}"
[ -z "$DOMAIN" ] && warn "Sans domaine (https), Face ID et la caméra du téléphone ne fonctionnent pas. Relancez avec --domain quand le DNS pointe vers $IP."
exit 0
