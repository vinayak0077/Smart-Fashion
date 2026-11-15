// Static check (no database needed): reads supabase/migrations/*.sql and verifies the security rules are complete.
// Run:  node scripts/check-rls-coverage.mjs      (exit code 1 = a problem was found)
// This does NOT prove the policies behave correctly; that needs the database tests (Phase 1 step 6).
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'supabase', 'migrations');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

// Tables that intentionally have RLS on and NO policy (server code only).
const SERVER_ONLY = new Set(['settings_private', 'rate_limits', 'email_outbox']);
// Append-only tables: must never receive an update/delete policy or grant.
const APPEND_ONLY = ['audit_log', 'order_events', 'inventory_movements'];

const problems = [];
const stripComments = (sql) => sql.replace(/--.*$/gm, '');
const all = files.map((f) => ({ f, sql: stripComments(readFileSync(join(dir, f), 'utf8')) }));

const tables = new Set();
const rlsOn = new Set();
const policies = []; // { table, name, cmd, roles, file }
const dropped = new Set(); // "table:name"
const grants = []; // { roles, tables:Set, ops }

for (const { f, sql } of all) {
  for (const m of sql.matchAll(/create\s+table\s+if\s+not\s+exists\s+public\.(\w+)/gi)) tables.add(m[1]);
  for (const m of sql.matchAll(/alter\s+table\s+public\.(\w+)\s+enable\s+row\s+level\s+security/gi)) rlsOn.add(m[1]);
  for (const m of sql.matchAll(/drop\s+policy\s+if\s+exists\s+"([^"]+)"\s+on\s+(public\.\w+|storage\.objects)/gi))
    dropped.add(`${m[2]}:${m[1]}`);
  for (const m of sql.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+(public\.\w+|storage\.objects)\s+for\s+(\w+)\s+to\s+([\w,\s]+?)\s+(?:using|with)/gi))
    policies.push({ target: m[2], name: m[1], cmd: m[3].toLowerCase(), roles: m[4].split(',').map((r) => r.trim()), file: f });
  // Dynamic column-limited grant built inside a DO block (orders): grant select (%s) on public.<t> to <role>
  for (const m of sql.matchAll(/grant\s+select\s*\(%s\)\s+on\s+public\.(\w+)\s+to\s+(\w+)/gi))
    grants.push({ roles: [m[2]], tables: new Set([m[1]]), ops: 'select' });
  for (const stmt of sql.split(';')) {
    const s = stmt.trim();
    if (!/^grant\b/i.test(s)) continue;
    const roles = (s.match(/\bto\s+([\w,\s]+)$/i) || [null, ''])[1].split(',').map((r) => r.trim());
    const ts = new Set([...s.matchAll(/public\.(\w+)/g)].map((x) => x[1]));
    const ops = (s.match(/^grant\s+(.+?)\s+on\b/is) || [null, ''])[1].toLowerCase();
    grants.push({ roles, tables: ts, ops });
  }
}

// 1. every table has RLS enabled
for (const t of tables) if (!rlsOn.has(t)) problems.push(`RLS not enabled on table: ${t}`);
for (const t of rlsOn) if (!tables.has(t)) problems.push(`RLS statement for unknown table: ${t}`);

// 2. every table has a policy, unless it is on the server-only list
const policyTables = new Set(policies.map((p) => p.target.replace('public.', '')));
for (const t of tables) {
  if (!policyTables.has(t) && !SERVER_ONLY.has(t)) problems.push(`table has RLS but NO policy (and is not server-only): ${t}`);
  if (policyTables.has(t) && SERVER_ONLY.has(t)) problems.push(`server-only table has a policy: ${t}`);
}
for (const p of policies) {
  if (p.target.startsWith('public.') && !tables.has(p.target.slice(7))) problems.push(`policy ${p.name} targets unknown table ${p.target}`);
}

// 3. policies are re-runnable (dropped first) and unique
const seen = new Set();
for (const p of policies) {
  const key = `${p.target}:${p.name}`;
  if (seen.has(key)) problems.push(`duplicate policy: ${key}`);
  seen.add(key);
  if (!dropped.has(key)) problems.push(`policy not preceded by DROP POLICY IF EXISTS: ${key}`);
}

// 4. a role with a policy must also have a grant (otherwise the policy is dead); no grants on server-only tables
const roleHasGrant = (role, table) => grants.some((g) => g.roles.includes(role) && g.tables.has(table));
for (const p of policies) {
  if (!p.target.startsWith('public.')) continue;
  const t = p.target.slice(7);
  for (const r of p.roles) if (!roleHasGrant(r, t)) problems.push(`policy ${p.name}: role ${r} has no GRANT on ${t}`);
}
for (const t of SERVER_ONLY)
  for (const g of grants) if (g.tables.has(t) && g.roles.some((r) => r === 'anon' || r === 'authenticated'))
    problems.push(`browser role granted access to server-only table: ${t}`);

// 5. append-only tables: no write policy, no write grant to browser roles
for (const t of APPEND_ONLY) {
  for (const p of policies) if (p.target === `public.${t}` && ['insert', 'update', 'delete', 'all'].includes(p.cmd))
    problems.push(`append-only table has a write policy: ${p.name}`);
  for (const g of grants) if (g.tables.has(t) && g.roles.some((r) => r === 'anon' || r === 'authenticated') && /insert|update|delete|all/.test(g.ops))
    problems.push(`append-only table has a write grant: ${t}`);
}

// 6. the browser must never get write access to order/payment/refund/stock money tables
const NO_BROWSER_WRITE = ['orders', 'order_items', 'payments', 'payment_events', 'refunds', 'inventory', 'stock_reservations', 'return_requests', 'return_items'];
for (const t of NO_BROWSER_WRITE) {
  for (const p of policies) if (p.target === `public.${t}` && ['insert', 'update', 'delete', 'all'].includes(p.cmd))
    problems.push(`write policy on protected table ${t}: ${p.name}`);
  for (const g of grants) if (g.tables.has(t) && g.roles.some((r) => r === 'anon' || r === 'authenticated') && /insert|update|delete|all/.test(g.ops))
    problems.push(`write grant on protected table ${t}`);
}

// 7. no service-role key text anywhere in migrations
for (const { f, sql } of all) if (/eyJ[A-Za-z0-9_-]{20,}|service_role_key/i.test(sql)) problems.push(`possible secret in ${f}`);

console.log(`Migrations: ${files.length}  Tables: ${tables.size}  RLS enabled: ${rlsOn.size}  Table policies: ${policies.filter((p) => p.target.startsWith('public.')).length}  Storage policies: ${policies.filter((p) => p.target === 'storage.objects').length}`);
console.log(`Server-only tables (RLS on, no policy): ${[...SERVER_ONLY].join(', ')}`);
if (problems.length) {
  console.error('\nPROBLEMS FOUND:');
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log('OK: every table has RLS; policies are unique, re-runnable and backed by grants; protected tables are read-only for the browser.');

// END OF FILE
