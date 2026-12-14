#!/usr/bin/env bash
# Donne un nouveau mot de passe à un compte de l'application (admin, manager…).
#   ./reset-password.sh            -> compte « admin »
#   ./reset-password.sh manager    -> compte « manager »
#   ./reset-password.sh --list     -> liste des comptes
# Le mot de passe est affiché une fois ; l'application le chiffre (scrypt) au redémarrage.
set -Eeuo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Lancez ce script en root." >&2; exit 1; }
DB=palmariom
q() { sudo -u postgres psql -d "$DB" -v ON_ERROR_STOP=1 -qtA "$@"; }

if [ "${1:-}" = "--list" ]; then
  q -F ' | ' -c "SELECT username, role, coalesce(full_name, '') FROM public.logins ORDER BY id"
  exit 0
fi
USERNAME="${1:-admin}"
[[ "$USERNAME" =~ ^[A-Za-z0-9._@-]+$ ]] || { echo "Nom de compte invalide : $USERNAME" >&2; exit 1; }
NEW="$(openssl rand -base64 24 | tr -d '/+=lIO0' | cut -c1-14)"

DONE="$(q -v u="$USERNAME" -v p="$NEW" <<'SQL'
UPDATE public.logins SET password = :'p' WHERE username = :'u' RETURNING username;
SQL
)"
[ -n "$DONE" ] || { echo "Compte introuvable : $USERNAME (voir ./reset-password.sh --list)" >&2; exit 1; }

# Redémarrer l'application : elle chiffre le mot de passe et ferme les anciennes sessions.
if command -v pointage >/dev/null; then pointage restart pointage-web >/dev/null; fi
for _ in $(seq 1 30); do
  [ "$(q -v u="$USERNAME" <<'SQL'
SELECT password LIKE 'scrypt$%' FROM public.logins WHERE username = :'u';
SQL
)" = "t" ] && break
  curl -s -o /dev/null "http://127.0.0.1:3000/login" || true; sleep 2
done

echo "Compte        : $USERNAME"
echo "Mot de passe  : $NEW"
echo "(Notez-le maintenant ; changez-le après connexion si vous le souhaitez.)"
