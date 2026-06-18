from __future__ import annotations

import json
import re
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import openpyxl


ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "prisma" / "dev.db"
DEFAULT_XLSX = Path(
    r"D:\DATA SRI (BACKUP)\SRI_ARIANTINI\APRIL 2026\Data_admin_new\SPEZIALISTEN - 21.05.26.xlsx"
)

SKILL_COLUMNS = [
    (5, "IT"),
    (6, "Register"),
    (7, "STATIC X7"),
    (8, "Timms"),
    (9, "Einstellungen Projekt-Info"),
    (10, "Preparing"),
    (11, "Middelling"),
    (12, "Training / Meeting"),
    (13, "AV Daten"),
    (14, "Decken"),
    (15, "Wände"),
    (16, "Dach"),
    (17, "Slanted Obj"),
    (18, "Türen"),
    (19, "Fenster"),
    (20, "Einrichtung"),
    (21, "Treppe"),
    (22, "Geländer"),
    (23, "Stahlkonstruktion"),
    (24, "Mastskelett"),
    (25, "Leitungen"),
    (26, "Fassade/Decoration"),
    (27, "3D Terrain / Umgebung"),
    (28, "Geländemodell"),
    (29, "Bemassung"),
    (30, "Masslinien"),
    (31, "Hotlinks"),
    (32, "Beschriftungen"),
    (33, "Layout / Partner"),
    (34, "Additional AC Tools"),
    (35, "Import- & Export-Übersetzer"),
    (36, "3D Übersetzer"),
    (37, "PointCab Übersetzer"),
    (38, "Autodesk Übersetzer"),
    (39, "Kontrolle"),
    (40, "Add-On"),
    (41, "BIMx"),
    (42, "Rhino"),
    (43, "PointCab Origin"),
    (44, "PointCab Plugin"),
    (45, "Werbung"),
    (46, "Bibliotheken / Attribute"),
    (47, "Favoriten"),
    (48, "Migration"),
    (49, "Layer"),
    (50, "BIM Cloud"),
    (51, "Trainer"),
    (52, "Kontrolle/ Finishing"),
    (53, "BIMmTOOL"),
    (54, "2D"),
]


def norm(value: object) -> str:
    return " ".join(str(value or "").strip().lower().split())


def clean_text(value: object) -> str:
    if value is None:
        return ""
    return " ".join(str(value).replace("\n", " ").split())


def clean_category(value: object, fallback: str) -> str:
    category = re.sub(r"\s*\[[^\]]+\]\s*$", "", clean_text(value)).strip()
    return category or fallback


def parse_difficulty(value: object) -> int:
    text = clean_text(value)
    return text.count("*")


def parse_rating(value: object):
    if value is None:
        return None
    if isinstance(value, str) and not value.strip():
        return None

    if isinstance(value, (int, float)):
        number = int(value)
        if number == value and 0 <= number <= 6:
            return {"rating": number, "ratingLabel": ""}
        if abs(float(value) - 5.1) < 0.000001:
            return {"rating": 5, "ratingLabel": ""}
        return {"invalid": str(value)}

    raw = clean_text(value)
    upper = raw.upper()
    if upper in {"M", "W"}:
        return {"rating": 6, "ratingLabel": upper}
    if upper == "WM":
        return {"rating": 6, "ratingLabel": "M"}
    if upper == "X":
        return {"rating": 5, "ratingLabel": "x"}
    if re.fullmatch(r"[0-6]", raw):
        return {"rating": int(raw), "ratingLabel": ""}
    return {"invalid": raw}


def load_excel(xlsx_path: Path):
    workbook = openpyxl.load_workbook(xlsx_path, data_only=True)
    worksheet = (
        workbook["Specialist List"]
        if "Specialist List" in workbook.sheetnames
        else workbook.worksheets[0]
    )

    skills = []
    for order, (column, name) in enumerate(SKILL_COLUMNS):
        skills.append(
            {
                "column": column,
                "name": name,
                "category": clean_category(worksheet.cell(row=13, column=column).value, name),
                "description": clean_text(worksheet.cell(row=14, column=column).value),
                "difficulty": parse_difficulty(worksheet.cell(row=12, column=column).value),
                "order": order,
            }
        )

    staff_rows = []
    invalid_values = []
    for row in range(15, worksheet.max_row + 1):
        no = worksheet.cell(row=row, column=1).value
        name = worksheet.cell(row=row, column=2).value
        if name is None or not str(no or "").strip().isdigit():
            continue

        ratings = []
        for skill in skills:
            parsed = parse_rating(worksheet.cell(row=row, column=skill["column"]).value)
            if parsed is None:
                continue
            if "invalid" in parsed:
                invalid_values.append(
                    {
                        "row": row,
                        "staff": clean_text(name),
                        "skill": skill["name"],
                        "value": parsed["invalid"],
                    }
                )
                continue
            ratings.append(
                {
                    "skillName": skill["name"],
                    "rating": parsed["rating"],
                    "ratingLabel": parsed["ratingLabel"],
                }
            )

        staff_rows.append(
            {
                "name": clean_text(name),
                "ratings": ratings,
            }
        )

    return skills, staff_rows, invalid_values


def placeholders(values) -> str:
    return ",".join("?" for _ in values)


def main() -> int:
    xlsx_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    skills, staff_rows, invalid_values = load_excel(xlsx_path)
    now = datetime.now(timezone.utc).isoformat()

    con = sqlite3.connect(DB_PATH)
    con.execute("pragma foreign_keys = on")
    cur = con.cursor()

    created_skills = []
    skipped_existing_skills = 0
    unmatched_staff = []

    try:
        cur.execute("begin")

        existing_skills = {
            norm(row[1]): row
            for row in cur.execute("select id, name from Skill").fetchall()
        }
        skill_ids_by_name = {}
        for skill in skills:
            existing = existing_skills.get(norm(skill["name"]))
            if existing is None:
                skill_id = f"excel_skill_{uuid4().hex}"
                cur.execute(
                    """
                    insert into Skill
                      (id, name, category, description, difficulty, [order], createdAt, updatedAt)
                    values (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        skill_id,
                        skill["name"],
                        skill["category"],
                        skill["description"],
                        skill["difficulty"],
                        skill["order"],
                        now,
                        now,
                    ),
                )
                created_skills.append(skill["name"])
            else:
                skill_id = existing[0]
                skipped_existing_skills += 1
            skill_ids_by_name[skill["name"]] = skill_id

        employees = {
            norm(row[1]): row
            for row in cur.execute(
                "select id, name from Employee where status = 'ACTIVE'"
            ).fetchall()
        }
        employee_ids = []
        for staff in staff_rows:
            employee = employees.get(norm(staff["name"]))
            if employee is None:
                unmatched_staff.append(staff["name"])
                continue
            staff["employeeId"] = employee[0]
            employee_ids.append(employee[0])

        existing_ratings = set()
        matrix_year = datetime.now(timezone.utc).year
        skill_ids = list(skill_ids_by_name.values())
        if employee_ids and skill_ids:
            sql = f"""
                select employeeId, skillId
                from EmployeeSkill
                where employeeId in ({placeholders(employee_ids)})
                  and skillId in ({placeholders(skill_ids)})
                  and year = ?
            """
            existing_ratings = set(cur.execute(sql, [*employee_ids, *skill_ids, matrix_year]).fetchall())

        inserted_ratings = 0
        skipped_existing_ratings = 0
        for staff in staff_rows:
            employee_id = staff.get("employeeId")
            if not employee_id:
                continue
            for rating in staff["ratings"]:
                skill_id = skill_ids_by_name[rating["skillName"]]
                if (employee_id, skill_id) in existing_ratings:
                    skipped_existing_ratings += 1
                    continue
                cur.execute(
                    """
                    insert into EmployeeSkill
                      (id, employeeId, skillId, year, rating, ratingLabel, createdAt, updatedAt)
                    values (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        f"excel_rating_{uuid4().hex}",
                        employee_id,
                        skill_id,
                        matrix_year,
                        rating["rating"],
                        rating["ratingLabel"],
                        now,
                        now,
                    ),
                )
                inserted_ratings += 1
                existing_ratings.add((employee_id, skill_id))

        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()

    print(
        json.dumps(
            {
                "excelStaff": len(staff_rows),
                "excelSkills": len(skills),
                "excelRatingCells": sum(len(row["ratings"]) for row in staff_rows),
                "createdSkills": created_skills,
                "skippedExistingSkills": skipped_existing_skills,
                "insertedRatings": inserted_ratings,
                "skippedExistingRatings": skipped_existing_ratings,
                "unmatchedStaff": unmatched_staff,
                "invalidValues": invalid_values,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
