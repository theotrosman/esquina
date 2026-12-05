#!/usr/bin/env bash
# Genera, una por una, todas las zonas de config/cola.txt que todavía no tienen datos
# (CABA → conurbano → resto de Argentina → países limítrofes) y sube los avances al repo.
# No usa IA: es el pipeline de datos de siempre. Se puede cortar y volver a correr: retoma donde quedó.
#
#   ./scripts/generar-todo.sh                    # todo
#   LIMITE_MB=3000 POR_COMMIT=5 ./scripts/generar-todo.sh
#   caffeinate -i nohup ./scripts/generar-todo.sh > logs/generar.log 2>&1 &   # en segundo plano (macOS)
set -u
cd "$(dirname "$0")/.."
PY="$PWD/.venv/bin/python"; [ -x "$PY" ] || PY=python3
LIMITE_MB=${LIMITE_MB:-2500}    # tope de tamaño de web/data (GitHub y Vercel tienen límites)
POR_COMMIT=${POR_COMMIT:-3}     # zonas por commit
PAUSA=${PAUSA:-15}              # segundos entre zonas, para no saturar Overpass
mkdir -p logs

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

subir() {
  local msg="$1"
  (cd pipeline && "$PY" -m esquina_pipeline config >/dev/null 2>&1 && "$PY" -m esquina_pipeline reporte >/dev/null 2>&1)
  git add web/data config datos docs/reporte.md docs/img 2>/dev/null
  if git diff --cached --quiet; then return 0; fi
  git commit -q -m "$msg"
  for intento in 1 2 3; do
    git pull -q --rebase --autostash -X theirs && git push -q && { log "subido: $msg"; return 0; }
    log "push falló (intento $intento), reintento en 30 s"; sleep 30
  done
}

if [ ! -s config/cola.txt ]; then
  log "armando la cola de zonas (CABA, AMBA, Argentina, limítrofes)…"
  (cd pipeline && "$PY" -m esquina_pipeline cola)
  subir "Configuración: cola de zonas a generar"
fi

total=$(grep -c . config/cola.txt); hechas=0; tanda=()
log "zonas en la cola: $total"
while read -r id; do
  [ -z "$id" ] && continue
  hechas=$((hechas + 1))
  [ -f "web/data/$id/calles.json" ] && continue
  [ -f "config/ciudades/$id.yaml" ] || continue
  tam=$(du -sm web/data | cut -f1)
  if [ "$tam" -ge "$LIMITE_MB" ]; then log "tope de ${LIMITE_MB} MB alcanzado (${tam} MB). Paro acá."; break; fi
  log "($hechas/$total) generando $id"
  if (cd pipeline && "$PY" -m esquina_pipeline ciudad "$id") >> logs/zonas.log 2>&1; then
    tanda+=("$id")
  else
    log "falló $id (ver logs/zonas.log); sigo con la próxima"
    rm -rf "web/data/$id"
  fi
  if [ ${#tanda[@]} -ge "$POR_COMMIT" ]; then
    subir "Datos: ${tanda[*]}"; tanda=()
  fi
  sleep "$PAUSA"
done < config/cola.txt
[ ${#tanda[@]} -gt 0 ] && subir "Datos: ${tanda[*]}"
log "listo."
