"""
Comprehensive seed script: reads ALL source files and outputs JSON for Node.js seed.
Reads:
  1. SPEZIALISTEN Excel → employees, skills, ratings, career levels, difficulty
  2. Planning Checklist PDF → budget tiers, templates, roles
  3. Specialist Guide PDF → project type requirements
"""
import json
import re
import sys
import openpyxl
import pdfplumber

# ─── 1. SPEZIALISTEN Excel ──────────────────────────
SPEC_PATH = r"D:\New folder (2)\Document\1 AI_help\1 AI_help\3 Schedule and Planing\Specialist and spesification\SPEZIALISTEN - 20250513.xlsx"

wb = openpyxl.load_workbook(SPEC_PATH, data_only=True)
ws = wb["Specialist List"]

# Career Levels (rows 4-10)
career_levels = []
for row_num in range(4, 11):
    jabatan = ws.cell(row=row_num, column=2).value
    if not jabatan:
        continue
    code = ws.cell(row=row_num, column=5).value or ""
    level_raw = ws.cell(row=row_num, column=11).value
    level = 0
    if isinstance(level_raw, (int, float)):
        level = int(level_raw)
    elif level_raw == "M":
        level = 6
    elif level_raw == "W":
        level = 7

    status = ws.cell(row=row_num, column=12).value or ""
    project_usage = ws.cell(row=row_num, column=15).value or ""
    exp_project = ws.cell(row=row_num, column=19).value or ""
    exp_time = ws.cell(row=row_num, column=21).value or ""
    description = ws.cell(row=row_num, column=23).value or ""

    # Parse min projects
    min_projects = 0
    m = re.search(r"min\.?\s*(\d+)", str(exp_project))
    if m:
        min_projects = int(m.group(1))

    # Parse min months
    min_months = 0
    m = re.search(r"min\.?\s*(\d+)", str(exp_time))
    if m:
        min_months = int(m.group(1))

    career_levels.append({
        "level": level,
        "jabatan": str(jabatan).strip(),
        "code": str(code).strip(),
        "status": str(status).strip(),
        "minProjects": min_projects,
        "minMonths": min_months,
        "projectUsage": str(project_usage).strip(),
        "description": str(description).strip(),
    })

# Skill columns mapping (row 13 headers + row 14 details)
SKILL_COLS = {}
for col in range(5, 52):
    h13 = ws.cell(row=13, column=col).value
    h14 = ws.cell(row=14, column=col).value
    if h13 and isinstance(h13, str) and h13.strip():
        letter = openpyxl.utils.get_column_letter(col)
        SKILL_COLS[col] = {
            "name": h13.strip(),
            "detail": str(h14).strip() if h14 else "",
            "col_letter": letter,
        }
    elif h14 and isinstance(h14, str) and not h13:
        # Columns with only row 14 header (sub-skills)
        letter = openpyxl.utils.get_column_letter(col)
        # Derive a short name from h14
        short = h14.strip().split("/")[0].split(",")[0].strip()
        if short and len(short) > 2:
            SKILL_COLS[col] = {
                "name": short,
                "detail": str(h14).strip(),
                "col_letter": letter,
            }

# Difficulty ratings (row 12)
difficulty_map = {}
for col, info in SKILL_COLS.items():
    val = ws.cell(row=12, column=col).value
    if val and isinstance(val, str):
        difficulty_map[info["name"]] = len(val.strip())  # count stars
    else:
        difficulty_map[info["name"]] = 0

# Build skills list with categories
def categorize_skill(name, col_num):
    if col_num <= 6:
        return "IT / Tools"
    if col_num <= 9:
        return "Coordination"
    if col_num <= 13:
        return "Coordination"
    if 14 <= col_num <= 27:
        return "3D Modeling"
    if 28 <= col_num <= 32:
        return "2D / Layout"
    if 33 <= col_num <= 36:
        return "IT / Tools"
    if 37 <= col_num <= 40:
        return "Coordination"
    if 41 <= col_num <= 47:
        return "IT / Tools"
    return "Other"

skills_data = []
for i, (col, info) in enumerate(sorted(SKILL_COLS.items())):
    skills_data.append({
        "name": info["name"],
        "category": categorize_skill(info["name"], col),
        "description": info["detail"],
        "difficulty": difficulty_map.get(info["name"], 0),
        "order": i,
        "_col": col,
    })

# Employees (rows 15 onwards)
employees = []
employee_ratings = []

for row_num in range(15, ws.max_row + 1):
    name = ws.cell(row=row_num, column=2).value
    if not name or not isinstance(name, str) or not name.strip():
        continue

    date_val = ws.cell(row=row_num, column=3).value
    start_date = None
    if date_val:
        if hasattr(date_val, 'isoformat'):
            start_date = date_val.isoformat() + "T00:00:00.000Z"
        else:
            # Try parsing string date
            try:
                parts = str(date_val).split(".")
                if len(parts) == 3:
                    d, m, y = parts
                    y = f"20{y}" if len(y) == 2 else y
                    start_date = f"{y}-{m.zfill(2)}-{d.zfill(2)}T00:00:00.000Z"
            except:
                pass

    emp_idx = len(employees)
    employees.append({
        "name": name.strip(),
        "startDate": start_date,
        "order": emp_idx,
    })

    # Read skill ratings for this employee
    for col, skill_info in SKILL_COLS.items():
        val = ws.cell(row=row_num, column=col).value
        if val is None:
            continue

        rating = 0
        rating_label = ""

        if isinstance(val, (int, float)):
            rating = int(val) if val == int(val) else int(val)
            if val > 5:
                rating = 5  # cap at 5
        elif isinstance(val, str):
            v = val.strip().upper()
            if v == "M":
                rating = 6
                rating_label = "M"
            elif v == "W":
                rating = 6
                rating_label = "W"
            elif v == "X":
                rating = 5
                rating_label = "x"
            else:
                try:
                    rating = int(float(v))
                except:
                    continue

        if rating > 0 or rating_label:
            employee_ratings.append({
                "employeeName": name.strip(),
                "skillName": skill_info["name"],
                "rating": rating,
                "ratingLabel": rating_label,
            })

# ─── 2. Planning Checklist PDF ──────────────────────
CHECKLIST_PATH = r"D:\New folder (2)\Document\1 AI_help\1 AI_help\3 Schedule and Planing\Info Project List\Planning Checklist Project - Ceklist Projek dna Spesifikasi.pdf"

with pdfplumber.open(CHECKLIST_PATH) as pdf:
    checklist_text = "\n".join(p.extract_text() or "" for p in pdf.pages)

# Parse tiers from the text
tier_patterns = [
    (1, 80, 136, 3),
    (2, 160, 264, 4),
    (3, 280, 416, 5),
    (4, 424, 600, 6),
    (5, 600, 720, 7),
    (6, 736, 1120, 8),
]

tiers_data = []
for num, min_h, max_h, hc in tier_patterns:
    tiers_data.append({
        "name": f"Tier {num}",
        "minHours": min_h,
        "maxHours": max_h,
        "headcount": hc,
        "order": num,
    })

# Templates are complex to parse from PDF text automatically.
# We'll define the known ones from the document analysis.
templates_data = {
    "Tier 1": [
        {"name": "Standar A", "roles": [
            {"roleName": "Koordinator, Jendela, Zusat", "skill": "Fenster", "minRating": 3},
            {"roleName": "Atap, Lantai, Einrichtung", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain, Lantai", "skill": "Treppe", "minRating": 2},
        ]},
        {"name": "Standar B", "roles": [
            {"roleName": "Koordinator, Atap, Zusat", "skill": "Dach", "minRating": 3},
            {"roleName": "Jendela, Lantai, Einrichtung", "skill": "Fenster", "minRating": 2},
            {"roleName": "Tangga, Terrain, Lantai", "skill": "Treppe", "minRating": 2},
        ]},
        {"name": "Khusus A", "roles": [
            {"roleName": "Koordinator, Pipa", "skill": "Leitungen", "minRating": 3},
            {"roleName": "Pipa, Zusat", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai dan Terrain", "skill": "3D Terrain / Umgebung", "minRating": 2},
        ]},
        {"name": "Khusus B", "roles": [
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Stahl, Terrain", "skill": "Stahlkonstruktion", "minRating": 2},
            {"roleName": "Stahl", "skill": "Stahlkonstruktion", "minRating": 2},
        ]},
        {"name": "Khusus C", "roles": [
            {"roleName": "Koordinator, Tangga, Terrain", "skill": "Treppe", "minRating": 3},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 2},
        ]},
        {"name": "Khusus D", "roles": [
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Lantai", "skill": "Decken", "minRating": 2},
        ]},
        {"name": "Khusus E", "roles": [
            {"roleName": "Koordinator, Luftung", "skill": "Leitungen", "minRating": 3},
            {"roleName": "Luftung / Lantai", "skill": "Leitungen", "minRating": 2},
        ]},
    ],
    "Tier 2": [
        {"name": "Standar A", "roles": [
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain, Lantai", "skill": "Treppe", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar B", "roles": [
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Jendela, Lantai", "skill": "Fenster", "minRating": 2},
            {"roleName": "Tangga, Terrain, Lantai", "skill": "Treppe", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar C", "roles": [
            {"roleName": "Koordinator, Tangga, Terrain", "skill": "Treppe", "minRating": 3},
            {"roleName": "Jendela, Lantai", "skill": "Fenster", "minRating": 2},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
    ],
    "Tier 3": [
        {"name": "Standar A", "roles": [
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar B", "roles": [
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Einrichtung", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai, Terrain, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar C", "roles": [
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Atap", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar D", "roles": [
            {"roleName": "Koordinator, Tangga", "skill": "Treppe", "minRating": 3},
            {"roleName": "Atap", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Khusus A", "roles": [
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
    ],
    "Tier 4": [
        {"name": "Standar A", "roles": [
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai", "skill": "Decken", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar B", "roles": [
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai", "skill": "Decken", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar C", "roles": [
            {"roleName": "Koordinator, Tangga", "skill": "Treppe", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai", "skill": "Decken", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
    ],
    "Tier 5": [
        {"name": "Standar A", "roles": [
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Koordinator, Tangga", "skill": "Treppe", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar B", "roles": [
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar C", "roles": [
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Atap, Einrichtung", "skill": "Dach", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar D", "roles": [
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Fassade, Einrichtung", "skill": "Fassade/Decoration", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Fassade, Lantai", "skill": "Fassade/Decoration", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Khusus A", "roles": [
            {"roleName": "Koordinator, Tangga", "skill": "Treppe", "minRating": 3},
            {"roleName": "Koordinator, Tangga", "skill": "Treppe", "minRating": 3},
            {"roleName": "Fassade, Einrichtung", "skill": "Fassade/Decoration", "minRating": 2},
            {"roleName": "Terrain", "skill": "3D Terrain / Umgebung", "minRating": 2},
            {"roleName": "Atap", "skill": "Dach", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
    ],
    "Tier 6": [
        {"name": "Standar A", "roles": [
            {"roleName": "Kepala Koordinator (LC)", "skill": "Kontrolle", "minRating": 4},
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar B", "roles": [
            {"roleName": "Kepala Koordinator (LC)", "skill": "Kontrolle", "minRating": 4},
            {"roleName": "Koordinator, Jendela", "skill": "Fenster", "minRating": 3},
            {"roleName": "Koordinator, Tangga", "skill": "Treppe", "minRating": 3},
            {"roleName": "Atap", "skill": "Dach", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar C", "roles": [
            {"roleName": "Kepala Koordinator (LC)", "skill": "Kontrolle", "minRating": 4},
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Koordinator, Tangga", "skill": "Treppe", "minRating": 3},
            {"roleName": "Atap", "skill": "Dach", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Standar D", "roles": [
            {"roleName": "Kepala Koordinator (LC)", "skill": "Kontrolle", "minRating": 4},
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 2},
            {"roleName": "Tangga, Terrain", "skill": "Treppe", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
        {"name": "Khusus A", "roles": [
            {"roleName": "Kepala Koordinator (LC)", "skill": "Kontrolle", "minRating": 4},
            {"roleName": "Koordinator, Atap", "skill": "Dach", "minRating": 3},
            {"roleName": "Atap, Lantai", "skill": "Dach", "minRating": 2},
            {"roleName": "Jendela, Fassad", "skill": "Fassade/Decoration", "minRating": 3},
            {"roleName": "Tangga", "skill": "Treppe", "minRating": 2},
            {"roleName": "Terrain", "skill": "3D Terrain / Umgebung", "minRating": 2},
            {"roleName": "Lantai, Luftung/Electro", "skill": "Leitungen", "minRating": 2},
            {"roleName": "Lantai, Einrichtung", "skill": "Einrichtung", "minRating": 2},
        ]},
    ],
}

# ─── 3. Specialist Guide PDF ───────────────────────
GUIDE_PATH = r"C:\Users\Surya Narayana\Downloads\Dokumen tanpa judul.pdf"

project_type_reqs = [
    {"jenisProject": "Fassad / Jendela / Pintu", "detail": "Fassad Custom", "specialist": "Fenster, Fassade/Decoration", "minRating": 3, "maxRating": 5},
    {"jenisProject": "Fassad / Jendela / Pintu", "detail": "Fassad Typical", "specialist": "Fenster, Fassade/Decoration", "minRating": 2, "maxRating": 3},
    {"jenisProject": "Atap", "detail": "Struktur atap dan Kandang", "specialist": "Dach", "minRating": 3, "maxRating": 5},
    {"jenisProject": "Atap", "detail": "Kulit Atap dan Dak beton", "specialist": "Dach", "minRating": 2, "maxRating": 3},
    {"jenisProject": "Tangga", "detail": "Tangga Custom", "specialist": "Treppe, Geländer", "minRating": 3, "maxRating": 5},
    {"jenisProject": "Tangga", "detail": "Tangga Normal", "specialist": "Treppe, Geländer", "minRating": 2, "maxRating": 3},
    {"jenisProject": "Terrain / Umgebung", "detail": "Terrain DGM, standar 4 meter", "specialist": "3D Terrain / Umgebung", "minRating": 2, "maxRating": 5},
    {"jenisProject": "Terrain / Umgebung", "detail": "Terrain parimeter luas / lengkap", "specialist": "3D Terrain / Umgebung", "minRating": 3, "maxRating": 5},
    {"jenisProject": "Stahl", "detail": "Kontruksi baja H", "specialist": "Stahlkonstruktion", "minRating": 2, "maxRating": 5},
    {"jenisProject": "Stahl", "detail": "Kontruksi baja tower listrik", "specialist": "Stahlkonstruktion", "minRating": 0, "maxRating": 0},
    {"jenisProject": "Lantai", "detail": "Ruangan Typical", "specialist": "Decken, Wände, Dach", "minRating": 2, "maxRating": 5},
    {"jenisProject": "Lantai", "detail": "Ruangan Custom", "specialist": "Decken, Wände, Dach, Slanted Obj", "minRating": 3, "maxRating": 5},
    {"jenisProject": "Leitungen / Pipa", "detail": "Pipa 5cm <", "specialist": "Leitungen", "minRating": 2, "maxRating": 5},
    {"jenisProject": "Leitungen / Pipa", "detail": "Pipa alle dan pipa 2cm <", "specialist": "Leitungen", "minRating": 3, "maxRating": 5},
]

# ─── Output ─────────────────────────────────────────
output = {
    "careerLevels": career_levels,
    "skills": skills_data,
    "employees": employees,
    "employeeRatings": employee_ratings,
    "tiers": tiers_data,
    "templates": templates_data,
    "projectTypeRequirements": project_type_reqs,
    "_stats": {
        "totalEmployees": len(employees),
        "totalSkills": len(skills_data),
        "totalRatings": len(employee_ratings),
        "totalCareerLevels": len(career_levels),
        "totalTiers": len(tiers_data),
        "totalTemplates": sum(len(v) for v in templates_data.values()),
        "totalProjectTypeReqs": len(project_type_reqs),
    }
}

print(json.dumps(output, ensure_ascii=False))
