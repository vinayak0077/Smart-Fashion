// csv-import-validate: checks a product CSV and reports every problem. It WRITES NOTHING (no database change at all).
// Only for staff with catalog.manage (and second factor). The admin Products screen (Phase 8) shows this report as the
// import preview and only commits when there are no errors, so a bad file is never partly imported.
// Input (JSON): { csv: "<the whole file as text>" }   (up to about 1 MB)
// Output: { result: { ok, rows_read, products, variants, errors[], warnings[], truncated, preview[] } }
// Not checked here: whether categories exist or a SKU is already in the database (done at commit time, Phase 8).

import { handle, readJson } from '../_shared/http.ts';
import { requirePermission } from '../_shared/auth.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { validateProductCsv } from '../_shared/csv.ts';
import { AppError } from '../_shared/errors.ts';

const MAX_CSV_CHARS = 1_000_000;

Deno.serve(
  handle(async ({ req }) => {
    const user = await requirePermission(req, 'catalog.manage');
    await enforceRateLimit('csv-validate', [user.id], 20, 600);
    const body = await readJson(req, 1_200_000);
    if (typeof body.csv !== 'string' || body.csv.trim() === '') {
      throw new AppError('VALIDATION_FAILED', 'Please choose a CSV file.', { field: 'csv' });
    }
    if (body.csv.length > MAX_CSV_CHARS) {
      throw new AppError('VALIDATION_FAILED', 'The file is too large. Please split it into smaller files.', { field: 'csv' });
    }
    return { result: validateProductCsv(body.csv) };
  }),
);

// END OF FILE
