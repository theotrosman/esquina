# Atajos para trabajar con Esquina. `make` sin argumentos muestra la ayuda.
PY ?= .venv/bin/python

.PHONY: ayuda servir test entorno datos ciudad vivo barrios generar-todo
ayuda:
	@echo "make servir            # abre la web en http://localhost:5173"
	@echo "make test              # tests del motor (Node) y del pipeline (Python)"
	@echo "make entorno           # crea .venv con las dependencias del pipeline"
	@echo "make ciudad ID=<id>    # genera los datos de una zona (config/ciudades/<id>.yaml)"
	@echo "make vivo              # noticias, clima y reporte"
	@echo "make barrios           # crea los YAML de barrios de CABA y partidos del AMBA"
	@echo "make generar-todo      # genera toda la cola (CABA → AMBA → Argentina → limítrofes) y sube los avances"

servir:
	python3 -m http.server 5173 -d web

test:
	node --test tests/*.test.mjs
	$(PY) -m unittest discover -s pipeline/tests

entorno:
	python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt

ciudad:
	cd pipeline && ../$(PY) -m esquina_pipeline ciudad $(ID)

vivo:
	cd pipeline && ../$(PY) -m esquina_pipeline vivo

barrios:
	cd pipeline && ../$(PY) -m esquina_pipeline barrios

generar-todo:
	./scripts/generar-todo.sh
