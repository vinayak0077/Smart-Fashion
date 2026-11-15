// @path: src/admin/pages/activity-log.js
/**
 * Activity log (PLAN_P7 050): who did what and when, read-only. Rows come from audit_log through adminAuditService;
 * the database only returns them to staff with audit.view (the sidebar and guard only decide what to show).
 * Nothing on this page can change or delete a log entry.
 */
import { h } from '../../core/dom.js';
import { adminAuditService } from '../../services/admin-audit-service.js';
import { createDataTable } from '../components/data-table.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/activity-log.css';

function whenText(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function changesNode(row) {
  if (row.changes.length === 0) return null;
  const list = h(
    'ul',
    { class: 'a-log__changes' },
    row.changes.map((c) => h('li', { class: 'a-log__change' }, [h('span', { class: 'a-log__field' }, c.field), `: ${c.before} \u2192 ${c.after}`])),
  );
  return h('details', { class: 'a-log__details' }, [h('summary', {}, `${row.changes.length} ${row.changes.length === 1 ? 'field' : 'fields'}`), list]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  if (!(ctx.who?.permissions ?? []).includes('audit.view')) {
    location.replace('/admin/access-denied.html');
    return;
  }
  const layout = mountAdminLayout({ ctx, title: 'Activity log' });
  layout.content.append(h('p', { class: 'a-log__intro' }, 'A permanent record of important changes. Entries cannot be edited or deleted.'));

  const table = createDataTable({
    caption: 'Activity log',
    searchLabel: 'Search',
    searchPlaceholder: 'Action or item id',
    columns: [
      {
        key: 'occurred_at',
        label: 'When',
        sortable: true,
        render: (row) => (row.isDemo ? `${whenText(row.occurredAt)} (demo)` : whenText(row.occurredAt)),
      },
      {
        key: 'actor',
        label: 'Who',
        render: (row) => h('span', { title: row.actorId || 'System' }, row.actorShort ? `${row.actorRole} ${row.actorShort}` : row.actorRole),
      },
      { key: 'action', label: 'Action', sortable: true, render: (row) => row.actionLabel },
      {
        key: 'entity_type',
        label: 'Item',
        sortable: true,
        render: (row) => (row.entityShort ? `${row.entityLabel} ${row.entityShort}` : row.entityLabel),
      },
      { key: 'changes', label: 'What changed', render: changesNode },
    ],
    filters: [
      { key: 'entityType', label: 'Item type (exact name)', type: 'text' },
      { key: 'action', label: 'Action contains', type: 'text' },
      { key: 'from', label: 'From', type: 'date' },
      { key: 'to', label: 'To', type: 'date' },
    ],
    emptyState: { title: 'No activity yet', message: 'Changes made in the admin area and by the shop will be listed here.' },
    fetchPage: (query) => adminAuditService.list(query),
  });
  layout.content.append(table.el);
  await table.reload();
}

main();

// END OF FILE
