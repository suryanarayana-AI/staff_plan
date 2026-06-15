from __future__ import annotations

import json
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

LEGACY_NAME_MAP = {
    "eko": "tri eko",
    "de suka": "desuka",
    "gusadhi": "gus adhi",
}

POSITION_BY_EXCEL_NAME = {
    "Deny": "IT / Projektplanung",
    "Diah": "IT / Projektplanung",
    "Eva": "IT / Projektplanung",
    "Kurniawan": "Training",
    "Ruth": "Training",
    "Okta": "Training",
    "Pande": "Training",
}


def norm(value: str) -> str:
    return " ".join(str(value).strip().lower().split())


def parse_excel_date(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=timezone.utc).isoformat()
    raw = str(value).strip()
    try:
        parsed = datetime.strptime(raw, "%d.%m.%y")
    except ValueError:
        try:
            parsed = datetime.strptime(raw, "%d.%m.%Y")
        except ValueError:
            return None
    return parsed.replace(tzinfo=timezone.utc).isoformat()


def load_excel_staff(xlsx_path: Path):
    wb = openpyxl.load_workbook(xlsx_path, data_only=True)
    ws = wb["Specialist List"] if "Specialist List" in wb.sheetnames else wb.worksheets[0]
    staff = []
    for row in range(15, ws.max_row + 1):
        no = ws.cell(row=row, column=1).value
        name = ws.cell(row=row, column=2).value
        if name is None or not str(no or "").strip().isdigit():
            continue
        staff.append(
            {
                "name": " ".join(str(name).split()),
                "order": len(staff),
                "startDate": parse_excel_date(ws.cell(row=row, column=3).value),
            }
        )
    return staff


def main() -> int:
    xlsx_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    staff = load_excel_staff(xlsx_path)
    now = datetime.now(timezone.utc).isoformat()

    con = sqlite3.connect(DB_PATH)
    con.execute("pragma foreign_keys = on")
    cur = con.cursor()

    existing = cur.execute("select id, name, position, status from Employee").fetchall()
    by_norm = {norm(row[1]): row for row in existing}

    created = []
    renamed = []
    ordered = 0
    matched_ids = set()

    try:
        cur.execute("begin")
        for item in staff:
            excel_norm = norm(item["name"])
            existing_row = by_norm.get(excel_norm)
            if existing_row is None and excel_norm in LEGACY_NAME_MAP:
                existing_row = by_norm.get(LEGACY_NAME_MAP[excel_norm])

            if existing_row is None:
                employee_id = f"excel_{uuid4().hex}"
                position = POSITION_BY_EXCEL_NAME.get(item["name"], "")
                cur.execute(
                    """
                    insert into Employee
                      (id, name, position, status, [order], startDate, careerLevel, createdAt, updatedAt)
                    values (?, ?, ?, 'ACTIVE', ?, ?, 0, ?, ?)
                    """,
                    (employee_id, item["name"], position, item["order"], item["startDate"], now, now),
                )
                created.append(item["name"])
                matched_ids.add(employee_id)
                continue

            employee_id, old_name, old_position, _old_status = existing_row
            position = old_position or POSITION_BY_EXCEL_NAME.get(item["name"], "")
            cur.execute(
                """
                update Employee
                set name = ?, position = ?, status = 'ACTIVE', [order] = ?, startDate = ?, updatedAt = ?
                where id = ?
                """,
                (item["name"], position, item["order"], item["startDate"], now, employee_id),
            )
            if old_name != item["name"]:
                renamed.append({"from": old_name, "to": item["name"]})
            ordered += 1
            matched_ids.add(employee_id)

        if matched_ids:
            placeholders = ",".join("?" for _ in matched_ids)
            cur.execute(
                f"update Employee set status = 'INACTIVE', updatedAt = ? where status = 'ACTIVE' and id not in ({placeholders})",
                [now, *matched_ids],
            )
            inactivated = cur.rowcount
        else:
            inactivated = 0

        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()

    print(
        json.dumps(
            {
                "excelStaff": len(staff),
                "orderedExisting": ordered,
                "created": created,
                "renamed": renamed,
                "inactivatedExtraActive": inactivated,
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
