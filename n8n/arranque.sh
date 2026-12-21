#!/bin/sh
# Arranque del n8n de Ingeref en Railway.
# La primera vez (base de n8n vacia) carga la credencial de Postgres de la base del CRM e importa
# los workflows. Despues no toca nada: lo que se edite en n8n queda como esta.
set -e

if ! n8n list:workflow 2>/dev/null | grep -q "Ingeref - Agente"; then
  echo "[ingeref] Primera vez: credencial y workflows"
  cat > /tmp/cred.json <<EOF
[{"id":"INGEREF_DB","name":"Ingeref DB","type":"postgres","data":{
  "host":"$CRM_PGHOST","port":$CRM_PGPORT,"database":"$CRM_PGDATABASE",
  "user":"$CRM_PGUSER","password":"$CRM_PGPASSWORD","ssl":"disable","allowUnauthorizedCerts":false}}]
EOF
  n8n import:credentials --input=/tmp/cred.json
  rm -f /tmp/cred.json
  for f in alerta-de-errores agente recontactos; do
    n8n import:workflow --input=/ingeref/workflows/$f.json
  done
  echo "[ingeref] Listo. Publicar los workflows desde n8n una vez cargadas las cuentas de Meta."
fi

exec n8n start
