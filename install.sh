#!/usr/bin/env bash
# =============================================================================
#  Palmarium Holding — Pointage & RH : installateur complet
#  Pour un serveur Ubuntu 22.04 / 24.04 ou Debian 12 neuf.
#
#  Installe : PostgreSQL 18, Node.js 22, PM2, l'application (Next.js), le
#  service Face ID (Python), nginx + lego (serveur web, HTTPS Let's Encrypt)
#  et une sauvegarde quotidienne
#  de la base. La sauvegarde chiffrée du dépôt (db/backup) est restaurée : le
#  script demande sa clé une seule fois.
#
#  Utilisation (en root, sans autre option) :
#    apt-get update && apt-get install -y git
#    git clone https://github.com/montaaz/pointagepalmariom.git /opt/pointagepalmariom
#    cd /opt/pointagepalmariom
#    ./install.sh
#
#  Options (toutes facultatives) :
#    --domain NOM        Nom de domaine (HTTPS Let's Encrypt, validé par le port 443). Retenu pour les
#                        prochaines exécutions ; --domain none l'oublie. Sans domaine : http://IP
#    --email ADRESSE     Adresse pour le certificat HTTPS (avis d'expiration)
#    --fresh             Base vide (n'utilise pas la sauvegarde du dépôt)
#    --db-backup FICHIER Autre sauvegarde à restaurer (.dump, .dump.enc, .sql, .sql.gz)
#    --force-restore     Remplace une base qui contient déjà des données
#    --no-face           N'installe pas le service Face ID
#  La clé de la sauvegarde peut aussi être donnée ainsi : BACKUP_KEY=... ./install.sh
#
#  Relancer le script met à jour l'application (après un « git pull ») sans
#  toucher aux données ni aux mots de passe déjà créés.
#
#  Gérer l'application ensuite : pointage ls | pointage logs | pointage restart all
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
FRESH=0
BACKUP_KEY="${BACKUP_KEY:-}"
BUNDLED_BACKUP="db/backup/palmariom.dump.enc"
ENC_OPTS=(-aes-256-cbc -pbkdf2 -iter 200000 -md sha256)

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
    --fresh)         FRESH=1; shift ;;
    -h|--help)       sed -n '2,34p' "$0"; exit 0 ;;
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
export BACKUP_KEY
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -f "$SRC_DIR/package.json" ] && [ -f "$SRC_DIR/db/schema.sql" ] || die "Lancez le script depuis le dossier du projet."

# Domaine retenu d'une exécution précédente (PUBLIC_DOMAIN dans .env).
if [ -z "$DOMAIN" ] && [ -f "$INSTALL_DIR/.env" ]; then
  DOMAIN="$(grep -m1 '^PUBLIC_DOMAIN=' "$INSTALL_DIR/.env" | cut -d= -f2- || true)"
fi
if [ -z "$EMAIL" ] && [ -f "$INSTALL_DIR/.env" ]; then
  EMAIL="$(grep -m1 '^CERT_EMAIL=' "$INSTALL_DIR/.env" | cut -d= -f2- || true)"
fi
[ "$DOMAIN" = "none" ] && DOMAIN=""
DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%%/*}"; DOMAIN="${DOMAIN,,}"
if [ -n "$DOMAIN" ] && ! [[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then
  die "Nom de domaine invalide : $DOMAIN"
fi

# Sauvegarde fournie avec le dépôt, sauf --fresh ou --db-backup.
if [ -z "$DB_BACKUP" ] && [ "$FRESH" -eq 0 ] && [ -f "$SRC_DIR/$BUNDLED_BACKUP" ]; then
  DB_BACKUP="$SRC_DIR/$BUNDLED_BACKUP"
fi
[ "$FRESH" -eq 1 ] && DB_BACKUP=""

# Base déjà remplie (nouvelle exécution) : rien à restaurer, la clé n'est pas demandée.
if [ -n "$DB_BACKUP" ] && [ "$FORCE_RESTORE" -eq 0 ] && command -v psql >/dev/null \
   && [ "$(sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" 2>/dev/null)" = "1" ] \
   && [ "$(sudo -u postgres psql -d "$DB_NAME" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'" 2>/dev/null)" -gt 0 ]; then
  DB_BACKUP=""
fi

# Bonne clé = le début déchiffré est l'en-tête d'une sauvegarde PostgreSQL (« PGDMP »).
key_ok() { local head; head="$(BACKUP_KEY="$1" openssl enc -d "${ENC_OPTS[@]}" -pass env:BACKUP_KEY -in "$DB_BACKUP" 2>/dev/null | head -c 5 || true)"; [ "$head" = "PGDMP" ]; }
case "$DB_BACKUP" in *.enc)
  command -v openssl >/dev/null || { apt-get update -qq && apt-get install -y -qq openssl >/dev/null; }
  if [ -n "$BACKUP_KEY" ]; then
    key_ok "$BACKUP_KEY" || die "BACKUP_KEY ne correspond pas à la sauvegarde."
  elif [ -t 0 ]; then
    for try in 1 2 3; do
      read -r -s -p "Clé de la sauvegarde de la base (Entrée vide = base vide) : " BACKUP_KEY; echo
      if [ -z "$BACKUP_KEY" ]; then DB_BACKUP=""; warn "pas de clé : une base vide sera créée"; break; fi
      key_ok "$BACKUP_KEY" && { ok "clé correcte"; break; }
      warn "clé incorrecte ($try/3)"; BACKUP_KEY=""
      [ "$try" -eq 3 ] && die "Clé incorrecte. Relancez ./install.sh, ou ./install.sh --fresh pour une base vide."
    done
  else
    die "La sauvegarde est chiffrée : lancez BACKUP_KEY=... ./install.sh (ou --fresh pour une base vide)."
  fi
esac

echo "${c_b}Installation de Pointage Palmarium sur ${PRETTY_NAME}${c_0}"
echo "  Dossier : $INSTALL_DIR   Domaine : ${DOMAIN:-aucun (http://IP)}   Sauvegarde : ${DB_BACKUP:+${DB_BACKUP##*/}}${DB_BACKUP:-aucune}"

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
command -v pm2 >/dev/null || npm install -g pm2@latest --no-audit --no-fund --loglevel=error >/dev/null
ok "node $(node -v), npm $(npm -v), pm2 $(pm2 -v 2>/dev/null | tail -1)"

# ---------------------------------------------------- 4. nginx + lego -----
step "4/10 nginx + lego (serveur web, HTTPS)"
if systemctl is-enabled caddy >/dev/null 2>&1 || systemctl is-active --quiet caddy 2>/dev/null; then
  systemctl disable --now caddy >/dev/null 2>&1 || true
  ok "Caddy arrêté (remplacé par nginx)"
fi
dpkg -s nginx lego >/dev/null 2>&1 || apt-get install -y -qq nginx lego >/dev/null
ok "$(nginx -v 2>&1 | sed 's#.*: ##'), lego $(lego --version 2>&1 | grep -o -m1 '[0-9][0-9.]*' | head -1)"

# Serveur web : nginx devant l'application. http://IP reste ouvert (réseau, Tailscale) ;
# avec un domaine, lego demande le certificat Let's Encrypt et nginx passe en https.
WEBROOT=/var/www/certbot
mkdir -p "$WEBROOT/.well-known/acme-challenge" /etc/nginx/snippets
cat > /etc/nginx/snippets/pointage-proxy.conf <<'EOF'
# pointage-palmariom — généré par install.sh
client_max_body_size 20m;
location /.well-known/acme-challenge/ { root /var/www/certbot; default_type text/plain; }
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $pointage_connection;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
}
EOF
CERT_CRT="/etc/lego/certificates/$DOMAIN.crt"; CERT_KEY="/etc/lego/certificates/$DOMAIN.key"
write_nginx() {
  local names="$DOMAIN"
  [ -n "$DOMAIN" ] && [[ "$DOMAIN" != www.* ]] && names="$DOMAIN www.$DOMAIN"
  {
    echo "# pointage-palmariom — généré par install.sh (ne pas modifier : relancer ./install.sh)"
    echo 'map $http_upgrade $pointage_connection { default upgrade; "" close; }'
    echo 'gzip_vary on; gzip_proxied any; gzip_min_length 1024;'
    echo 'gzip_types text/plain text/css application/javascript application/json image/svg+xml application/manifest+json;'
    echo
    echo "server {"
    echo "    listen 80 default_server;"
    echo "    listen [::]:80 default_server;"
    echo "    server_name _;"
    echo "    include snippets/pointage-proxy.conf;"
    echo "}"
    if [ -n "$DOMAIN" ]; then
      if [ -s "$CERT_CRT" ]; then
        echo
        echo "server {"
        echo "    listen 80;"
        echo "    listen [::]:80;"
        echo "    server_name $names;"
        echo "    location /.well-known/acme-challenge/ { root $WEBROOT; default_type text/plain; }"
        echo '    location / { return 301 https://$host$request_uri; }'
        echo "}"
        echo
        echo "server {"
        echo "    listen 443 ssl;"
        echo "    listen [::]:443 ssl;"
        echo "    http2 on;"
        echo "    server_name $names;"
        echo "    ssl_certificate $CERT_CRT;"
        echo "    ssl_certificate_key $CERT_KEY;"
        echo "    ssl_protocols TLSv1.2 TLSv1.3;"
        echo "    ssl_session_cache shared:pointage_ssl:10m;"
        echo "    ssl_session_timeout 1d;"
        echo "    include snippets/pointage-proxy.conf;"
        echo "}"
      else
        echo
        echo "server {"
        echo "    listen 80;"
        echo "    listen [::]:80;"
        echo "    server_name $names;"
        echo "    include snippets/pointage-proxy.conf;"
        echo "}"
      fi
    fi
  } > /etc/nginx/sites-available/pointage
  # nginx < 1.25.1 ne connaît pas « http2 on » : ancienne syntaxe.
  if ! nginx -v 2>&1 | grep -q 'nginx/1\.\(2[5-9]\|[3-9][0-9]\)'; then
    sed -i -e '/^    http2 on;$/d' -e 's/^\(    listen .*443\) ssl;$/\1 ssl http2;/' /etc/nginx/sites-available/pointage
  fi
  ln -sfn /etc/nginx/sites-available/pointage /etc/nginx/sites-enabled/pointage
  rm -f /etc/nginx/sites-enabled/default
  nginx -t >/dev/null 2>&1 || { nginx -t || true; die "Configuration nginx invalide (/etc/nginx/sites-available/pointage)"; }
  systemctl enable nginx >/dev/null 2>&1
  if systemctl is-active --quiet nginx; then systemctl reload nginx; else systemctl restart nginx; fi
}
write_nginx
ok "nginx : http://IP vers l'application"

if [ -n "$DOMAIN" ]; then
  # Certificat Let's Encrypt validé par le port 443 (TLS-ALPN) : le port 80 peut rester fermé.
  LEGO_MAIL="${EMAIL:-admin@$DOMAIN}"
  LEGO_ARGS="--accept-tos --email $LEGO_MAIL --path /etc/lego --tls --domains $DOMAIN"
  [[ "$DOMAIN" != www.* ]] && LEGO_ARGS="$LEGO_ARGS --domains www.$DOMAIN"
  cat > /usr/local/sbin/pointage-cert <<EOF
#!/bin/sh
# pointage-palmariom — généré par install.sh. Obtient / renouvelle le certificat https.
# nginx est arrêté quelques secondes seulement si le certificat expire dans moins de 30 jours.
CRT="$CERT_CRT"
if [ -s "\$CRT" ] && openssl x509 -checkend 2592000 -noout -in "\$CRT" >/dev/null 2>&1; then exit 0; fi
NGINX_443=0; ss -ltn | grep -q ':443 ' && NGINX_443=1
[ "\$NGINX_443" = 1 ] && systemctl stop nginx
if [ -s "\$CRT" ]; then lego $LEGO_ARGS renew --days 30; else lego $LEGO_ARGS run; fi
rc=\$?
systemctl start nginx
exit \$rc
EOF
  chmod 755 /usr/local/sbin/pointage-cert
  cat > /etc/systemd/system/pointage-cert.service <<'EOF'
[Unit]
Description=Pointage : renouvellement du certificat https (Let's Encrypt)
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/pointage-cert
EOF
  cat > /etc/systemd/system/pointage-cert.timer <<'EOF'
[Unit]
Description=Pointage : vérification quotidienne du certificat https
[Timer]
OnCalendar=*-*-* 03:40
RandomizedDelaySec=20m
Persistent=true
[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload && systemctl enable --now pointage-cert.timer >/dev/null 2>&1
  if [ ! -s "$CERT_CRT" ]; then
    # Essai d'abord sur le serveur de test de Let's Encrypt (pas de limite d'échecs).
    STAGING="$(mktemp -d)"
    if lego --server https://acme-staging-v02.api.letsencrypt.org/directory ${LEGO_ARGS/--path \/etc\/lego/--path $STAGING} run >/root/pointage-cert.log 2>&1 \
       && /usr/local/sbin/pointage-cert >>/root/pointage-cert.log 2>&1; then
      ok "certificat Let's Encrypt obtenu pour $DOMAIN"
    else
      warn "certificat impossible pour $DOMAIN : le domaine doit pointer vers ce serveur et le port 443 doit arriver ici depuis Internet (détails : /root/pointage-cert.log)"
    fi
    rm -rf "$STAGING"
  fi
  if [ -s "$CERT_CRT" ]; then
    write_nginx
    ok "https://$DOMAIN actif (renouvellement automatique : pointage-cert.timer)"
  fi
fi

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
# Cookies « Secure » seulement en https ; http://IP reste utilisable sur le réseau.
ESPACE_INSECURE_COOKIES=1
PUBLIC_DOMAIN=$DOMAIN
CERT_EMAIL=$EMAIL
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
    *.enc)
      openssl enc -d "${ENC_OPTS[@]}" -pass env:BACKUP_KEY -in "$DB_BACKUP" \
        | as_app_db pg_restore --no-owner --no-privileges --exit-on-error ;;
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
      sudo -u "$APP_USER" -H pm2 stop pointage-web >/dev/null 2>&1 || true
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
# Compilation dans .next-build : l'application en ligne garde ses fichiers (.next) jusqu'au redémarrage.
as_app "rm -rf .next-build && set -a && . ./.env && set +a && NEXT_DIST_DIR=.next-build npm run build" > /tmp/pointage-build.log 2>&1 \
  || { tail -40 /tmp/pointage-build.log; die "La compilation a échoué (journal complet : /tmp/pointage-build.log)"; }
ok "application compilée"

if [ "$WITH_FACE" -eq 1 ]; then
  as_app "cd face-service && python3 -m venv venv && ./venv/bin/pip install -q --upgrade pip && ./venv/bin/pip install -q -r requirements.txt && ./get_models.sh >/dev/null"
  ok "service Face ID prêt (modèles OpenCV téléchargés)"
fi

# ----------------------------------------------------- 9. services systemd ---
step "9/10 PM2 (démarrage automatique)"
# Anciennes versions de ce script : services systemd remplacés par PM2.
for u in "$APP_NAME-web" "$APP_NAME-face"; do
  if [ -f "/etc/systemd/system/$u.service" ]; then
    systemctl disable --now "$u" >/dev/null 2>&1 || true; rm -f "/etc/systemd/system/$u.service"
  fi
done
systemctl daemon-reload
# Nouvelle version mise en place juste avant le redémarrage. Les fichiers de page de l'ancienne
# version restent servis 14 jours : un téléphone resté ouvert ne tombe pas sur une page d'erreur.
as_app "if [ -d .next-build ]; then rm -rf .next-old; [ -d .next ] && mv .next .next-old; mv .next-build .next; \
  if [ -d .next-old/static ]; then cp -an .next-old/static/. .next/static/ 2>/dev/null || true; fi; rm -rf .next-old; \
  find .next/static -type f -mtime +14 -delete 2>/dev/null || true; fi"
as_app "pm2 delete pointage-web pointage-face >/dev/null 2>&1 || true; pm2 start ecosystem.config.cjs >/dev/null && pm2 save >/dev/null"
# PM2 redémarre tout seul au démarrage du serveur.
pm2 startup systemd -u "$APP_USER" --hp "$APP_HOME" >/dev/null
systemctl enable "pm2-$APP_USER" >/dev/null 2>&1 || true
# « pm2 startup » lancé en root démarre un PM2 root vide (doublon inutile dans « ps ») :
# on l'arrête seulement s'il ne gère aucune application.
if [ "$(pm2 jlist 2>/dev/null | tr -d '[:space:]')" = "[]" ]; then pm2 kill >/dev/null 2>&1 || true; fi
# Raccourci pour root : « pointage ls », « pointage logs », « pointage restart all »…
cat > /usr/local/bin/pointage <<EOF
#!/bin/sh
# Gestion de l'application (PM2 de l'utilisateur $APP_USER). Sans argument : liste.
cd "$INSTALL_DIR" && exec sudo -u "$APP_USER" -H pm2 "\${@:-ls}"
EOF
chmod 755 /usr/local/bin/pointage
ok "application et Face ID lancés par PM2 (commande : pointage ls)"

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
[ "${code:-}" = "200" ] || { as_app "pm2 logs pointage-web --lines 30 --nostream" || true; die "L'application ne répond pas (pointage logs pointage-web)"; }
ok "application en ligne"
if [ "$WITH_FACE" -eq 1 ]; then
  for _ in $(seq 1 15); do curl -fs "http://127.0.0.1:$FACE_PORT/health" >/dev/null && break; sleep 2; done
  curl -fs "http://127.0.0.1:$FACE_PORT/health" >/dev/null && ok "service Face ID actif" || warn "service Face ID arrêté : pointage logs pointage-face"
fi

IP="$(curl -4fs --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')"
URL="http://$IP"; [ -n "$DOMAIN" ] && [ -s "/etc/lego/certificates/$DOMAIN.crt" ] && URL="https://$DOMAIN"
echo
echo "${c_ok}${c_b}Installation terminée.${c_0}"
echo "  Adresse        : $URL"
if [ -n "$FIRST_ADMIN_PASS" ]; then
  echo "  Connexion      : admin / $FIRST_ADMIN_PASS   ${c_warn}(notez-le, il ne sera plus affiché ; changez-le après la 1re connexion)${c_0}"
fi
echo "  Réglages       : $ENV_FILE"
echo "  Gestion        : pointage ls   |   pointage logs   |   pointage restart all"
echo "  Sauvegardes    : $BACKUP_DIR"
echo "  Mise à jour    : cd $INSTALL_DIR && git pull && ./install.sh"
[ -z "$DOMAIN" ] && warn "Sans domaine (https), Face ID et la caméra du téléphone ne fonctionnent pas. Relancez avec --domain quand le DNS pointe vers $IP."
exit 0
