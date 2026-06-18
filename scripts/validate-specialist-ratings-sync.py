from __future__ import annotations

import importlib.util
import json
import sqlite3
from datetime import datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "prisma" / "dev.db"
XLSX_PATH = Path(
    r"D:\DATA SRI (BACKUP)\SRI_ARIANTINI\APRIL 2026\Data_admin_new\SPEZIALISTEN - 21.05.26.xlsx"
)
SYNC_SCRIPT = ROOT / "scripts" / "sync-specialist-ratings-from-excel.py"

SAMPLE_SKILLS = [
    "IT",
    "Register",
    "STATIC X7",
    "Timms",
    "Preparing",
    "Decken",
    "Wände",
    "Dach",
    "Türen",
    "Fenster",
]


def main() -> int:
    spec = importlib.util.spec_from_file_location("specialist_sync", SYNC_SCRIPT)
    if spec is None or spec.loader is None:
        raise RuntimeError("Cannot load sync script")
    sync = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sync)
    skills, staff_rows, _invalid = sync.load_excel(XLSX_PATH)
    excel_names = {row["name"] for row in staff_rows}
    excel_skill_names = {skill["name"] for skill in skills}
    excel_rating_keys = {
        (row["name"], rating["skillName"])
        for row in staff_rows
        for rating in row["ratings"]
    }
    matrix_year = datetime.now().year

    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    integrity = cur.execute("pragma integrity_check").fetchone()[0]
    active_count = cur.execute(
        "select count(*) from Employee where status = 'ACTIVE'"
    ).fetchone()[0]
    skill_count = cur.execute("select count(*) from Skill").fetchone()[0]

    scoped_rows = cur.execute(
        f"""
        select e.name as employee, s.name as skill, es.rating, es.ratingLabel
        from EmployeeSkill es
        join Employee e on e.id = es.employeeId
        join Skill s on s.id = es.skillId
        where e.name in ({",".join("?" for _ in excel_names)})
          and s.name in ({",".join("?" for _ in excel_skill_names)})
          and es.year = ?
        """,
        [*excel_names, *excel_skill_names, matrix_year],
    ).fetchall()
    scoped_rating_count = len(scoped_rows)
    db_rating_keys = {(row["employee"], row["skill"]) for row in scoped_rows}
    missing_from_db = sorted(excel_rating_keys - db_rating_keys)
    extra_in_db = [
        {
            "employee": row["employee"],
            "skill": row["skill"],
            "value": row["ratingLabel"] or row["rating"],
        }
        for row in scoped_rows
        if (row["employee"], row["skill"]) not in excel_rating_keys
    ]

    first_names = [
        dict(row)
        for row in cur.execute(
            """
            select name, [order]
            from Employee
            where status = 'ACTIVE'
            order by [order]
            limit 10
            """
        )
    ]
    last_names = [
        dict(row)
        for row in cur.execute(
            """
            select name, [order]
            from Employee
            where status = 'ACTIVE'
            order by [order] desc
            limit 5
            """
        )
    ][::-1]

    samples = {}
    for employee_name in ["Margi", "Eryan", "Sigit", "Eko"]:
        rows = cur.execute(
            f"""
            select s.name as skill, es.rating, es.ratingLabel
            from EmployeeSkill es
            join Employee e on e.id = es.employeeId
            join Skill s on s.id = es.skillId
            where e.name = ?
              and s.name in ({",".join("?" for _ in SAMPLE_SKILLS)})
              and es.year = ?
            order by s.[order]
            """,
            [employee_name, *SAMPLE_SKILLS, matrix_year],
        ).fetchall()
        samples[employee_name] = [
            {
                "skill": row["skill"],
                "value": row["ratingLabel"] or row["rating"],
            }
            for row in rows
        ]

    con.close()
    print(
        json.dumps(
            {
                "integrity": integrity,
                "activeEmployees": active_count,
                "skills": skill_count,
                "excelRatingCells": len(excel_rating_keys),
                "excelScopedRatings": scoped_rating_count,
                "missingExcelRatingsInDb": missing_from_db[:10],
                "extraDbRatingsNotInExcel": extra_in_db[:10],
                "firstNames": first_names,
                "lastNames": last_names,
                "samples": samples,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
