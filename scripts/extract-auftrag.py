"""
extract-auftrag.py — Ekstraksi data dari file PDF Auftrag.

Arsitektur mengikuti pdf_parser.py:
  - PDF dibuka SEKALI dengan fitz, di-reuse semua sub-fungsi
  - Dedup highlight dengan set — O(n)
  - Yellow highlight detection untuk tanggal, jam, dan format label
  - Section filtering "HMQ ASIA" untuk format label
  - pdfplumber untuk text extraction mentah
"""

import sys
import json
import re
import os

try:
    import fitz
    HAS_FITZ = True
except ImportError:
    HAS_FITZ = False

try:
    import pdfplumber
    HAS_PDFPLUMBER = True
except ImportError:
    HAS_PDFPLUMBER = False

# Fail early if NEITHER library is available — nothing useful can be extracted
if not HAS_FITZ and not HAS_PDFPLUMBER:
    print(json.dumps({
        "error": "Missing required Python libraries. Run: pip install pdfplumber PyMuPDF"
    }))
    sys.exit(1)


# ── Konstanta ──────────────────────────────────────────────────────────────────

_FORMAT_PATTERN  = re.compile(r"^(3D|2D|MMU|PLA|DWG|IFC|PDF):?$", re.IGNORECASE)
_DEDUP_TOL_Y     = 2.0
_YELLOW_R_MIN    = 0.9
_YELLOW_G_MIN    = 0.9
_YELLOW_B_MAX    = 0.8
_MAX_WIDTH_RATIO = 0.8
_MAX_HEIGHT      = 13


# ── Date utils ─────────────────────────────────────────────────────────────────

def parse_german_date(s):
    """Convert '02.06.25' -> '2025-06-02T00:00:00.000Z'"""
    if not s:
        return None
    parts = s.strip().split(".")
    if len(parts) != 3:
        return None
    d, m, y = parts
    y = f"20{y}" if len(y) == 2 else y
    try:
        return f"{y}-{m.zfill(2)}-{d.zfill(2)}T00:00:00.000Z"
    except Exception:
        return None


# ── Highlight helpers (fitz) ───────────────────────────────────────────────────

def _is_yellow(fill):
    if not fill or len(fill) < 3:
        return False
    return fill[0] > _YELLOW_R_MIN and fill[1] > _YELLOW_G_MIN and fill[2] < _YELLOW_B_MAX


def _dedup_highlights(items):
    seen = set()
    result = []
    for item in items:
        key = (item["text"], round(item["y0"] / _DEDUP_TOL_Y))
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result


def _extract_all_yellow_highlights(doc):
    results = []
    for page_num, page in enumerate(doc, start=1):
        page_width = page.rect.width
        for drawing in page.get_drawings():
            fill = drawing.get("fill")
            if not _is_yellow(fill):
                continue
            rect = drawing["rect"]
            if rect.height > _MAX_HEIGHT or rect.width > page_width * _MAX_WIDTH_RATIO:
                continue
            text = page.get_text("text", clip=rect).strip()
            if text:
                results.append({
                    "page": page_num,
                    "text": text,
                    "y0": rect.y0,
                    "x0": rect.x0,
                })
    results.sort(key=lambda h: (h["page"], h["y0"], h["x0"]))
    return _dedup_highlights(results)


def _filter_highlights_in_section(doc, all_highlights, section_keyword):
    results = []
    for page_num, page in enumerate(doc, start=1):
        rects = page.search_for(section_keyword)
        if not rects:
            continue
        section_y = rects[0].y1
        for hl in all_highlights:
            if hl["page"] == page_num and hl["y0"] >= section_y:
                results.append(hl)
    return results


def _parse_highlight_dates_and_hours(highlights):
    date_pattern = re.compile(r"^\d{2}\.\d{2}\.\d{2,4}$")
    num_pattern  = re.compile(r"^\d+$")
    dates, nums  = [], []
    for hl in highlights:
        text = hl["text"].strip()
        if date_pattern.fullmatch(text):
            dates.append(parse_german_date(text))
        elif num_pattern.fullmatch(text):
            nums.append(text)
    return {
        "to_bali":     dates[0] if len(dates) >= 1 else None,
        "send":        dates[1] if len(dates) >= 2 else None,
        "to_customer": dates[2] if len(dates) >= 3 else None,
        "hours":       nums[0]  if nums else None,
    }


def _parse_format_labels(highlights):
    """
    Format Auftrag dari highlight kuning section HMQ ASIA. Spec:
      - PLA / 3D di-highlight       → "PLA"
      - 2D / DWG di-highlight       → "2D DWG"
      - keduanya di-highlight       → "PLA / 2D DWG"  (PLA dulu)
      - tidak ada yang di-highlight → "PLA"  (default standar Auftrag)

    Selalu return minimal "PLA" supaya field format tidak pernah kosong.
    """
    has_pla = False  # 3D / PLA
    has_dwg = False  # 2D / DWG
    for hl in highlights:
        t = hl["text"].strip().upper().replace(":", "").strip()
        if t in ("3D", "PLA"):
            has_pla = True
        elif t in ("2D", "DWG"):
            has_dwg = True
    out = []
    if has_pla:
        out.append("PLA")
    if has_dwg:
        out.append("2D DWG")
    return " / ".join(out) if out else "PLA"


# ── Text-based parsers (pdfplumber) ────────────────────────────────────────────

def _extract_raw_text(filepath):
    text = ""
    with pdfplumber.open(filepath) as pdf:
        for page in pdf.pages:
            t = page.extract_text()
            if t:
                text += t + "\n"
    return text


def _fill_from_text(result, text):
    lines = text.splitlines()
    bl_names   = []
    projektort = "-"
    projektname= "-"

    for line in lines:
        # Project ID — support sub-project: 61_3296, 61_3296_1, 61_3296_1_2.
        # Regex \d+ diikuti 1+ grup (_\d+). Sebelumnya (\d+_\d+) cuma 2 segment
        # → suffix sub-project _1 hilang → mismatch dengan parent.
        m = re.search(r"Projekt\s*ID\s*:?\s*(\d+(?:_\d+)+)", line, re.IGNORECASE)
        if m:
            result["auftragNr"] = result.get("auftragNr") or m.group(1)
            result["projektId"] = m.group(1)

        # Projektort
        if "Projektort:" in line:
            m = re.search(r"Projektort:\s*(.+)", line)
            if m:
                projektort = m.group(1).strip().rstrip(",")

        # Projektname
        if "Projektname:" in line:
            m = re.search(r"Projektname:\s*(.+)", line)
            if m:
                projektname = m.group(1).strip()

        # Projekt: (titelblatt + fallback name)
        if re.match(r"^Projekt:\s*\S", line):
            m = re.search(r"^Projekt:\s*(.+)", line)
            if m:
                val = m.group(1).strip()
                result["titelblat"] = val
                if projektname == "-":
                    projektname = val

        # Bereichsleitung
        if "Bereichsleitung:" in line:
            m = re.search(r"Bereichsleitung:\s*(\w+)", line)
            if m and m.group(1) not in bl_names:
                bl_names.append(m.group(1).strip())

        # Projektleitung / Coordinator
        if "Projektleitung:" in line:
            m = re.search(r"Projektleitung:\s*(\S+)", line)
            if m:
                result["projektleitung"] = m.group(1).strip()

        # Dates from text (will be overridden by highlight if found)
        date_re = r"(\d{2}\.\d{2}\.\d{2,4})"
        if "Daten to ASIA" in line or "Daten to Asia" in line:
            m = re.search(date_re, line)
            if m:
                result.setdefault("datenToAsia", parse_german_date(m.group(1)))
        if "Daten from ASIA" in line or "Daten from Asia" in line:
            m = re.search(date_re, line)
            if m:
                result.setdefault("datenFromAsia", parse_german_date(m.group(1)))
        if "Datenabgabe" in line:
            m = re.search(date_re, line)
            if m:
                result.setdefault("datenabgabe", parse_german_date(m.group(1)))

        # Aufnahme von - bis
        m = re.search(r"Aufnahme\s*von\s*[–\-−]?\s*bis:?\s*([\d.]+)\s*[–\-−]\s*([\d.]+)", line, re.IGNORECASE)
        if m:
            result["aufnahmeVon"] = parse_german_date(m.group(1))
            result["aufnahmeBis"] = parse_german_date(m.group(2))

        # Budget hours
        for field, pat in [
            ("budgetBL",  r"BL\s*:?\s*(\d+)"),
            ("budgetPL",  r"PL\s*\+?\s*L?E?\s*:?\s*(\d+)"),
            ("budgetDS",  r"DS\s*\+?\s*CAD\s*:?\s*(\d+)"),
            ("budgetMMU", r"MMU\s*:?\s*(\d+)"),
            ("budget3D",  r"3D\s*:?\s*(\d+)"),
            ("budget2D",  r"2D\s*:?\s*(\d+)"),
        ]:
            if field not in result:
                m = re.search(pat, line, re.IGNORECASE)
                if m:
                    result[field] = int(m.group(1))

        # Messverfahren / CAD
        if "Messverfahren:" in line and "messverfahren" not in result:
            m = re.search(r"Messverfahren:\s*(.+?)(?:\n|$)", line)
            if m:
                result["messverfahren"] = m.group(1).strip()

        if "CAD-System" in line and "cadSystem" not in result:
            m = re.search(r"CAD-System\s*Kunde\s*:?\s*(.+?)(?:\n|$)", line)
            if m:
                result["cadSystem"] = m.group(1).strip()

        # LOD
        if "lod" not in result:
            m = re.search(r"\bLOD\s*(\d+)\b", line, re.IGNORECASE)
            if m:
                result["lod"] = f"LOD {m.group(1)}"

        # Video
        if re.search(r"\bVideo\b", line, re.IGNORECASE):
            result["video"] = True

        # Hotlink / Hyperlink
        m = re.search(r"https?://\S+", line)
        if m and "hotlink" not in result:
            result["hotlink"] = m.group(0)

    # Compose full name: "Projektort, Projektname"
    if projektort != "-" and projektname != "-":
        result["projektort"] = projektort
        result["projektname"] = projektname
    elif projektort != "-":
        result["projektort"] = projektort
    elif projektname != "-":
        result["projektname"] = projektname

    if bl_names:
        result["bereichsleitung"] = ", ".join(sorted(set(bl_names)))

    # Priority
    if re.search(r"Priorit.t:.*hoch", text, re.IGNORECASE):
        result["prioritaet"] = "hoch"
    elif re.search(r"Priorit.t:.*gering", text, re.IGNORECASE):
        result["prioritaet"] = "gering"
    else:
        result.setdefault("prioritaet", "normal")

    # Projekttyp
    result["projekttyp"] = "Grossprojekt" if "Grossprojekt" in text else "Standardprojekt"

    # Schwierigkeitsgrad
    if re.search(r"Schwierigkeitsgrad:.*hoch", text, re.IGNORECASE):
        result["schwierigkeitsgrad"] = "hoch"
    elif re.search(r"Schwierigkeitsgrad:.*leicht", text, re.IGNORECASE):
        result["schwierigkeitsgrad"] = "leicht"
    else:
        result.setdefault("schwierigkeitsgrad", "mittel")

    # AUFTRAG-NR fallback
    if "auftragNr" not in result:
        m = re.search(r"AUFTRAG-NR\.?\:?\s*\n?\s*([\d_]+(?:\.\d+)?)", text, re.IGNORECASE)
        if m:
            result["auftragNr"] = m.group(1).strip()


# ── Main parser ────────────────────────────────────────────────────────────────

def extract(filepath):
    result = {}

    # Track which libraries are missing so route.ts can surface warnings
    missing = []
    if not HAS_PDFPLUMBER:
        missing.append("pdfplumber")
    if not HAS_FITZ:
        missing.append("PyMuPDF")
    if missing:
        result["_missing_libs"] = f"Missing optional libs: {', '.join(missing)}"

    # 1. Text extraction with pdfplumber
    if HAS_PDFPLUMBER:
        try:
            with pdfplumber.open(filepath) as pdf:
                result["_pages"] = len(pdf.pages)
                raw_text = ""
                for page in pdf.pages:
                    t = page.extract_text()
                    if t:
                        raw_text += t + "\n"
            _fill_from_text(result, raw_text)
        except Exception as e:
            result["_pdfplumber_error"] = str(e)

    # 2. Highlight extraction with fitz (higher accuracy for dates/hours)
    if HAS_FITZ:
        try:
            doc = fitz.open(filepath)
            try:
                # Get page count from fitz if pdfplumber didn't set it
                if "_pages" not in result:
                    result["_pages"] = len(doc)

                all_highlights = _extract_all_yellow_highlights(doc)

                # Override dates and hours from highlights (more accurate)
                parsed = _parse_highlight_dates_and_hours(all_highlights)
                if parsed["to_bali"]:     result["datenToAsia"]   = parsed["to_bali"]
                if parsed["send"]:        result["datenFromAsia"] = parsed["send"]
                if parsed["to_customer"]: result["datenabgabe"]   = parsed["to_customer"]
                if parsed["hours"]:
                    h = int(parsed["hours"])
                    result["budget3D"]   = result.get("budget3D") or h
                    result["hoursTotal"] = result.get("hoursTotal") or h

                # Format labels from HMQ ASIA section
                asia_hl = _filter_highlights_in_section(doc, all_highlights, "HMQ ASIA")
                fmt = _parse_format_labels(asia_hl)
                if fmt:
                    result["format"] = fmt

            finally:
                doc.close()
        except Exception as e:
            result["_fitz_error"] = str(e)

    # 3. Derived fields
    b3d = result.get("budget3D", 0)
    b2d = result.get("budget2D", 0)
    if not result.get("hoursTotal"):
        result["hoursTotal"] = b3d + b2d

    # Fallback auftragNr from filename
    if not result.get("auftragNr"):
        base = os.path.basename(filepath)
        m = re.search(r"(\d+_\d+)", base)
        result["auftragNr"] = m.group(1) if m else f"unknown_{os.path.getmtime(filepath):.0f}"

    return result


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: python extract-auftrag.py <pdf_path>"}))
        sys.exit(1)
    try:
        data = extract(sys.argv[1])
        print(json.dumps(data, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
