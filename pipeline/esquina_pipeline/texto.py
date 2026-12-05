"""Procesamiento de texto clásico (sin IA): normalización, tokens, n-gramas, similitud,
léxicos de categorías y de tono, y términos distintivos por log-odds."""
import html
import math
import re
import unicodedata

STOPWORDS = set("""
a al algo algun alguna algunas alguno algunos ante antes aqui asi aun aunque bajo bien cada casi como con
contra cual cuales cuando de del desde donde dos el ella ellas ello ellos en entre era eran es esa esas ese eso
esos esta estaba estan estar estas este esto estos fue fueron gran ha habia han hasta hay la las le les lo los mas
me mi mientras muy nada ni no nos nuestra nuestro o otra otras otro otros para pero poco por porque que quien
se sea segun ser si sido sin sobre su sus tambien tan tanto te tiene tienen todo todos tras tu un una unas uno
unos usted ya yo hace hacer dijo dice tras sera seran puede pueden ano anos dia dias hoy ayer manana vez veces
cual tres cuatro cinco mil millones nuevo nueva nuevos nuevas mismo misma primer primera ultimo ultima despues
durante luego desde donde ademas parte tener ver vez sus estas fue sido video fotos foto asi cada solo sola
son vivo hoy este esta estos estas como cuanto cuando ahora tras sigue sigue segun lunes martes miercoles jueves
viernes sabado domingo enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre
que cual nota notas minuto horas hora semana mes meses
""".split())

# Léxicos de categoría: raíces normalizadas (sin tildes, minúsculas). Un artículo suma 1 por raíz encontrada.
CATEGORIAS = {
    "transito": ["corte", "transito", "embotell", "choque", "accidente", "autopista", "piquete", "manifestac",
                 "desvio", "semaforo", "avenida", "vial", "estacionamiento", "acoplado", "camion"],
    "transporte": ["subte", "colectivo", "tren", "sube", "tarifa", "boleto", "linea ", "estacion", "paro de transporte",
                   "premetro", "metrobus", "taxi", "uber", "bicicleta", "ecobici"],
    "comercio": ["comercio", "local", "ventas", "shopping", "inaugur", "cierre", "gastronom", "restaurante", "bar ",
                 "cafe", "alquiler", "vidriera", "consumo", "cadena", "franquicia", "feria", "mercado"],
    "inmobiliario": ["inmobiliar", "departamento", "metro cuadrado", "m2", "construccion", "edificio", "torre",
                     "propiedad", "credito hipotec", "alquileres"],
    "seguridad": ["robo", "delito", "policia", "asalto", "motochorro", "detenido", "crimen", "homicidio", "tiroteo",
                  "inseguridad", "arrebato"],
    "obras": ["obra", "bache", "repavimentac", "bacheo", "remodelac", "puesta en valor", "plaza", "parque",
              "ciclovia", "veredas", "infraestructura"],
    "eventos": ["recital", "festival", "maraton", "show", "concierto", "muestra", "exposicion", "partido",
                "estadio", "evento", "carrera", "desfile", "noche de"],
    "clima": ["lluvia", "tormenta", "alerta", "calor", "inundac", "temperatura", "granizo", "viento", "ola de"],
    "economia": ["inflacion", "dolar", "precios", "salario", "indec", "recaudac", "tasa", "bcra", "actividad economica",
                 "desempleo", "pobreza"],
}

POSITIVAS = set("""
inaugura inauguro abre abrio crece crecio mejora mejoro record exito gana gano recupera recupero aumento
nueva nuevo festeja celebra premio beneficio ahorro solucion habilita habilito reabre reabrio impulso
""".split())
NEGATIVAS = set("""
cierre cierra cerro cae cayo caida baja robo crisis muerte muerto herido heridos choque corte cortes
protesta paro conflicto denuncia inseguridad delito incendio inundacion alerta suba aumento-de-precios
quiebra despidos pierde perdio problema deuda caos demora demoras
""".split())


def normalizar(texto):
    """minúsculas, sin tildes, sin HTML y con espacios simples."""
    texto = html.unescape(re.sub(r"<[^>]+>", " ", texto or ""))
    texto = unicodedata.normalize("NFKD", texto)
    texto = "".join(c for c in texto if not unicodedata.combining(c)).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9ñ\s]", " ", texto)).strip()


def tokens(texto_normalizado):
    return [t for t in texto_normalizado.split() if len(t) > 2 and t not in STOPWORDS and not t.isdigit()]


def tejas(texto_normalizado, n=3):
    """Shingles de n palabras, para detectar titulares casi idénticos."""
    p = texto_normalizado.split()
    return {" ".join(p[i:i + n]) for i in range(max(1, len(p) - n + 1))}


def jaccard(a, b):
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def categorias(texto_normalizado):
    t = " " + texto_normalizado + " "
    puntajes = {c: sum(1 for raiz in raices if raiz in t) for c, raices in CATEGORIAS.items()}
    return sorted([c for c, p in puntajes.items() if p > 0], key=lambda c: -puntajes[c])[:3]


def tono(lista_tokens):
    """Tono léxico en [-1, 1]: (positivas - negativas) / (positivas + negativas)."""
    pos = sum(1 for t in lista_tokens if t in POSITIVAS)
    neg = sum(1 for t in lista_tokens if t in NEGATIVAS)
    return 0.0 if pos + neg == 0 else round((pos - neg) / (pos + neg), 2)


def log_odds(conteo_foco, conteo_fondo, alpha=0.5, top=15, minimo=3):
    """Términos distintivos del foco frente al fondo (log-odds con prior de Dirichlet,
    Monroe, Colaresi y Quinn 2008). Devuelve [(término, z-score, frecuencia)]."""
    n_foco = sum(conteo_foco.values())
    n_fondo = sum(conteo_fondo.values())
    vocab = set(conteo_foco) | set(conteo_fondo)
    a0 = alpha * len(vocab)
    salida = []
    for w in vocab:
        yi = conteo_foco.get(w, 0)
        if yi < minimo:
            continue
        yj = conteo_fondo.get(w, 0)
        li = math.log((yi + alpha) / (n_foco + a0 - yi - alpha))
        lj = math.log((yj + alpha) / (n_fondo + a0 - yj - alpha))
        var = 1 / (yi + alpha) + 1 / (yj + alpha)
        salida.append((w, round((li - lj) / math.sqrt(var), 2), yi))
    salida.sort(key=lambda x: -x[1])
    return salida[:top]


def buscar_frases(texto_normalizado, frases):
    """Devuelve las frases (ya normalizadas) que aparecen como palabras completas, de la más larga a la más corta,
    sin superponerse."""
    t = " " + texto_normalizado + " "
    encontradas = []
    ocupado = []
    for f in sorted(frases, key=len, reverse=True):
        i = t.find(" " + f + " ")
        if i < 0:
            continue
        rango = (i, i + len(f) + 1)
        if any(a < rango[1] and rango[0] < b for a, b in ocupado):
            continue
        ocupado.append(rango)
        encontradas.append((i, f))
    return [f for _, f in sorted(encontradas)]
