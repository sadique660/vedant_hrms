"""
Bulk-create employees from the HR spreadsheet.

Dry run unless --confirm is passed, because every created employee sends a real
email to a real person and there is no undo for that. The dry run reports what
would be created and refuses rows it cannot map, so a bad cell is found before
25 people end up with half-built accounts.

Corrections go in a separate JSON file rather than into the spreadsheet, which
is HR's own record: rewriting it to make an import work loses the evidence of
what was actually supplied.

    {"5": {"name": "JANHVI KUMARI"}, "9": {"email": "real@example.com"},
     "3": {"role": "HR_ADMIN"}}

Usage:
    python import_employees.py "EMPLOYEE DATA.xlsx"
    python import_employees.py "EMPLOYEE DATA.xlsx" --overrides fixes.json
    python import_employees.py "EMPLOYEE DATA.xlsx" --overrides fixes.json --confirm
"""
import json
import os
import re
import sys
import datetime
import urllib.request
import urllib.error
import openpyxl

# Credentials come from the environment so this file can live in the repository
# without carrying a working admin login into version control.
#
#   set HRMS_ADMIN_EMAIL=hr@vedanthr.local
#   set HRMS_ADMIN_PASSWORD=...
#   python import-employees.py "EMPLOYEE DATA.xlsx"
BASE = os.environ.get("HRMS_API_URL", "https://hrms-backend-wam8.onrender.com/api/v1")
ADMIN_EMAIL = os.environ.get("HRMS_ADMIN_EMAIL")
ADMIN_PASSWORD = os.environ.get("HRMS_ADMIN_PASSWORD")

# Header text -> field it feeds. Matched lowercased and trimmed, so "EMAIL ID",
# "Email Id" and "email id " are all the same column.
COLUMNS = {
    "state": "state",
    "place": "place",
    "name": "name",
    "designation": "designation",
    "since": "since",
    "email id": "email",
    "email": "email",
    "phone no": "phone",
    "phone": "phone",
    "mobile": "phone",
    "work zone": "zone",
    "workzone": "zone",
    "work mode": "zone",
}

WORK_MODES = {"office": "OFFICE", "field": "FIELD", "remote": "REMOTE"}


def call(path, payload=None, token=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(BASE + path, data=data)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=120) as response:
            return response.status, json.loads(response.read().decode() or "{}")
    except urllib.error.HTTPError as error:
        body = error.read().decode()
        try:
            return error.code, json.loads(body or "{}")
        except json.JSONDecodeError:
            return error.code, {"message": body[:200]}


def titlecase(text):
    """ALL CAPS sheets make for shouty emails; MD SADIQUE -> Md Sadique."""
    return " ".join(word.capitalize() for word in str(text).split())


def read_rows(path):
    """Finds the header row wherever it sits, then maps each row by column name."""
    sheet = openpyxl.load_workbook(path, data_only=True).worksheets[0]
    grid = list(sheet.iter_rows(values_only=True))

    header_at = None
    mapping = {}
    for index, row in enumerate(grid):
        found = {}
        for position, cell in enumerate(row):
            key = str(cell).strip().lower() if cell is not None else ""
            if key in COLUMNS:
                found[position] = COLUMNS[key]
        if "name" in found.values() and "email" in found.values():
            header_at = index
            mapping = found
            break

    if header_at is None:
        raise SystemExit("Could not find a header row containing both NAME and EMAIL ID.")

    rows = []
    for index, row in enumerate(grid[header_at + 1:], start=header_at + 2):
        record = {field: row[at] for at, field in mapping.items() if at < len(row)}
        if not any(str(value).strip() for value in record.values() if value is not None):
            continue
        record["_row"] = index
        rows.append(record)
    return rows


def build(record, overrides=None):
    """Turns one sheet row into an API payload, or reasons it cannot become one."""
    problems = []

    fix = (overrides or {}).get(str(record.get("_row")), {})
    for field in ("name", "email", "designation", "phone", "zone"):
        if field in fix:
            record = {**record, field: fix[field]}

    raw_name = str(record.get("name") or "").strip()
    parts = [part for part in raw_name.split() if part]
    if len(parts) < 2:
        problems.append('name "' + raw_name + '" needs a first and last name')
        first = last = ""
    else:
        first = titlecase(parts[0])
        last = titlecase(" ".join(parts[1:]))

    email = str(record.get("email") or "").strip().lower()
    # A real check, not just "has an @". A welcome email carries someone's
    # password, so a typo like "gmail,com" must be caught here rather than
    # delivered to whoever owns the address it turns into.
    if not re.match(r"^[^@\s,]+@[^@\s,]+\.[a-z]{2,}$", email):
        problems.append('email "' + email + '" is not a valid address')

    since = record.get("since")
    if isinstance(since, (datetime.datetime, datetime.date)):
        joining = since.strftime("%Y-%m-%d")
    else:
        problems.append('joining date "' + str(since) + '" is not a date')
        joining = None

    digits = "".join(ch for ch in str(record.get("phone") or "") if ch.isdigit())
    phone = digits[-10:]

    zone = str(record.get("zone") or "office").strip().lower()
    work_mode = WORK_MODES.get(zone)
    if work_mode is None:
        problems.append('work zone "' + zone + '" is not office, field or remote')

    payload = {
        "firstName": first,
        "lastName": last,
        "workEmail": email,
        "dateOfJoining": joining,
        "workMode": work_mode,
        "createLogin": True,
        "role": fix.get("role", "EMPLOYEE"),
        "sendWelcomeEmail": True,
    }
    if len(phone) == 10:
        payload["phone"] = phone
    if record.get("place"):
        payload["currentCity"] = titlecase(record["place"])
    if record.get("state"):
        payload["currentState"] = titlecase(record["state"])

    designation = str(record.get("designation") or "").strip() or None
    return payload, problems, designation


def main():
    if len(sys.argv) < 2:
        raise SystemExit("usage: import_employees.py <xlsx> [--confirm]")
    path = sys.argv[1]
    confirm = "--confirm" in sys.argv

    overrides = {}
    if "--overrides" in sys.argv:
        with open(sys.argv[sys.argv.index("--overrides") + 1], encoding="utf-8") as handle:
            overrides = json.load(handle)
        print("corrections loaded for row(s): " + ", ".join(sorted(overrides)))

    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        raise SystemExit(
            "set HRMS_ADMIN_EMAIL and HRMS_ADMIN_PASSWORD before running "
            "(they are read from the environment, never stored in this file)"
        )

    status, body = call("/auth/login", {"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    if status != 200:
        raise SystemExit("login failed: " + str(status) + " " + str(body.get("message")))
    token = body["data"]["accessToken"]

    _, office_body = call("/settings/offices", token=token)
    offices = office_body.get("data") or []
    office_id = offices[0]["id"] if offices else None

    # A failed lookup must not read as "none exist" — that would silently create
    # duplicate designations, or re-invite an employee who already has an account.
    def fetch_all(path, label):
        status, body = call(path, token=token)
        if status != 200:
            raise SystemExit(
                "could not read " + label + ": " + str(status) + " "
                + str(body.get("message")) + " (limit above 100 is rejected)"
            )
        return body.get("data") or []

    designations = {
        item["title"].strip().lower(): item["id"]
        for item in fetch_all("/designations?limit=100", "designations")
    }

    existing = {
        item["workEmail"].lower()
        for item in fetch_all("/employees?limit=100", "employees")
    }

    rows = read_rows(path)
    print(str(len(rows)) + " data row(s) in " + path)
    print(
        "office: " + (offices[0]["name"] if offices else "(none)")
        + "   " + str(len(designations)) + " designations"
        + "   " + str(len(existing)) + " employees already present"
    )
    print("")

    plans = []
    blocked = []
    for record in rows:
        payload, problems, designation = build(record, overrides)
        if payload["workEmail"] in existing:
            problems.append("an employee with this email already exists")
        if problems:
            blocked.append((record["_row"], payload.get("workEmail"), problems))
        else:
            plans.append((record["_row"], payload, designation))

    for row, payload, designation in plans:
        print(
            "  row " + str(row) + ": "
            + (payload["firstName"] + " " + payload["lastName"]).ljust(20)
            + payload["workEmail"].ljust(30)
            + payload["workMode"].ljust(8)
            + "joined " + payload["dateOfJoining"] + "  "
            + (designation or "(no designation)")
            + ("   [" + payload["role"] + "]" if payload["role"] != "EMPLOYEE" else "")
        )
    for row, email, problems in blocked:
        print("  row " + str(row) + ": SKIPPED " + str(email) + " - " + "; ".join(problems))

    if not confirm:
        print("")
        print("DRY RUN - nothing created. " + str(len(plans)) + " would be created, "
              + str(len(blocked)) + " skipped.")
        print("Re-run with --confirm to create them and send welcome emails.")
        return

    print("")
    print("=== creating ===")
    created = 0
    for row, payload, designation in plans:
        if designation:
            key = designation.lower()
            if key not in designations:
                status, body = call("/designations", {"title": titlecase(designation)}, token=token)
                if status < 300:
                    designations[key] = body["data"]["id"]
                    print('  + designation "' + titlecase(designation) + '"')
            if key in designations:
                payload["designationId"] = designations[key]
        if office_id:
            payload["officeLocationId"] = office_id

        status, body = call("/employees", payload, token=token)
        if status >= 300:
            print("  row " + str(row) + ": FAILED " + str(status) + " " + str(body.get("message")))
            continue
        data = body["data"]
        created += 1
        line = (
            "  row " + str(row) + ": " + data["employee"]["employeeCode"] + "  "
            + payload["workEmail"].ljust(30)
            + "emailSent=" + str(data.get("welcomeEmailSent"))
        )
        if data.get("temporaryPassword"):
            line += "  password=" + data["temporaryPassword"]
        print(line)

    print("")
    print(str(created) + " of " + str(len(plans)) + " created.")


main()
