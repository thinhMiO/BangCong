import os
import sqlite3
import json
import time
from datetime import datetime
from typing import Dict, Any, List, Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, BackgroundTasks, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
import uvicorn

DB_PATH = os.path.join(os.path.dirname(__file__), "database.sqlite")

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with get_db() as conn:
        cursor = conn.cursor()
        # Table 0: Employees
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS employees (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                dept TEXT,
                card_id TEXT,
                start_date TEXT,
                probation_end_date TEXT,
                annual_leave_total REAL DEFAULT 10,
                created_at TEXT,
                updated_at TEXT
            )
        """)
        cursor.execute("""
            INSERT OR IGNORE INTO employees (id, name, dept, card_id, start_date, probation_end_date, annual_leave_total)
            VALUES ('emp_default', 'Nguyễn Công Thịnh', '工程部 (Bộ phận Kỹ thuật)', '1028', '21/7/2025', '20/9/2025', 10)
        """)

        # Table 1: Attendance days with foreign key to employees
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS attendance (
                emp_id TEXT NOT NULL DEFAULT 'emp_default',
                year INTEGER NOT NULL,
                month INTEGER NOT NULL,
                day INTEGER NOT NULL,
                shift TEXT NOT NULL,
                std REAL,
                actual REAL,
                ot130 REAL,
                ot150 REAL,
                ot200 REAL,
                ot210 REAL,
                ot270 REAL,
                ot300 REAL,
                ot390 REAL,
                leave_type TEXT,
                leave_paid REAL,
                leave_unpaid REAL,
                notes TEXT,
                updated_at TEXT,
                PRIMARY KEY (emp_id, year, month, day),
                FOREIGN KEY (emp_id) REFERENCES employees(id) ON DELETE CASCADE
            )
        """)
        try:
            cursor.execute("ALTER TABLE attendance ADD COLUMN notes TEXT")
        except sqlite3.OperationalError:
            pass
        
        # Table 2: Salary Configuration with foreign key to employees & all bonus fields
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS salary_config (
                emp_id TEXT NOT NULL DEFAULT 'emp_default',
                year INTEGER NOT NULL,
                month INTEGER NOT NULL,
                base_salary REAL DEFAULT 6300000,
                pos_allowance REAL DEFAULT 2450000,
                sen_allowance REAL DEFAULT 100000,
                kpi_coeff REAL DEFAULT 1.0,
                allowance_gas REAL DEFAULT 500000,
                allowance_house REAL DEFAULT 500000,
                allowance_child REAL DEFAULT 0,
                allowance_safety REAL DEFAULT 0,
                allowance_night REAL DEFAULT 0,
                allowance_meal_night REAL DEFAULT 0,
                allowance_period REAL DEFAULT 0,
                allowance_other REAL DEFAULT 0,
                bonus_attendance REAL DEFAULT 600000,
                bonus_full_attendance REAL DEFAULT 0,
                bonus_efficiency REAL DEFAULT 0,
                bonus_quality_star REAL DEFAULT 0,
                bonus_performance REAL DEFAULT 0,
                bonus_kpi REAL DEFAULT 3050000,
                bonus_recruitment REAL DEFAULT 0,
                is_tax_exempt INTEGER DEFAULT 1,
                bank_account TEXT DEFAULT 'STK: 102884878810',
                bank_name TEXT DEFAULT 'VietinBank',
                updated_at TEXT,
                PRIMARY KEY (emp_id, year, month),
                FOREIGN KEY (emp_id) REFERENCES employees(id) ON DELETE CASCADE
            )
        """)

        # Table 3: App Settings (Google Drive Webhook, etc.)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT,
                updated_at TEXT
            )
        """)
        conn.commit()

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    seed_sample_if_empty()
    yield

app = FastAPI(title="Hệ Thống Chấm Công & Tính Lương", lifespan=lifespan)

# Allow CORS for any origin so user can run from anywhere
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ----------------- PYDANTIC SCHEMAS -----------------
class DayAttendance(BaseModel):
    shift: Optional[str] = "day"
    std: Optional[Any] = None
    actual: Optional[Any] = None
    ot130: Optional[Any] = None
    ot150: Optional[Any] = None
    ot200: Optional[Any] = None
    ot210: Optional[Any] = None
    ot270: Optional[Any] = None
    ot300: Optional[Any] = None
    ot390: Optional[Any] = None
    leave_type: Optional[str] = ""
    leave_paid: Optional[float] = 0
    leave_unpaid: Optional[float] = 0
    notes: Optional[Dict[str, str]] = None

class MonthAttendancePayload(BaseModel):
    emp_id: Optional[str] = "emp_default"
    year: int
    month: int
    days: Dict[int, DayAttendance]

class SalaryConfigPayload(BaseModel):
    emp_id: Optional[str] = "emp_default"
    year: int
    month: int
    base_salary: Optional[float] = 6300000
    pos_allowance: Optional[float] = 2450000
    sen_allowance: Optional[float] = 100000
    kpi_coeff: Optional[float] = 1.0
    allowance_gas: Optional[float] = 500000
    allowance_house: Optional[float] = 500000
    allowance_child: Optional[float] = 0
    allowance_safety: Optional[float] = 0
    allowance_night: Optional[float] = 0
    allowance_meal_night: Optional[float] = 0
    allowance_period: Optional[float] = 0
    allowance_other: Optional[float] = 0
    bonus_attendance: Optional[float] = 600000
    bonus_full_attendance: Optional[float] = 0
    bonus_efficiency: Optional[float] = 0
    bonus_quality_star: Optional[float] = 0
    bonus_performance: Optional[float] = 0
    bonus_kpi: Optional[float] = 3050000
    bonus_recruitment: Optional[float] = 0
    is_tax_exempt: Optional[int] = 1
    bank_account: Optional[str] = "STK: 102884878810"
    bank_name: Optional[str] = "VietinBank"

class EmployeePayload(BaseModel):
    id: str
    name: str
    dept: Optional[str] = ""
    card_id: Optional[str] = ""
    start_date: Optional[str] = ""
    probation_end_date: Optional[str] = ""
    annual_leave_total: Optional[float] = 10

def to_num(val):
    if val is None or val == "":
        return None
    try:
        return float(val)
    except:
        return None

def seed_sample_if_empty():
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT COUNT(*) as count FROM attendance WHERE emp_id = 'emp_default'")
        cnt = cursor.fetchone()["count"]
        if cnt == 0:
            # Seed Month 12 (Day Shift sample) and Month 11 (Night Shift sample) for 2026 for emp_default
            year = 2026
            emp_id = "emp_default"
            now_iso = datetime.now().isoformat()
            
            # Ensure emp_default exists in employees table
            cursor.execute("""
                INSERT OR IGNORE INTO employees (id, name, dept, card_id, start_date, probation_end_date, annual_leave_total)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (emp_id, "Nguyễn Công Thịnh", "工程部 (Bộ phận Kỹ thuật)", "1028", "21/7/2025", "20/9/2025", 10))

            # Month 12
            for d in range(1, 32):
                dt = datetime(year, 12, d)
                is_sun = (dt.weekday() == 6)
                if is_sun:
                    shift, std, act, ot150, ot200 = "off", None, None, 3, None
                elif d in [3, 10, 17]:
                    shift, std, act, ot150, ot200 = "day", 8, 8, None, 11
                elif d == 24:
                    shift, std, act, ot150, ot200 = "day", 8, 8, None, None
                else:
                    shift, std, act, ot150, ot200 = "day", 8, 8, 3, None
                
                cursor.execute("""
                    INSERT OR REPLACE INTO attendance 
                    (emp_id, year, month, day, shift, std, actual, ot130, ot150, ot200, ot210, ot270, ot300, ot390, leave_type, leave_paid, leave_unpaid, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0, ?)
                """, (emp_id, year, 12, d, shift, std, act, None, ot150, ot200, None, None, None, None, now_iso))
            
            # Month 11
            for d in range(1, 31):
                dt = datetime(year, 11, d)
                is_sun = (dt.weekday() == 6)
                if is_sun:
                    if d == 1:
                        shift, std, act, ot130, ot150, ot200, ot210, ot270 = "off", None, None, None, None, None, None, None
                    else:
                        shift, std, act, ot130, ot150, ot200, ot210, ot270 = "night", None, None, None, None, 4.5 if d in [8, 15] else 4, None, 7.75
                elif d == 24:
                    shift, std, act, ot130, ot150, ot200, ot210, ot270 = "day", 8, 8, None, None, None, None, None
                elif d in [6, 9, 12, 21, 28]:
                    shift, std, act, ot130, ot150, ot200, ot210, ot270 = "night", 8, 2, 6, 2.5, None, 1.75, None
                elif d == 10:
                    shift, std, act, ot130, ot150, ot200, ot210, ot270 = "night", 8, 2, 6, 3, None, 1.75, None
                elif d == 20:
                    shift, std, act, ot130, ot150, ot200, ot210, ot270 = "night", 8, 2, 6, 2, None, 6.05, None
                elif d in [7, 14]:
                    shift, std, act, ot130, ot150, ot200, ot210, ot270 = "night", 8, 2, 6, 1.5, None, 1.75, None
                else:
                    shift, std, act, ot130, ot150, ot200, ot210, ot270 = "night", 8, 2, 6, 2, None, 1.75, None
                
                cursor.execute("""
                    INSERT OR REPLACE INTO attendance 
                    (emp_id, year, month, day, shift, std, actual, ot130, ot150, ot200, ot210, ot270, ot300, ot390, leave_type, leave_paid, leave_unpaid, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, 0, ?)
                """, (emp_id, year, 11, d, shift, std, act, ot130, ot150, ot200, ot210, ot270, None, None, now_iso))
            
            # Default Configs for emp_default
            cursor.execute("""
                INSERT OR REPLACE INTO salary_config 
                (emp_id, year, month, base_salary, pos_allowance, sen_allowance, kpi_coeff, allowance_gas, allowance_house, 
                 allowance_night, allowance_meal_night, bonus_attendance, bonus_full_attendance, bonus_efficiency,
                 bonus_quality_star, bonus_performance, bonus_kpi, bonus_recruitment, is_tax_exempt, updated_at)
                VALUES (?, 2026, 12, 6300000, 2450000, 100000, 1.0, 500000, 500000, 0, 0, 600000, 0, 0, 0, 0, 3050000, 0, 1, ?)
            """, (emp_id, now_iso))
            
            cursor.execute("""
                INSERT OR REPLACE INTO salary_config 
                (emp_id, year, month, base_salary, pos_allowance, sen_allowance, kpi_coeff, allowance_gas, allowance_house, 
                 allowance_night, allowance_meal_night, bonus_attendance, bonus_full_attendance, bonus_efficiency,
                 bonus_quality_star, bonus_performance, bonus_kpi, bonus_recruitment, is_tax_exempt, updated_at)
                VALUES (?, 2026, 11, 6300000, 2450000, 100000, 1.0, 500000, 500000, 780000, 650000, 600000, 0, 0, 0, 0, 3050000, 0, 1, ?)
            """, (emp_id, now_iso))
            
            conn.commit()

# ----------------- API ROUTES -----------------
@app.get("/api/status")
def get_status():
    return {
        "status": "online",
        "message": "Backend Chấm Công & Tính Lương đang hoạt động (Đa nhân viên)",
        "database": "SQLite (Foreign Key: emp_id)",
        "timestamp": datetime.now().isoformat()
    }

@app.get("/api/employees")
def list_employees():
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM employees ORDER BY rowid ASC")
        rows = cursor.fetchall()
        return {"employees": [dict(r) for r in rows]}

@app.post("/api/employees")
def save_employee(payload: EmployeePayload):
    now_iso = datetime.now().isoformat()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO employees (id, name, dept, card_id, start_date, probation_end_date, annual_leave_total, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                dept = excluded.dept,
                card_id = excluded.card_id,
                start_date = excluded.start_date,
                probation_end_date = excluded.probation_end_date,
                annual_leave_total = excluded.annual_leave_total,
                updated_at = excluded.updated_at
        """, (payload.id, payload.name, payload.dept, payload.card_id, payload.start_date, payload.probation_end_date, payload.annual_leave_total, now_iso, now_iso))
        conn.commit()
    return {"success": True, "message": f"Đã lưu hồ sơ nhân viên {payload.name}"}

@app.delete("/api/employees/{emp_id}")
def delete_employee(emp_id: str):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM employees WHERE id = ?", (emp_id,))
        cursor.execute("DELETE FROM attendance WHERE emp_id = ?", (emp_id,))
        cursor.execute("DELETE FROM salary_config WHERE emp_id = ?", (emp_id,))
        conn.commit()
    return {"success": True, "message": f"Đã xóa nhân viên {emp_id}"}

@app.post("/api/reset-all")
def reset_all_database():
    now_iso = datetime.now().isoformat()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM attendance")
        cursor.execute("DELETE FROM salary_config")
        cursor.execute("DELETE FROM employees")
        cursor.execute("""
            INSERT INTO employees (id, name, dept, card_id, start_date, probation_end_date, annual_leave_total, created_at, updated_at)
            VALUES ('emp_default', 'Nhân viên mới', 'Bộ phận Kỹ thuật', 'NV0001', '01/01/2026', '01/03/2026', 12, ?, ?)
        """, (now_iso, now_iso))
        for yr in [2026, 2027]:
            for m in range(1, 13):
                cursor.execute("""
                    INSERT INTO salary_config 
                    (emp_id, year, month, base_salary, pos_allowance, sen_allowance, kpi_coeff, allowance_gas, allowance_house,
                     allowance_night, allowance_meal_night, bonus_attendance, bonus_full_attendance, bonus_efficiency,
                     bonus_quality_star, bonus_performance, bonus_kpi, bonus_recruitment, is_tax_exempt, bank_account, bank_name, updated_at)
                    VALUES ('emp_default', ?, ?, 6300000, 2450000, 100000, 1.0, 500000, 500000, 0, 0, 600000, 0, 0, 0, 0, 3050000, 0, 1, '', 'VietinBank', ?)
                """, (yr, m, now_iso))
        conn.commit()
    return {"success": True, "message": "Đã xóa sạch toàn bộ dữ liệu hệ thống."}

@app.get("/api/attendance/{year}")
def get_year_attendance(year: int, emp_id: str = Query("emp_default")):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT month, day, shift, std, actual, ot130, ot150, ot200, ot210, ot270, ot300, ot390, leave_type, leave_paid, leave_unpaid, notes 
            FROM attendance 
            WHERE emp_id = ? AND year = ?
            ORDER BY month ASC, day ASC
        """, (emp_id, year))
        rows = cursor.fetchall()
        months_dict = {}
        for r in rows:
            m = r["month"]
            if m not in months_dict:
                months_dict[m] = {}
            parsed_notes = None
            raw_notes = r["notes"] if "notes" in r.keys() else None
            if raw_notes:
                try:
                    tmp = json.loads(raw_notes)
                    if isinstance(tmp, dict) and tmp:
                        parsed_notes = tmp
                except Exception:
                    parsed_notes = None
            row_obj = {
                "shift": r["shift"],
                "std": r["std"] if r["std"] is not None else "",
                "actual": r["actual"] if r["actual"] is not None else "",
                "ot130": r["ot130"] if r["ot130"] is not None else "",
                "ot150": r["ot150"] if r["ot150"] is not None else "",
                "ot200": r["ot200"] if r["ot200"] is not None else "",
                "ot210": r["ot210"] if r["ot210"] is not None else "",
                "ot270": r["ot270"] if r["ot270"] is not None else "",
                "ot300": r["ot300"] if r["ot300"] is not None else "",
                "ot390": r["ot390"] if r["ot390"] is not None else "",
                "leave_type": r["leave_type"] if "leave_type" in r.keys() and r["leave_type"] is not None else "",
                "leave_paid": r["leave_paid"] if "leave_paid" in r.keys() and r["leave_paid"] is not None else 0,
                "leave_unpaid": r["leave_unpaid"] if "leave_unpaid" in r.keys() and r["leave_unpaid"] is not None else 0
            }
            if parsed_notes:
                row_obj["notes"] = parsed_notes
            months_dict[m][r["day"]] = row_obj
        return {"emp_id": emp_id, "year": year, "months": months_dict}

@app.get("/api/attendance/{year}/{month}")
def get_attendance(year: int, month: int, emp_id: str = Query("emp_default")):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT day, shift, std, actual, ot130, ot150, ot200, ot210, ot270, ot300, ot390, leave_type, leave_paid, leave_unpaid, notes 
            FROM attendance 
            WHERE emp_id = ? AND year = ? AND month = ?
            ORDER BY day ASC
        """, (emp_id, year, month))
        rows = cursor.fetchall()
        
        days_dict = {}
        for r in rows:
            parsed_notes = None
            raw_notes = r["notes"] if "notes" in r.keys() else None
            if raw_notes:
                try:
                    tmp = json.loads(raw_notes)
                    if isinstance(tmp, dict) and tmp:
                        parsed_notes = tmp
                except Exception:
                    parsed_notes = None
            row_obj = {
                "shift": r["shift"],
                "std": r["std"] if r["std"] is not None else "",
                "actual": r["actual"] if r["actual"] is not None else "",
                "ot130": r["ot130"] if r["ot130"] is not None else "",
                "ot150": r["ot150"] if r["ot150"] is not None else "",
                "ot200": r["ot200"] if r["ot200"] is not None else "",
                "ot210": r["ot210"] if r["ot210"] is not None else "",
                "ot270": r["ot270"] if r["ot270"] is not None else "",
                "ot300": r["ot300"] if r["ot300"] is not None else "",
                "ot390": r["ot390"] if r["ot390"] is not None else "",
                "leave_type": r["leave_type"] if "leave_type" in r.keys() and r["leave_type"] is not None else "",
                "leave_paid": r["leave_paid"] if "leave_paid" in r.keys() and r["leave_paid"] is not None else 0,
                "leave_unpaid": r["leave_unpaid"] if "leave_unpaid" in r.keys() and r["leave_unpaid"] is not None else 0
            }
            if parsed_notes:
                row_obj["notes"] = parsed_notes
            days_dict[r["day"]] = row_obj
        return {"emp_id": emp_id, "year": year, "month": month, "days": days_dict}

@app.post("/api/attendance/{year}/{month}")
def save_month_attendance(year: int, month: int, payload: MonthAttendancePayload, background_tasks: BackgroundTasks, emp_id: Optional[str] = Query(None)):
    target_emp_id = payload.emp_id or emp_id or "emp_default"
    now_iso = datetime.now().isoformat()
    with get_db() as conn:
        cursor = conn.cursor()
        # Ensure employee row exists
        cursor.execute("INSERT OR IGNORE INTO employees (id, name) VALUES (?, ?)", (target_emp_id, target_emp_id))
        
        for day, item in payload.days.items():
            notes_json = json.dumps(item.notes, ensure_ascii=False) if isinstance(item.notes, dict) and item.notes else None
            cursor.execute("""
                INSERT OR REPLACE INTO attendance 
                (emp_id, year, month, day, shift, std, actual, ot130, ot150, ot200, ot210, ot270, ot300, ot390, leave_type, leave_paid, leave_unpaid, notes, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                target_emp_id, year, month, int(day), item.shift or "day",
                to_num(item.std), to_num(item.actual),
                to_num(item.ot130), to_num(item.ot150), to_num(item.ot200),
                to_num(item.ot210), to_num(item.ot270), to_num(item.ot300), to_num(item.ot390),
                item.leave_type or "", to_num(item.leave_paid) or 0, to_num(item.leave_unpaid) or 0,
                notes_json,
                now_iso
            ))
        conn.commit()
    
    # Auto-sync to Google Drive in background if configured
    background_tasks.add_task(trigger_gdrive_sync)
    return {"success": True, "emp_id": target_emp_id, "message": f"Đã lưu chấm công Tháng {month}/{year} của nhân viên {target_emp_id} thành công."}

@app.get("/api/config/{year}")
def get_year_config(year: int, emp_id: str = Query("emp_default")):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM salary_config WHERE emp_id = ? AND year = ?", (emp_id, year))
        rows = cursor.fetchall()
        configs = {r["month"]: dict(r) for r in rows}
        
        # Nếu năm này chưa đủ 12 tháng, lấy cấu hình mới nhất kế thừa cho các tháng còn thiếu
        cursor.execute("SELECT * FROM salary_config WHERE emp_id = ? ORDER BY year DESC, month DESC LIMIT 1", (emp_id,))
        latest_row = cursor.fetchone()
        latest_dict = dict(latest_row) if latest_row else {
            "emp_id": emp_id, "year": year, "base_salary": 6300000,
            "pos_allowance": 2450000 if emp_id == "emp_default" else 0,
            "sen_allowance": 100000 if emp_id == "emp_default" else 0,
            "kpi_coeff": 1.0, "allowance_gas": 500000, "allowance_house": 500000,
            "allowance_child": 0, "allowance_safety": 0, "allowance_night": 0, "allowance_meal_night": 0,
            "allowance_period": 0, "allowance_other": 0, "bonus_attendance": 600000, "bonus_full_attendance": 0,
            "bonus_efficiency": 0, "bonus_quality_star": 0, "bonus_performance": 0, "bonus_kpi": 3050000,
            "bonus_recruitment": 0, "is_tax_exempt": 1,
            "bank_account": "STK: 102884878810" if emp_id == "emp_default" else "",
            "bank_name": "VietinBank" if emp_id == "emp_default" else ""
        }
        
        for m in range(1, 13):
            if m not in configs:
                # Kế thừa cấu hình mới nhất
                cfg_copy = dict(latest_dict)
                cfg_copy["year"] = year
                cfg_copy["month"] = m
                configs[m] = cfg_copy
                
        return {"emp_id": emp_id, "year": year, "configs": configs}

@app.post("/api/cleanup-and-sync-latest")
def cleanup_and_sync_latest(emp_id: Optional[str] = Query("emp_default")):
    now_iso = datetime.now().isoformat()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM salary_config WHERE emp_id = ? ORDER BY year DESC, month DESC LIMIT 1", (emp_id,))
        latest = cursor.fetchone()
        base_sal = latest["base_salary"] if latest else 6300000
        pos_allowance = latest["pos_allowance"] if latest else (2450000 if emp_id == "emp_default" else 0)
        sen_allowance = latest["sen_allowance"] if latest else (100000 if emp_id == "emp_default" else 0)
        kpi_coeff = latest["kpi_coeff"] if latest else 1.0
        bonus_kpi = latest["bonus_kpi"] if latest else 3050000
        bonus_att = latest["bonus_attendance"] if latest else 600000
        bank_acc = latest["bank_account"] if latest else ("STK: 102884878810" if emp_id == "emp_default" else "")
        bank_name = latest["bank_name"] if latest else ("VietinBank" if emp_id == "emp_default" else "")

        # Quét và đồng bộ các năm 2026, 2027 cho các tháng chưa có công thực tế
        for yr in [2026, 2027]:
            for m in range(1, 13):
                cursor.execute("""
                    SELECT count(*) FROM attendance 
                    WHERE emp_id = ? AND year = ? AND month = ? AND (actual > 0 OR shift = 'night' OR leave_type != '')
                """, (emp_id, yr, m))
                has_worked = cursor.fetchone()[0] > 0
                if not has_worked:
                    cursor.execute("""
                        INSERT OR REPLACE INTO salary_config 
                        (emp_id, year, month, base_salary, pos_allowance, sen_allowance, kpi_coeff, allowance_gas, allowance_house,
                         allowance_night, allowance_meal_night, bonus_attendance, bonus_full_attendance, bonus_efficiency,
                         bonus_quality_star, bonus_performance, bonus_kpi, bonus_recruitment, is_tax_exempt, bank_account, bank_name, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, 500000, 500000, 0, 0, ?, 0, 0, 0, 0, ?, 0, 1, ?, ?, ?)
                    """, (emp_id, yr, m, base_sal, pos_allowance, sen_allowance, kpi_coeff, bonus_att, bonus_kpi, bank_acc, bank_name, now_iso))
        conn.commit()
    return {"success": True, "emp_id": emp_id, "message": f"Đã dọn dẹp và đồng bộ mức lương mới nhất ({base_sal}) cho tất cả các tháng chưa đi làm."}

@app.get("/api/config/{year}/{month}")
def get_salary_config(year: int, month: int, emp_id: str = Query("emp_default")):
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM salary_config WHERE emp_id = ? AND year = ? AND month = ?", (emp_id, year, month))
        row = cursor.fetchone()
        if not row:
            # Fallback to general default for this employee
            return {
                "emp_id": emp_id,
                "year": year,
                "month": month,
                "base_salary": 6300000,
                "pos_allowance": 2450000 if emp_id == "emp_default" else 0,
                "sen_allowance": 100000 if emp_id == "emp_default" else 0,
                "kpi_coeff": 1.0,
                "allowance_gas": 500000,
                "allowance_house": 500000,
                "allowance_child": 0,
                "allowance_safety": 0,
                "allowance_night": 780000 if (month == 11 and emp_id == "emp_default") else 0,
                "allowance_meal_night": 650000 if (month == 11 and emp_id == "emp_default") else 0,
                "allowance_period": 0,
                "allowance_other": 0,
                "bonus_attendance": 600000,
                "bonus_full_attendance": 0,
                "bonus_efficiency": 0,
                "bonus_quality_star": 0,
                "bonus_performance": 0,
                "bonus_kpi": 3050000,
                "bonus_recruitment": 0,
                "is_tax_exempt": 1,
                "bank_account": "STK: 102884878810" if emp_id == "emp_default" else "",
                "bank_name": "VietinBank" if emp_id == "emp_default" else ""
            }
        return dict(row)

@app.post("/api/config/{year}/{month}")
def save_salary_config(year: int, month: int, payload: SalaryConfigPayload, background_tasks: BackgroundTasks, emp_id: Optional[str] = Query(None)):
    target_emp_id = payload.emp_id or emp_id or "emp_default"
    now_iso = datetime.now().isoformat()
    with get_db() as conn:
        cursor = conn.cursor()
        # Ensure employee exists
        cursor.execute("INSERT OR IGNORE INTO employees (id, name) VALUES (?, ?)", (target_emp_id, target_emp_id))
        
        cursor.execute("""
            INSERT OR REPLACE INTO salary_config 
            (emp_id, year, month, base_salary, pos_allowance, sen_allowance, kpi_coeff, 
             allowance_gas, allowance_house, allowance_child, allowance_safety, 
             allowance_night, allowance_meal_night, allowance_period, allowance_other, 
             bonus_attendance, bonus_full_attendance, bonus_efficiency, bonus_quality_star,
             bonus_performance, bonus_kpi, bonus_recruitment, is_tax_exempt, bank_account, bank_name, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            target_emp_id, year, month,
            payload.base_salary, payload.pos_allowance, payload.sen_allowance, payload.kpi_coeff,
            payload.allowance_gas, payload.allowance_house, payload.allowance_child, payload.allowance_safety,
            payload.allowance_night, payload.allowance_meal_night, payload.allowance_period, payload.allowance_other,
            payload.bonus_attendance, payload.bonus_full_attendance, payload.bonus_efficiency, payload.bonus_quality_star,
            payload.bonus_performance, payload.bonus_kpi, payload.bonus_recruitment,
            payload.is_tax_exempt, payload.bank_account, payload.bank_name,
            now_iso
        ))
        conn.commit()
    
    # Auto-sync to Google Drive in background if configured
    background_tasks.add_task(trigger_gdrive_sync)
    return {"success": True, "emp_id": target_emp_id, "message": f"Đã lưu cấu hình lương Tháng {month}/{year} cho nhân viên {target_emp_id} thành công."}

# ----------------- GOOGLE DRIVE SYNC ENGINE -----------------
class GDriveSettingsPayload(BaseModel):
    webhook_url: str

def get_excel_base64():
    """Lấy nội dung file Excel Bang_Cham_Cong_Tu_Dong.xlsx dưới dạng base64."""
    import base64
    excel_path = os.path.join(os.path.dirname(__file__), "Bang_Cham_Cong_Tu_Dong.xlsx")
    if os.path.exists(excel_path):
        with open(excel_path, "rb") as f:
            return base64.b64encode(f.read()).decode("utf-8")
    return None

def trigger_gdrive_sync():
    """Tự động đồng bộ file Excel (.xlsx) lên Google Drive (ghi đè vào 1 file duy nhất)."""
    import urllib.request
    try:
        with get_db() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT value FROM settings WHERE key = 'gdrive_webhook_url'")
            row = cursor.fetchone()
            if not row or not row["value"]:
                return
            webhook_url = row["value"].strip()
            if not webhook_url.startswith("http"):
                return
            
            cursor.execute("SELECT * FROM attendance ORDER BY year, month, day")
            att_rows = [dict(r) for r in cursor.fetchall()]
            cursor.execute("SELECT * FROM salary_config ORDER BY year, month")
            cfg_rows = [dict(r) for r in cursor.fetchall()]

            excel_b64 = get_excel_base64()
            payload = {
                "source": "BangCongAutoBackup",
                "export_time": datetime.now().isoformat(),
                "file_name": "Bang_Cham_Cong_Tu_Dong.xlsx",
                "excel_base64": excel_b64,
                "total_records": len(att_rows),
                "attendance": att_rows,
                "salary_config": cfg_rows
            }

            req = urllib.request.Request(
                webhook_url,
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json", "User-Agent": "BangCongApp/1.0"}
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                now_iso = datetime.now().isoformat()
                cursor.execute("""
                    INSERT OR REPLACE INTO settings (key, value, updated_at)
                    VALUES ('last_gdrive_sync', ?, ?)
                """, (now_iso, now_iso))
                conn.commit()
                print(f"[GDrive Sync] Auto-synced Excel file (.xlsx) to Google Drive successfully at {now_iso}")
    except Exception as e:
        print(f"[GDrive Sync Warning]: {e}")

@app.get("/api/settings/gdrive")
def get_gdrive_settings():
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT value FROM settings WHERE key = 'gdrive_webhook_url'")
        url_row = cursor.fetchone()
        cursor.execute("SELECT value FROM settings WHERE key = 'last_gdrive_sync'")
        sync_row = cursor.fetchone()
        return {
            "webhook_url": url_row["value"] if url_row else "",
            "last_sync": sync_row["value"] if sync_row else None
        }

@app.post("/api/settings/gdrive")
def save_gdrive_settings(payload: GDriveSettingsPayload, background_tasks: BackgroundTasks):
    now_iso = datetime.now().isoformat()
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("""
            INSERT OR REPLACE INTO settings (key, value, updated_at)
            VALUES ('gdrive_webhook_url', ?, ?)
        """, (payload.webhook_url.strip(), now_iso))
        conn.commit()
    
    if payload.webhook_url.strip():
        background_tasks.add_task(trigger_gdrive_sync)
    
    return {"success": True, "message": "Đã lưu cấu hình Google Drive Webhook thành công."}

@app.post("/api/sync-gdrive")
def manual_sync_gdrive(background_tasks: BackgroundTasks):
    background_tasks.add_task(trigger_gdrive_sync)
    return {"success": True, "message": "Đang đồng bộ dữ liệu lên Google Drive trong nền."}

@app.get("/api/backup")
def export_backup():
    with get_db() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM attendance")
        att_rows = [dict(r) for r in cursor.fetchall()]
        cursor.execute("SELECT * FROM salary_config")
        cfg_rows = [dict(r) for r in cursor.fetchall()]
    return {
        "export_time": datetime.now().isoformat(),
        "attendance": att_rows,
        "salary_config": cfg_rows
    }

# ----------------- ADMIN PER-IP RATE LIMITING & AUTH -----------------
DEFAULT_ADMIN_PASS_HASH = "69729b61f6f47e29c2a99fa003d960fdc843404b3578a9cb8a8d79d2a293d913"
FIXED_ADMIN_PASSKEY_HASH = "94bcc0cd36707a16c6f8a3e090ed4cfa75fe252daad7ee604f9e4912bee9703d"
ADMIN_IP_ATTEMPTS: Dict[str, Dict[str, Any]] = {}

def get_client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "").strip()
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"

class AdminLoginRequest(BaseModel):
    pass_hash: str
    recovery_hash: Optional[str] = None

class AdminChangePassRequest(BaseModel):
    current_hash: str
    new_hash: str
    recovery_hash: Optional[str] = None

@app.post("/api/auth/admin-login")
def admin_login_check(payload: AdminLoginRequest, request: Request):
    ip = get_client_ip(request)
    now = time.time()
    rec = ADMIN_IP_ATTEMPTS.get(ip, {"fails": 0, "lock_until": 0.0})

    with get_db() as conn:
        cur = conn.cursor()
        cur.execute("SELECT value FROM app_settings WHERE key = 'admin_pass_hash'")
        row = cur.fetchone()
        expected_hash = row["value"] if row else DEFAULT_ADMIN_PASS_HASH

        cur.execute("SELECT value FROM app_settings WHERE key = 'admin_recovery_hash'")
        rec_row = cur.fetchone()
        expected_rec_hash = rec_row["value"] if rec_row else ""

    # Cho phép mở khóa khẩn cấp bằng mã tự động (dùng 1 lần rồi hủy) hoặc mã thủ công cố định (vĩnh viễn)
    if payload.recovery_hash:
        if payload.recovery_hash == FIXED_ADMIN_PASSKEY_HASH:
            ADMIN_IP_ATTEMPTS.pop(ip, None)
            return {"success": True, "unlocked_by_recovery": True, "consumed_temp_recovery": False, "ip": ip}
        if expected_rec_hash and payload.recovery_hash == expected_rec_hash:
            ADMIN_IP_ATTEMPTS.pop(ip, None)
            with get_db() as conn:
                conn.execute("DELETE FROM app_settings WHERE key = 'admin_recovery_hash'")
                conn.commit()
            return {"success": True, "unlocked_by_recovery": True, "consumed_temp_recovery": True, "ip": ip}

    if rec["lock_until"] > now:
        retry_after = int(rec["lock_until"] - now) + 1
        raise HTTPException(
            status_code=429,
            detail=f"IP {ip} tạm khóa {retry_after} giây do nhập sai nhiều lần (không ảnh hưởng thiết bị khác)."
        )

    if payload.pass_hash == expected_hash:
        ADMIN_IP_ATTEMPTS.pop(ip, None)
        return {"success": True, "ip": ip}

    fails = rec["fails"] + 1
    if fails >= 5:
        ADMIN_IP_ATTEMPTS[ip] = {"fails": 0, "lock_until": now + 60.0}
        raise HTTPException(
            status_code=429,
            detail=f"IP {ip} nhập sai 5 lần liên tiếp! Tạm khóa IP này 60 giây."
        )

    ADMIN_IP_ATTEMPTS[ip] = {"fails": fails, "lock_until": 0.0}
    raise HTTPException(
        status_code=401,
        detail=f"Mật khẩu không đúng! (IP {ip} còn {5 - fails} lần thử)"
    )

@app.post("/api/auth/admin-change-pass")
def admin_change_password(payload: AdminChangePassRequest):
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute("SELECT value FROM app_settings WHERE key = 'admin_pass_hash'")
        row = cur.fetchone()
        expected_hash = row["value"] if row else DEFAULT_ADMIN_PASS_HASH

        cur.execute("SELECT value FROM app_settings WHERE key = 'admin_recovery_hash'")
        rec_row = cur.fetchone()
        expected_rec_hash = rec_row["value"] if rec_row else ""

        if payload.current_hash not in (expected_hash, FIXED_ADMIN_PASSKEY_HASH, expected_rec_hash):
            raise HTTPException(status_code=401, detail="Mật khẩu hiện tại hoặc Mã Khôi Phục không đúng!")

        cur.execute(
            "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('admin_pass_hash', ?)",
            (payload.new_hash,)
        )
        if expected_rec_hash and payload.current_hash == expected_rec_hash:
            cur.execute("DELETE FROM app_settings WHERE key = 'admin_recovery_hash'")
        elif payload.recovery_hash:
            cur.execute(
                "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('admin_recovery_hash', ?)",
                (payload.recovery_hash,)
            )
        conn.commit()
    return {"success": True}

# ----------------- STATIC FRONTEND SERVING -----------------
# Serve current directory static files so frontend and backend run seamlessly on same port
app.mount("/static", StaticFiles(directory=os.path.dirname(__file__)), name="static")
gold_dir = os.path.join(os.path.dirname(__file__), "gold")
if os.path.isdir(gold_dir):
    app.mount("/gold", StaticFiles(directory=gold_dir), name="gold")
finance_dir = os.path.join(os.path.dirname(__file__), "finance")
if os.path.isdir(finance_dir):
    app.mount("/finance", StaticFiles(directory=finance_dir), name="finance")

@app.get("/")
def read_root():
    return FileResponse(os.path.join(os.path.dirname(__file__), "index.html"))

@app.get("/{filename}")
def read_static(filename: str):
    file_path = os.path.join(os.path.dirname(__file__), filename)
    if os.path.isfile(file_path):
        return FileResponse(file_path)
    raise HTTPException(status_code=404, detail="File not found")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    print("\n" + "="*60)
    print("  🚀 HỆ THỐNG CHẤM CÔNG & TÍNH LƯƠNG - BACKEND ĐANG KHỞI CHẠY")
    print(f"  🌐 Truy cập trang chủ: http://localhost:{port}")
    print(f"  📑 Tài liệu API Swagger: http://localhost:{port}/docs")
    print("  🗄️ CSDL SQLite: database.sqlite")
    print("="*60 + "\n")
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=False)
