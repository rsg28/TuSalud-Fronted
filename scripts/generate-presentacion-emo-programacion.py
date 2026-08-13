#!/usr/bin/env python3
"""
Genera archivos Excel idénticos al template (01: 10 filas; 02–06: 420 filas)
「FORMATO DE PROGRAMACION EMO 2026.xlsx」 (colores, merges, imagen, filas vacías).

Salida: TuSalud-Frontend/scripts/fixtures/presentacion/

Escenarios:
  1) presentacion_emo_01_correcto.xlsx
     Personas, perfiles y exámenes adicionales válidos en BD (EMPRESA TRANSPORTES).
  2) presentacion_emo_02_ampliado_complementaria.xlsx
     Mismos trabajadores base + 3 nuevos y más evaluaciones adicionales (cotización complementaria positiva).
  3) presentacion_emo_03_variedad_emo.xlsx
     Variedad de tipos EMO (PREOC/ANUAL/RETIRO/VISITA) con perfiles privados de TRANSPORTES.
  4) presentacion_emo_04_sin_perfil_con_adicionales.xlsx
     Sin columna de perfil; solo tipos EMO + evaluaciones adicionales con precio en catálogo.
  5) presentacion_emo_05_sin_adicionales.xlsx
     Perfiles y tipos EMO válidos; columna de adicionales vacía en todas las filas.
  6) presentacion_emo_06_todos_precios.xlsx
     Perfiles + cada examen del catálogo con precio aparece como adicional (cobertura total).
"""
from __future__ import annotations

import json
import shutil
from copy import copy
from datetime import datetime
from pathlib import Path

import openpyxl

# Filas de trabajadores por archivo (escenarios 02–06: pedidos grandes).
FILAS_PEDIDO = 420
# Escenario 01: fixture base de presentación (10 trabajadores).
FILAS_ESCENARIO_01 = 10

SCRIPT_DIR = Path(__file__).resolve().parent
OUT_DIR = SCRIPT_DIR / "fixtures" / "presentacion"
CATALOGO_JSON = SCRIPT_DIR / "fixtures" / "catalogo-demo.json"
TEMPLATE_DOWNLOADS = Path(r"C:\Users\rgome\Downloads\FORMATO DE PROGRAMACION EMO 2026.xlsx")
TEMPLATE_FIXTURE = OUT_DIR / "_template_programacion_emo_2026.xlsx"


def load_catalogo() -> dict:
    if CATALOGO_JSON.exists():
        return json.loads(CATALOGO_JSON.read_text(encoding="utf-8"))
    return {}


def resolve_template() -> Path:
    if TEMPLATE_FIXTURE.exists():
        return TEMPLATE_FIXTURE
    if TEMPLATE_DOWNLOADS.exists():
        return TEMPLATE_DOWNLOADS
    raise FileNotFoundError(
        "No se encontró plantilla Excel. Coloque FORMATO DE PROGRAMACION EMO 2026.xlsx "
        f"en Downloads o en {TEMPLATE_FIXTURE}."
    )


CAT = load_catalogo()
EMPRESA_CFG = CAT.get("empresa_demo") or {}
EMPRESA = {
    "razon_social": EMPRESA_CFG.get("razon_social", "EMPRESA TRANSPORTES"),
    "ruc": EMPRESA_CFG.get("ruc", "20123456789"),
    "responsable_prog": "Raul Gomero",
    "celular_prog": "999 111 222",
    "fecha_prog": datetime(2026, 6, 8),
    "responsable_pago": "Raul Gomero",
    "celular_pago": "999 111 222",
    "correo_pago": "pagos@transportes.demo",
}

PERFILES_GLOBALES = CAT.get("perfiles_globales_demo") or [
    "ADMINISTRATIVO",
    "OPERATIVO",
    "CONDUCTOR",
    "MANIPULADOR DE ALIMENTOS",
]

PERFILES_EMPRESA = CAT.get("perfiles_empresa_demo") or [
    "PERFIL BASICO",
]

EXAMENES_BD = CAT.get("examenes_adicionales_demo") or [
    "Hemograma completo (incluye Hb y Ho)",
    "Audiometría + Otoscopía",
    "Electrocardiograma",
    "Espirometría + cuestionario",
    "Radiografía de tórax PA",
    "Glucosa (basal o postprandial)",
    "Colesterol",
]
# Adicionales en fixtures: nunca orina (suele venir del perfil, no como extra en importación).
EXAMENES_ADICIONALES = [e for e in EXAMENES_BD if "orina" not in e.lower()]

TRABAJADORES = [
    {"nombre": "Mendoza Ruiz, Ana Lucía", "dni": "93108353", "puesto": "Auxiliar administrativo", "destino": "Lima"},
    {"nombre": "Flores Sánchez, Juan Pablo", "dni": "65006257", "puesto": "Seguridad industrial", "destino": "Lima"},
    {"nombre": "Cruz Mendoza, Henry Martín", "dni": "24660775", "puesto": "Electricista", "destino": "Arequipa"},
    {"nombre": "Quispe Vargas, Carlos Eduardo", "dni": "47812366", "puesto": "Conductor de unidad pesada", "destino": "Lima"},
    {"nombre": "Ramos Gutiérrez, María Fernanda", "dni": "70451239", "puesto": "Operario de almacén", "destino": "Callao"},
    {"nombre": "Huamán León, Luis Alberto", "dni": "40912587", "puesto": "Supervisor de seguridad", "destino": "Lima"},
    {"nombre": "Vargas Ríos, José Antonio", "dni": "46578123", "puesto": "Técnico de mantenimiento", "destino": "Lima"},
    {"nombre": "Castillo Pérez, Laura Beatriz", "dni": "72145698", "puesto": "Asistente contable", "destino": "Lima"},
    {"nombre": "Rojas Medina, Pedro Manuel", "dni": "08456712", "puesto": "Mecánico automotriz", "destino": "Trujillo"},
    {"nombre": "Sánchez Torres, Diego Alonso", "dni": "76234589", "puesto": "Operario de planta", "destino": "Lima"},
    {"nombre": "Aguilar Núñez, Patricia Elena", "dni": "10987654", "puesto": "Jefa de recursos humanos", "destino": "Lima"},
    {"nombre": "Morales Castro, Rosa Milagros", "dni": "45612378", "puesto": "Personal de limpieza", "destino": "Lima"},
]

TIPOS_PERMITIDOS = {p: ["PREOC", "ANUAL", "RETIRO", "VISITA"] for p in PERFILES_GLOBALES + PERFILES_EMPRESA}
for p in PERFILES_EMPRESA:
    if "RETIRO" in p.upper():
        TIPOS_PERMITIDOS[p] = ["RETIRO"]
    elif "PREOC" in p.upper():
        TIPOS_PERMITIDOS[p] = ["PREOC"]
    else:
        TIPOS_PERMITIDOS[p] = ["ANUAL", "PREOC", "RETIRO"]


PUESTOS_EXTRA = [
    "Auxiliar administrativo",
    "Seguridad industrial",
    "Electricista",
    "Conductor de unidad pesada",
    "Operario de almacén",
    "Supervisor de seguridad",
    "Técnico de mantenimiento",
    "Asistente contable",
    "Mecánico automotriz",
    "Operario de planta",
    "Soldador",
    "Personal de limpieza",
]

DESTINOS = ["Lima", "Callao", "Arequipa", "Trujillo", "Ica", "Piura", "Cusco"]


def trabajador_para_fila(i: int) -> dict:
    """Genera un trabajador único por índice (DNI distinto en cada fila)."""
    base = TRABAJADORES[i % len(TRABAJADORES)]
    dni = f"{(10_000_000 + i):08d}"[-8:]
    if i < len(TRABAJADORES):
        nombre = base["nombre"]
        puesto = base["puesto"]
        destino = base["destino"]
    else:
        apellidos = base["nombre"].split(",")[0].strip()
        nombre = f"{apellidos}, Colaborador {i + 1}"
        puesto = PUESTOS_EXTRA[i % len(PUESTOS_EXTRA)]
        destino = DESTINOS[i % len(DESTINOS)]
    return {"nombre": nombre, "dni": dni, "puesto": puesto, "destino": destino}


def tipo_para_perfil(perfil: str, i: int) -> str:
    permitidos = TIPOS_PERMITIDOS.get(perfil, ["PREOC", "ANUAL", "RETIRO", "VISITA"])
    return permitidos[i % len(permitidos)]


def adicionales(i: int) -> str:
    if not EXAMENES_ADICIONALES:
        return ""
    if i % 4 == 0:
        return "HEMOGRAMA COMPLETO"
    if i % 4 == 1:
        return EXAMENES_ADICIONALES[i % len(EXAMENES_ADICIONALES)]
    if i % 4 == 2:
        a = EXAMENES_ADICIONALES[i % len(EXAMENES_ADICIONALES)]
        b = EXAMENES_ADICIONALES[(i + 3) % len(EXAMENES_ADICIONALES)]
        return f"{a}, {b}"
    return ""


def perfil_por_clave(clave: str) -> str:
    """Resuelve nombre exacto de perfil en catálogo demo."""
    clave_u = clave.upper()
    for p in PERFILES_GLOBALES:
        if p.upper() == clave_u:
            return p
    for p in PERFILES_GLOBALES:
        if clave_u in p.upper():
            return p
    return PERFILES_GLOBALES[0]


# Escenario 01: filas fijas para tests (Ana→ADMIN+PREOC, Quispe→CONDUCTOR+PREOC).
ASIGNACION_ESCENARIO_01: list[tuple[str, str]] = [
    ("ADMINISTRATIVO", "PREOC"),
    ("OPERATIVO", "ANUAL"),
    ("OPERATIVO", "RETIRO"),
    ("CONDUCTOR", "PREOC"),
    ("MANIPULADOR DE ALIMENTOS", "VISITA"),
    ("PERFIL ADMINISTRATIVO", "ANUAL"),
    ("PERFIL CONDUCTOR", "RETIRO"),
    ("6.- LIMPIEZA", "PREOC"),
    ("ADMINISTRATIVO", "ANUAL"),
    ("CONDUCTOR", "RETIRO"),
]


def fila_trabajador(t: dict, perfil: str, tipo: str, extra: str = "", *, idx: int | None = None) -> dict:
    marks = {"PREOC": "", "ANUAL": "", "RETIRO": "", "VISITA": ""}
    marks[tipo] = "X"
    adic = extra if extra != "" else adicionales(idx if idx is not None else hash(t["dni"]) % 8)
    return {
        "nombre": t["nombre"],
        "dni": t["dni"],
        "puesto": t["puesto"],
        "destino": t["destino"],
        "perfil": perfil,
        **marks,
        "adicionales": adic,
    }


def escenario_correcto() -> list[dict]:
    filas = []
    for i in range(FILAS_ESCENARIO_01):
        t = trabajador_para_fila(i)
        if i < len(ASIGNACION_ESCENARIO_01):
            clave, tipo = ASIGNACION_ESCENARIO_01[i]
            perfil = perfil_por_clave(clave)
        else:
            perfil = PERFILES_GLOBALES[i % len(PERFILES_GLOBALES)]
            tipo = tipo_para_perfil(perfil, i)
        filas.append(fila_trabajador(t, perfil, tipo, extra=adicionales(i), idx=i))
    return filas


def escenario_ampliado() -> list[dict]:
    filas = []
    for i in range(FILAS_PEDIDO):
        t = trabajador_para_fila(i)
        if i % 17 == 0:
            perfil = PERFILES_EMPRESA[i % len(PERFILES_EMPRESA)]
            tipo = tipo_para_perfil(perfil, i)
            extra = f"{EXAMENES_ADICIONALES[i % len(EXAMENES_ADICIONALES)]}, {EXAMENES_ADICIONALES[(i + 2) % len(EXAMENES_ADICIONALES)]}"
        elif i % 11 == 0:
            perfil = perfil_por_clave("CONDUCTOR")
            tipo = "PREOC"
            aud = next((e for e in EXAMENES_ADICIONALES if "audiometr" in e.lower()), EXAMENES_ADICIONALES[0])
            rx = next(
                (e for e in EXAMENES_ADICIONALES if "radiograf" in e.lower() and "torax" in e.lower()),
                EXAMENES_ADICIONALES[1 % len(EXAMENES_ADICIONALES)],
            )
            extra = f"{aud}, {rx}"
        else:
            perfil = PERFILES_GLOBALES[i % len(PERFILES_GLOBALES)]
            tipo = tipo_para_perfil(perfil, i)
            extra = adicionales(i)
            if not extra and i < 8:
                extra = EXAMENES_ADICIONALES[i % len(EXAMENES_ADICIONALES)]
        filas.append(fila_trabajador(t, perfil, tipo, extra=extra, idx=i))
    return filas


TIPOS_EMO_ROTACION = ["PREOC", "ANUAL", "RETIRO", "VISITA"]


def fila_trabajador_sin_perfil(t: dict, tipo: str, extra: str) -> dict:
    marks = {"PREOC": "", "ANUAL": "", "RETIRO": "", "VISITA": ""}
    marks[tipo] = "X"
    return {
        "nombre": t["nombre"],
        "dni": t["dni"],
        "puesto": t["puesto"],
        "destino": t["destino"],
        "perfil": "",
        **marks,
        "adicionales": extra,
    }


def adicionales_sin_perfil(i: int) -> str:
    if i % 3 == 0:
        return EXAMENES_ADICIONALES[i % len(EXAMENES_ADICIONALES)]
    if i % 3 == 1:
        a = EXAMENES_ADICIONALES[i % len(EXAMENES_ADICIONALES)]
        b = EXAMENES_ADICIONALES[(i + 2) % len(EXAMENES_ADICIONALES)]
        return f"{a}, {b}"
    return ", ".join(EXAMENES_ADICIONALES[:4])


def escenario_sin_perfil_con_adicionales() -> list[dict]:
    """Sin perfil EMO; cada fila trae evaluaciones adicionales del catálogo."""
    filas = []
    for i in range(FILAS_PEDIDO):
        t = trabajador_para_fila(i)
        tipo = TIPOS_EMO_ROTACION[i % len(TIPOS_EMO_ROTACION)]
        filas.append(fila_trabajador_sin_perfil(t, tipo, adicionales_sin_perfil(i)))
    return filas


def escenario_sin_adicionales() -> list[dict]:
    """Misma base que el escenario correcto, sin evaluaciones adicionales."""
    filas = []
    for i in range(FILAS_PEDIDO):
        t = trabajador_para_fila(i)
        perfil = PERFILES_GLOBALES[i % len(PERFILES_GLOBALES)]
        filas.append(fila_trabajador(t, perfil, tipo_para_perfil(perfil, i), extra=""))
    return filas


def adicionales_todos_precios(i: int) -> str:
    todos = ", ".join(EXAMENES_BD)
    if i == 0:
        return todos
    if i % 8 == 0:
        return ", ".join(EXAMENES_BD[4:])
    if i % 5 == 0:
        return ", ".join(EXAMENES_BD[2:6])
    return EXAMENES_BD[i % len(EXAMENES_BD)]


def escenario_todos_precios() -> list[dict]:
    """Todos los exámenes con precio en catálogo aparecen como adicionales."""
    filas = []
    for i in range(FILAS_PEDIDO):
        t = trabajador_para_fila(i)
        if i % 23 == 0:
            perfil = PERFILES_EMPRESA[i % len(PERFILES_EMPRESA)]
            tipo = tipo_para_perfil(perfil, i)
        else:
            perfil = PERFILES_GLOBALES[i % len(PERFILES_GLOBALES)]
            tipo = tipo_para_perfil(perfil, i)
        filas.append(fila_trabajador(t, perfil, tipo, extra=adicionales_todos_precios(i), idx=i))
    return filas


def escenario_variedad() -> list[dict]:
    combos = []
    for p in PERFILES_EMPRESA[:3]:
        combos.append((p, tipo_para_perfil(p, 0)))
    for p in PERFILES_GLOBALES:
        if "CONDUCTOR" in p.upper():
            combos.append((p, "PREOC"))
            combos.append((p, "ANUAL"))
        if "LIMPIEZA" in p.upper() or "OPERATIVO" in p.upper():
            combos.append((p, "RETIRO"))
    if not combos:
        combos = [(PERFILES_GLOBALES[0], "PREOC"), (PERFILES_GLOBALES[0], "ANUAL")]
    combos.append((PERFILES_GLOBALES[0], "VISITA"))
    filas = []
    for i in range(FILAS_PEDIDO):
        t = trabajador_para_fila(i)
        perfil, tipo = combos[i % len(combos)]
        filas.append(fila_trabajador(t, perfil, tipo, extra=adicionales(i + 2), idx=i))
    return filas


def set_merged_top_left(ws, coord: str, value) -> None:
    ws[coord] = value


def clear_data_rows(ws, start: int = 16, end: int = 575) -> None:
    for r in range(start, end + 1):
        for col in "BCDEFGHIJK":
            ws[f"{col}{r}"].value = None


def write_data_row(ws, row: int, n: int, data: dict) -> None:
    ws[f"A{row}"] = n
    ws[f"B{row}"] = data["nombre"]
    ws[f"C{row}"] = data["dni"]
    ws[f"D{row}"] = data.get("PREOC") or None
    ws[f"E{row}"] = data.get("ANUAL") or None
    ws[f"F{row}"] = data.get("RETIRO") or None
    ws[f"G{row}"] = data.get("VISITA") or None
    ws[f"H{row}"] = data["perfil"]
    ws[f"I{row}"] = data["puesto"]
    ws[f"J{row}"] = data["destino"]
    ws[f"K{row}"] = data.get("adicionales") or None
    for col in "BCDEFGHIJK":
        c = ws[f"{col}{row}"]
        c.alignment = copy(ws["B16"].alignment)
        c.font = copy(ws["B16"].font)
        c.border = copy(ws["B16"].border)


def fill_workbook(filas: list[dict], out_path: Path) -> None:
    template = resolve_template()
    shutil.copy2(template, out_path)
    wb = openpyxl.load_workbook(out_path)
    ws = wb.active

    set_merged_top_left(ws, "C8", EMPRESA["razon_social"])
    set_merged_top_left(ws, "I8", EMPRESA["responsable_prog"])
    set_merged_top_left(ws, "C9", EMPRESA["ruc"])
    set_merged_top_left(ws, "C10", EMPRESA["fecha_prog"])
    set_merged_top_left(ws, "I10", EMPRESA["celular_prog"])
    set_merged_top_left(ws, "C12", EMPRESA["responsable_pago"])
    set_merged_top_left(ws, "G12", EMPRESA["celular_pago"])
    set_merged_top_left(ws, "I12", EMPRESA["correo_pago"])
    set_merged_top_left(ws, "C5", datetime(2026, 6, 8))

    clear_data_rows(ws)
    max_row = 16 + len(filas) - 1
    if max_row > 575:
        raise ValueError(
            f"Demasiadas filas ({len(filas)}): el template admite hasta la fila 575 "
            f"(máx. {575 - 16 + 1} trabajadores)."
        )
    for i, data in enumerate(filas):
        write_data_row(ws, 16 + i, i + 1, data)

    wb.save(out_path)
    wb.close()


def main() -> None:
    import sys

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    escenarios = [
        ("presentacion_emo_01_correcto.xlsx", escenario_correcto(), "Base: perfiles globales + exámenes con precio"),
        (
            "presentacion_emo_02_ampliado_complementaria.xlsx",
            escenario_ampliado(),
            "Ampliado: +3 trabajadores y más eval. adicionales (complementaria positiva)",
        ),
        (
            "presentacion_emo_03_variedad_emo.xlsx",
            escenario_variedad(),
            "Variedad PREOC/ANUAL/RETIRO/VISITA con perfiles empresa",
        ),
        (
            "presentacion_emo_04_sin_perfil_con_adicionales.xlsx",
            escenario_sin_perfil_con_adicionales(),
            "Sin perfil EMO; solo tipos + evaluaciones adicionales",
        ),
        (
            "presentacion_emo_05_sin_adicionales.xlsx",
            escenario_sin_adicionales(),
            "Perfiles válidos; sin evaluaciones adicionales",
        ),
        (
            "presentacion_emo_06_todos_precios.xlsx",
            escenario_todos_precios(),
            "Todos los exámenes del catálogo con precio como adicionales",
        ),
    ]
    only = {a for a in sys.argv[1:] if a.endswith(".xlsx")}
    selected = [e for e in escenarios if not only or e[0] in only]
    if only and not selected:
        print("Ningún escenario coincide con:", ", ".join(sorted(only)))
        sys.exit(1)
    for fname, filas, desc in selected:
        path = OUT_DIR / fname
        fill_workbook(filas, path)
        print(f"OK {fname} ({len(filas)} filas) - {desc}")
    print(f"\nArchivos en: {OUT_DIR}")


if __name__ == "__main__":
    main()
