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

# Paksa stdout/stderr ke UTF-8. Di Windows, stdout default cp1252; saat output
# dipipe ke Node (yang membaca UTF-8), karakter Jerman (ß ü ä ö) jadi byte
# tunggal cp1252 yang INVALID di UTF-8 → muncul � (mojibake). reconfigure ke
# UTF-8 memastikan ß="Hainstraße" dst. utuh sampai ke DB/UI.
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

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
                    # Simpan rect penuh (fitz.Rect) untuk fungsi PI yang butuh
                    # geometri: intersects area 3D-MODELL, posisi relatif label,
                    # deteksi checkbox tersilang. Tidak ikut ke output JSON.
                    "rect": rect,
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
    # PERSIS webapp _parse_format_labels: hanya match label singkat "3D" (→PLA)
    # dan "2D" (→2D DWG) dari highlight. JANGAN match "PLA"/"DWG" literal —
    # webapp tidak, dan itu bisa bikin hasil format berbeda.
    has_pla = False  # 3D di-highlight
    has_dwg = False  # 2D di-highlight
    for hl in highlights:
        t = hl["text"].strip().upper().replace(":", "").strip()
        if t == "2D":
            has_dwg = True
        elif t == "3D":
            has_pla = True
    out = []
    if has_pla:
        out.append("PLA")
    if has_dwg:
        out.append("2D DWG")
    return " / ".join(out) if out else "PLA"


# ── Project Info-specific parsers (port webapp pdf_parser.py) ───────────────────
# PI PDF punya layout berbeda dari Auftrag: format ada di section DATENABGABE >
# 3D-MODELL dengan checkbox tersilang; LOD di LEISTUNGSUMFANG > 3D-MODELL;
# titelblatt di SPEZIFIKATION > "Projekt:". Fungsi-fungsi ini di-port verbatim
# dari webapp, diadaptasi ke highlight dict (pakai hl["rect"], hl["page"]).
# Catatan: pakai nama `fitz` yang di-import di top-file (di dalam try/except).
# Fungsi-fungsi ini HANYA dipanggil saat HAS_FITZ true, jadi `fitz.Rect`
# di-resolve runtime — aman walau fitz absen (fungsi tak pernah dipanggil).


def _normalize_project_info_format(text):
    t = " ".join(text.upper().split())
    if t.startswith("PLA ARCHICAD VERSION") or re.match(r"^PLA ARCHICAD\s+\d", t):
        m = re.search(r"ARCHICAD(?:\s+VERSION)?\s+(\d+)", t)
        return f"PLA {m.group(1)}" if m else "PLA"
    if "DWG AUS PUBLISHER" in t:
        return "DWG"
    if "IFC EXAKTER GEOMETRIEEXPORT" in t or "IFC-EXG" in t:
        return "IFC"
    if "PDF AUS PUBLISHER" in t:
        return "PDF"
    return None


def _join_project_info_formats(items):
    priority = ["PLA", "DWG", "IFC", "PDF"]
    unique = []
    for item in items:
        if item and item not in unique:
            unique.append(item)

    def sort_key(x):
        for i, p in enumerate(priority):
            if x.startswith(p):
                return i
        return 999

    unique.sort(key=sort_key)
    return " + ".join(unique) if unique else "-"


def _filter_format_3d_modell(doc, highlights):
    """Highlight yang berada di area 3D-MODELL (kanan+bawah label)."""
    results = []
    for page_num, page in enumerate(doc, start=1):
        areas = page.search_for("3D-MODELL")
        if not areas:
            continue
        for area in areas:
            region = fitz.Rect(area.x0, area.y0, area.x1 + 400, area.y1 + 200)
            for hl in highlights:
                if hl["page"] != page_num:
                    continue
                if region.intersects(hl["rect"]):
                    results.append((hl["text"], hl["rect"], hl["page"]))
    return results


def _has_crossed_checkbox_near_rect(page, text_rect):
    """True kalau ada checkbox kecil yang tersilang (garis diagonal) di kiri teks."""
    search_rect = fitz.Rect(
        max(0, text_rect.x0 - 40),
        text_rect.y0 - 6,
        text_rect.x0 + 5,
        text_rect.y1 + 6,
    )
    drawings = page.get_drawings()
    checkbox_rects = []
    line_rects = []
    for d in drawings:
        rect = d.get("rect")
        if not rect or not search_rect.intersects(rect):
            continue
        w, h = rect.width, rect.height
        if 6 <= w <= 18 and 6 <= h <= 18:
            checkbox_rects.append(rect)
        for item in d.get("items", []):
            if not item or item[0] != "l":
                continue
            p1, p2 = item[1], item[2]
            if abs(p2.x - p1.x) >= 4 and abs(p2.y - p1.y) >= 4:
                line_rects.append(rect)
                break
    for cb in checkbox_rects:
        for lr in line_rects:
            if cb.intersects(lr):
                return True
    return False


def _filter_checked_format_candidates(doc, candidates):
    results = []
    for text, rect, page_num in candidates:
        page = doc[page_num - 1]
        if _has_crossed_checkbox_near_rect(page, rect):
            results.append((text, rect, page_num))
    return results


def _parse_format_project_info(doc, all_highlights):
    """Format PI dari DATENABGABE > 3D-MODELL. Prioritas highlight+checkbox
    tersilang; fallback ke highlight saja. Return '-' kalau tidak ada."""
    daten = _filter_highlights_in_section(doc, all_highlights, "DATENABGABE")
    candidates = _filter_format_3d_modell(doc, daten)
    checked = _filter_checked_format_candidates(doc, candidates)
    active = checked if checked else candidates
    normalized = []
    for text, _rect, _page in active:
        fmt = _normalize_project_info_format(text)
        if fmt:
            normalized.append(fmt)
    return _join_project_info_formats(normalized)


def _parse_lod_from_3d_modell(doc, all_highlights):
    """LOD dari LEISTUNGSUMFANG > 3D-MODELL — hanya nilai yang highlight kuning
    DAN checkbox-nya tersilang. Return '' kalau tidak ada."""
    lod_pattern = re.compile(r"^1:(500|200|100|50|20)$")
    found = []
    for hl in all_highlights:
        text = hl["text"].strip()
        if not lod_pattern.fullmatch(text):
            continue
        page = doc[hl["page"] - 1]
        blocks_text = page.get_text("text")
        if "3D-MODELL" not in blocks_text or "Level of Detail [LOD]" not in blocks_text:
            continue
        if _has_crossed_checkbox_near_rect(page, hl["rect"]):
            if text not in found:
                found.append(text)
    return " / ".join(found) if found else ""


def _parse_titelblatt_from_highlights(doc, all_highlights):
    """Titelblatt dari SPEZIFIKATION > baris 'Projekt:' — highlight kuning di
    kanan label, sejajar baris. Return '-' kalau tidak ada."""
    for page_num, page in enumerate(doc, start=1):
        spec_rects = page.search_for("SPEZIFIKATION")
        projekt_rects = page.search_for("Projekt:")
        if not spec_rects or not projekt_rects:
            continue
        spec_y = spec_rects[0].y1
        for pr in projekt_rects:
            if pr.y0 < spec_y:
                continue
            candidates = []
            for hl in all_highlights:
                if hl["page"] != page_num:
                    continue
                r = hl["rect"]
                if r.x0 <= pr.x1:
                    continue
                overlap_y = min(r.y1, pr.y1) - max(r.y0, pr.y0)
                if overlap_y > 0:
                    candidates.append(hl)
            if candidates:
                candidates.sort(key=lambda h: h["rect"].x0)
                return candidates[0]["text"].strip()
    return "-"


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
            # projektNo selalu di-update ke nilai terbaru (last-wins) karena
            # header utama PDF biasanya muncul lebih awal, tapi referensi ke
            # project lain bisa muncul di mana saja. Kita ambil yang PERTAMA
            # muncul saja (first-wins) supaya tidak ter-overwrite oleh referensi
            # project lain di badan teks.
            if not result.get("projektNo"):
                result["projektNo"] = m.group(1)
            if not result.get("auftragNr"):
                result["auftragNr"] = m.group(1)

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

        # Dates from text — ALIGN PERSIS webapp _try_parse_dates (anchored
        # regex `label:\s*` + date_re + LAST-WINS direct assign).
        #
        # KENAPA ANCHORED: pattern `re.search(date_re, line)` un-anchored
        # akan match tanggal MANAPUN di line, termasuk yang tidak relevan
        # dengan label (mis. PDF dengan struktur table cell yang concatenates
        # label dan multiple dates). Anchored `label:\s*date` memastikan
        # tanggal yang di-capture berada PERSIS setelah label.
        #
        # KENAPA LAST-WINS: webapp pakai direct assign (overwrite tiap match).
        # Kalau PDF punya multi-page dengan label sama, last-wins menang.
        # setdefault first-wins bisa stuck di occurrence pertama yang salah.
        date_re = r"(\d{2}\.\d{2}\.\d{2,4})"

        # Substring pre-filter dihilangkan — regex IGNORECASE handle semua
        # variasi case ("Daten to ASIA:" / "Daten to Asia:" / "daten to asia:")
        m = re.search(r"Daten to ASIA:\s*" + date_re, line, re.IGNORECASE)
        if m:
            result["datenToAsia"] = parse_german_date(m.group(1))

        m = re.search(r"Daten from ASIA:\s*" + date_re, line, re.IGNORECASE)
        if m:
            result["datenFromAsia"] = parse_german_date(m.group(1))

        # to_customer = label specific "Datenabgabe to/an Kunde:" — anchored.
        # SEBELUMNYA BUG: substring "Datenabgabe" broad match line
        # "Datenabgabe an HMQ Asia: <date>" (= send) → datenabgabe ke send.
        # FIX: anchored regex pastikan capture date PERSIS setelah label
        # "to Kunde:" atau "an Kunde:", bukan dari line lain.
        m = re.search(r"Datenabgabe (?:to|an) Kunde:\s*" + date_re, line, re.IGNORECASE)
        if m:
            result["datenabgabe"] = parse_german_date(m.group(1))

        # Hours — PERSIS webapp _try_parse_hours: ambil HANYA dari "3D:".
        # (highlight num akan meng-override di extract() kalau ada.)
        if "3D:" in line:
            m = re.search(r"3D:\s*(\d+)", line)
            if m:
                result.setdefault("hoursTotal", int(m.group(1)))

    # Compose NAMA PROYEK PERSIS webapp pdf_parser.py (_fill_from_text):
    #   name = "Projektort, Projektname"  (mis. "Pfaffhausen, Twärackerstrasse 1-5")
    # webapp menggabung ort + name jadi satu field `name` (= kolom NAMA PROYEK).
    # staff_plan tetap simpan `projektort` terpisah (untuk field "Ort / Lokasi"),
    # tapi `projektname` (kolom NAMA PROYEK) di-isi nilai GABUNGAN supaya identik.
    if projektort != "-" and projektname != "-":
        result["projektort"]  = projektort
        result["projektname"] = f"{projektort}, {projektname}"
    elif projektort != "-":
        result["projektort"]  = projektort
        result["projektname"] = projektort
    elif projektname != "-":
        result["projektname"] = projektname

    if bl_names:
        result["bereichsleitung"] = ", ".join(sorted(set(bl_names)))

# helper untuk parsing project video (PDF Video)
def _pick(text, pattern, default=""):
    m = re.search(pattern, text, re.IGNORECASE | re.MULTILINE)
    return m.group(1).strip() if m else default

def _parse_number(value):
    if value is None:
        return 0
    cleaned = re.sub(r"[^\d.,]", "", str(value)).replace(",", ".")
    if not cleaned:
        return 0
    try:
        return int(float(cleaned))
    except Exception:
        return 0

def _is_video_auftrag(text):
    """
    Deteksi Auftrag tipe Video.
    Contoh PDF punya:
    - AUFTRAG-NR.
    - Daten to HMQ ASIA
    - HMQ ASIA
    - Videos
    """
    if not text:
        return False

    return (
        re.search(r"AUFTRAG-NR\.?:", text, re.IGNORECASE) is not None
        and re.search(r"Daten\s+to\s+HMQ\s+ASIA", text, re.IGNORECASE) is not None
        and re.search(r"\bHMQ\s+ASIA\b", text, re.IGNORECASE) is not None
        and re.search(r"\bVideos\b", text, re.IGNORECASE) is not None
    )

def _parse_video_auftrag(text, doc_type="auftrag"):
    """
    Parser khusus PDF Auftrag tipe Video.
    Mapping:
      AUFTRAG-NR.              -> auftragNr / projektNo
      Projekt ID + Projektname -> projektname
      Videos                   -> format Video + video True
      Daten to HMQ ASIA        -> datenToAsia
      Daten from HMQ ASIA      -> datenFromAsia
      Datenabgabe to Kunde     -> datenabgabe
      Total                    -> hoursTotal
      hoursTotal / 8           -> collum
    """
    auftrag_nr = _pick(
        text,
        r"AUFTRAG-NR\.?:\s*([A-Z0-9_-]+)"
    )

    projekt_id = _pick(
        text,
        r"Projekt\s*ID:\s*([^\n\r]+)"
    )

    projekt_name = _pick(
        text,
        r"Projektname:\s*([^\n\r]+)"
    )

    bereichsleitung = _pick(
        text,
        r"Bereichsleitung:\s*(?:☒|☑|☐|□|x|X)?\s*([A-ZÄÖÜ]{2,10})\b"
    )

    daten_to_hmq_asia = _pick(
        text,
        r"Daten\s+to\s+HMQ\s+ASIA:\s*(\d{2}\.\d{2}\.\d{2,4})"
    )

    daten_from_hmq_asia = _pick(
        text,
        r"Daten\s+from\s+HMQ\s+ASIA:\s*(\d{2}\.\d{2}\.\d{2,4})"
    )

    datenabgabe_kunde = _pick(
        text,
        r"Datenabgabe\s+to\s+Kunde:\s*(\d{2}\.\d{2}\.\d{2,4})"
    )

    total_hours = _parse_number(
        _pick(text, r"(?:^|\n)\s*Total\s+(\d+(?:[.,]\d+)?)\b")
    )

    collum = int((total_hours + 7) // 8) if total_hours > 0 else 0

    return {
        "auftragNr": auftrag_nr,
        "projektNo": auftrag_nr,

        "projektname": ", ".join(
            [x for x in [projekt_id, projekt_name] if x]
        ),

        "format": "Video",
        "bereichsleitung": bereichsleitung,
        "video": True,

        "datenToAsia": parse_german_date(daten_to_hmq_asia),
        "datenFromAsia": parse_german_date(daten_from_hmq_asia),
        "datenabgabe": parse_german_date(datenabgabe_kunde),

        "hoursTotal": total_hours,
        "collum": collum,

        # Auto warna merah untuk project Video
        "rowColor": "red",

        "docType": doc_type,
        "status": "PROJECT_INFO" if doc_type == "project_info" else "AUFTRAG",
    }


# ── Main parser ────────────────────────────────────────────────────────────────

def extract(filepath, doc_type="auftrag"):
    result = {}
    raw_text = ""

    # Track which libraries are missing so route.ts can surface warnings
    missing = []
    if not HAS_PDFPLUMBER:
        missing.append("pdfplumber")
    if not HAS_FITZ:
        missing.append("PyMuPDF")
    if missing:
        result["_missing_libs"] = f"Missing optional libs: {', '.join(missing)}"

    # ── Ekstrak auftragNr dari nama file LEBIH AWAL sebagai anchor ────────────
    # Nama file (mis. "61_3296_Auftrag.pdf") adalah sumber paling reliable untuk
    # auftragNr karena user yang memberi nama file. Ini dipakai sebagai:
    #   1. Nilai awal auftragNr (sebelum parse teks)
    #   2. Validator: kalau parser teks menemukan ID berbeda, tetap pakai nama file
    # Pattern: angka_angka di awal nama file (mis. 61_3296, 61_3296_1)
    _filename_nr = None
    _base = os.path.basename(filepath)
    _fm = re.match(r"^(\d+(?:_\d+)+)", _base)
    if _fm:
        _filename_nr = _fm.group(1)
        result["auftragNr"] = _filename_nr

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

                # PERSIS webapp parse_pdf: tanggal dari highlight HANYA fallback
                # (kalau teks tak menemukan); hours dari highlight SELALU override.
                parsed = _parse_highlight_dates_and_hours(all_highlights)
                if not result.get("datenToAsia")   and parsed["to_bali"]:     result["datenToAsia"]   = parsed["to_bali"]
                if not result.get("datenFromAsia") and parsed["send"]:        result["datenFromAsia"] = parsed["send"]
                if not result.get("datenabgabe")   and parsed["to_customer"]: result["datenabgabe"]   = parsed["to_customer"]
                if parsed["hours"]:
                    result["hoursTotal"] = int(parsed["hours"])

                # Format Auftrag dari section HMQ ASIA (default).
                asia_hl = _filter_highlights_in_section(doc, all_highlights, "HMQ ASIA")
                fmt = _parse_format_labels(asia_hl)
                if fmt:
                    result["format"] = fmt

                # Format Project Info dari DATENABGABE > 3D-MODELL — override
                # kalau valid (PI PDF punya format di section berbeda). Port
                # webapp: PI format menang atas format Auftrag kalau ketemu.
                try:
                    pi_fmt = _parse_format_project_info(doc, all_highlights)
                    if pi_fmt and pi_fmt != "-":
                        result["format"] = pi_fmt
                except Exception as e:
                    result["_pi_format_error"] = str(e)

                # LOD dari LEISTUNGSUMFANG > 3D-MODELL (highlight + checkbox).
                try:
                    lod = _parse_lod_from_3d_modell(doc, all_highlights)
                    if lod:
                        result["lod"] = lod
                except Exception as e:
                    result["_lod_error"] = str(e)

                # Titelblatt dari SPEZIFIKATION > "Projekt:".
                try:
                    tb = _parse_titelblatt_from_highlights(doc, all_highlights)
                    if tb and tb != "-":
                        result["titelblat"] = tb
                except Exception as e:
                    result["_titelblatt_error"] = str(e)

            finally:
                doc.close()
        except Exception as e:
            result["_fitz_error"] = str(e)
    
    # 2b. Video Auftrag override
    # Jalankan setelah text + highlight parser supaya field khusus Video
    # menang atas default parser Auftrag biasa, terutama format yang bisa
    # fallback ke PLA.
    if raw_text and _is_video_auftrag(raw_text):
        video_data = _parse_video_auftrag(raw_text, doc_type)
        result.update({k: v for k, v in video_data.items() if v not in ("", None)})

    # 3. Derived fields
    # auftragNr: nama file adalah sumber paling reliable (sudah di-set di atas).
    # Kalau nama file tidak punya pola angka_angka, fallback ke hasil parse teks.
    # Kalau keduanya kosong, gunakan timestamp sebagai last resort.
    if not result.get("auftragNr"):
        base = os.path.basename(filepath)
        m = re.search(r"(\d+_\d+)", base)
        result["auftragNr"] = m.group(1) if m else f"unknown_{os.path.getmtime(filepath):.0f}"

    # Derive COLUMN dari hours (kalau belum ada) — webapp: round(hours/8).
    if not result.get("collum"):
        try:
            result["collum"] = round(float(result.get("hoursTotal") or 0) / 8)
        except (ValueError, TypeError):
            result["collum"] = 0

    # ── Confidence tagging (port webapp) ──────────────────────────────────────
    # Field yang masih default ("-"/"0"/""/0/None) → "low" (parser tidak yakin,
    # UI tampilkan ConfidenceDot untuk review). Field terisi → "high".
    # Key pakai camelCase = key kolom tabel, supaya isLowConfidence() di modal
    # (yang baca confidence[col.key]) langsung cocok.
    _DEFAULTS = {"-", "--", "", "0", 0, None}
    # PERSIS webapp _TRACKED (project_no, name, format_hmq_asia, bereichsleitung,
    # to_bali, send, to_customer, hours, titelblatt, koordinator) — TANPA lod.
    _TRACKED = (
        "auftragNr", "projektname", "format", "bereichsleitung",
        "datenToAsia", "datenFromAsia", "datenabgabe", "hoursTotal",
        "titelblat", "coordinator",
    )
    confidence = {}
    for fname in _TRACKED:
        val = result.get(fname)
        confidence[fname] = "low" if val in _DEFAULTS else "high"
    result["confidence"] = confidence

    return result

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: python extract-auftrag.py <pdf_path>"}))
        sys.exit(1)
    try:
        doc_type_arg = "auftrag" 
        if len(sys.argv) >= 3:
            doc_type_arg = sys.argv[2]
        data =extract(sys.argv[1], doc_type_arg)
        
        print(json.dumps(data, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
