-- The monthly paid-leave allowance.
--
-- This is a row, not a schema change, but it ships as a migration on purpose:
-- the settings UI builds its tab strip from the categories that actually have
-- rows, so without this row there is no Leave tab at all — the code alone is
-- not enough to make the feature visible. Seeding it here means a deploy is
-- all it takes, on a database whose demo data must never be re-seeded.
--
-- A fixed id keeps this deterministic and avoids depending on pgcrypto.
-- On conflict the metadata is refreshed but "value" is left alone, so an
-- allowance an admin has already set is never reset by a later deploy.
INSERT INTO "settings" (
    "id", "key", "value", "valueType", "category",
    "label", "description", "isPublic", "isEditable", "createdAt", "updatedAt"
) VALUES (
    '9f3c1d76-0b52-4c8a-9a1e-6d2f5b7c4e10',
    'leave.paid_days_per_month',
    '1',
    'NUMBER',
    'leave',
    'Paid leave days per month',
    'Days of leave the company pays for each month. Leave beyond this is approved but deducted from salary. Unused days do not carry forward.',
    false,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO UPDATE SET
    "valueType"   = EXCLUDED."valueType",
    "category"    = EXCLUDED."category",
    "label"       = EXCLUDED."label",
    "description" = EXCLUDED."description",
    "updatedAt"   = CURRENT_TIMESTAMP;
