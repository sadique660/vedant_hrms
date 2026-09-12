-- One internal leave type, so a request always has something to point at.
--
-- The organisation runs no leave scheme: an employee asks for days off, the
-- monthly paid allowance decides which of them are paid, and everything beyond
-- it is deducted. But leave_requests.leaveTypeId is NOT NULL with onDelete
-- Restrict, so the row still needs a type — this is that type, and it is never
-- shown or chosen.
--
-- annualQuota 0 with maxNegativeBalance 365 means the per-type balance check
-- can never refuse a request: there is no quota to run out of. Whether a day
-- costs money is decided by leave.paid_days_per_month, not here.
--
-- A fixed id keeps this deterministic and lets the code find it without a
-- lookup by name that an admin could rename out from under it.
INSERT INTO "leave_types" (
    "id", "name", "code", "annualQuota", "accrualType", "isPaid",
    "allowCarryForward", "maxCarryForward", "allowHalfDay", "maxNegativeBalance",
    "minNoticeDays", "requiresDocument", "minServiceMonths", "excludeHolidays",
    "colorHex", "isActive", "description", "createdAt", "updatedAt"
) VALUES (
    'd7f3a1c2-5b64-4e89-a0d1-3c8f2e7b6a45',
    'Leave',
    'LV',
    0,
    'NONE',
    true,
    false,
    0,
    true,
    365,
    0,
    false,
    0,
    true,
    '#2563EB',
    true,
    'Time off. The monthly paid allowance decides which days are paid; the rest are deducted.',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO UPDATE SET
    "isPaid"             = true,
    "isActive"           = true,
    "annualQuota"        = 0,
    "maxNegativeBalance" = 365,
    "accrualType"        = 'NONE',
    "updatedAt"          = CURRENT_TIMESTAMP;
