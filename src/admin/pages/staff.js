// @path: src/admin/pages/staff.js
/**
 * Staff (PLAN_P7 056): Owner-only. List staff, invite by email, add an existing account, change a role, disable or
 * enable. Reads are direct (RLS: staff.manage); every change goes through the Edge Function admin-staff-actions.
 * The buttons shown here are a convenience: the database applies the Owner rules (only an Owner touches Owners,
 * nobody changes their own role or disables themselves, the last active Owner is protected) and writes the audit log.
 * Disabling asks for a second click ("Yes, disable") instead of a pop-up.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminStaffService } from '../../services/admin-staff-service.js';
import { ROLES, canActOnStaff } from '../lib/staff-model.js';
import { createDataTable } from '../components/data-table.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/staff.css';

const ROLE_CHOICES = [{ value: '', label: 'Choose a role' }, ...ROLES];

function dateText(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

/** Builds one small form. fields: { key: formField }. onSubmit(values) must return a success message. */
function buildForm({ title, intro, fields, submitLabel, onSubmit, open = false }) {
  const message = h('p', { class: 'a-staff__message', role: 'alert' });
  message.hidden = true;
  const submit = h('button', { type: 'submit', class: 'c-button c-button--primary' }, submitLabel);
  const form = h('form', { class: 'a-staff__form', noValidate: true }, [
    h('p', { class: 'a-staff__intro' }, intro),
    ...Object.values(fields).map((f) => f.el),
    message,
    submit,
  ]);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    message.hidden = true;
    submit.disabled = true;
    try {
      const values = Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, f.getValue()]));
      const done = await onSubmit(values);
      Object.values(fields).forEach((f) => f.setValue(''));
      toast.success(done);
    } catch (error) {
      message.textContent = userMessage(error);
      message.hidden = false;
    }
    submit.disabled = false;
  });
  return h('details', { class: 'a-staff__details', open }, [h('summary', { class: 'a-staff__summary' }, title), form]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  if (!(ctx.who?.permissions ?? []).includes('staff.manage')) {
    location.replace('/admin/access-denied.html');
    return;
  }
  const layout = mountAdminLayout({ ctx, title: 'Staff' });
  let selfId = null;
  try {
    selfId = await adminStaffService.getSelfId();
  } catch {
    /* without it every row just shows its buttons; the server still refuses changes to your own account */
  }
  const me = { selfId, selfRoleKey: ctx.who?.role_key || null };
  let table = null;
  const reload = () => (table ? table.reload() : undefined);

  layout.content.append(
    h('p', { class: 'a-staff__lead' }, 'Only Owners can see this page. A new staff member must set up an authenticator app (MFA) before the admin area opens for them. Staff are listed by name and id; emails are not stored here.'),
  );

  const invite = buildForm({
    title: 'Invite by email',
    intro: 'We send an invitation email. They are added as staff straight away, with the role you choose.',
    open: true,
    submitLabel: 'Send invitation',
    fields: {
      email: createFormField({ label: 'Email address', name: 'invite-email', type: 'email', autocomplete: 'off', required: true }),
      role_key: createFormField({ label: 'Role', name: 'invite-role', as: 'select', options: ROLE_CHOICES, value: '', required: true }),
      display_name: createFormField({ label: 'Name (optional)', name: 'invite-name', type: 'text', autocomplete: 'off', maxlength: 100 }),
    },
    onSubmit: async (values) => {
      await adminStaffService.invite(values);
      await reload();
      return 'Invitation sent.';
    },
  });
  const add = buildForm({
    title: 'Add an existing account',
    intro: 'Use this when the person already has an account (for example if an invitation was refused). Paste their account id from the Supabase Authentication page.',
    submitLabel: 'Add as staff',
    fields: {
      user_id: createFormField({ label: 'Account id', name: 'add-user-id', type: 'text', autocomplete: 'off', required: true }),
      role_key: createFormField({ label: 'Role', name: 'add-role', as: 'select', options: ROLE_CHOICES, value: '', required: true }),
      display_name: createFormField({ label: 'Name (optional)', name: 'add-name', type: 'text', autocomplete: 'off', maxlength: 100 }),
    },
    onSubmit: async (values) => {
      await adminStaffService.add(values);
      await reload();
      return 'Staff member added.';
    },
  });
  layout.content.append(h('section', { class: 'a-staff__forms', 'aria-label': 'Add staff' }, [invite, add]));

  async function act(buttons, work, successText) {
    buttons.forEach((b) => (b.disabled = true));
    try {
      await work();
      toast.success(successText);
      await reload();
    } catch (error) {
      toast.fromError(error);
    }
    buttons.forEach((b) => (b.disabled = false));
  }

  function actionsNode(row) {
    const access = canActOnStaff(me, row);
    if (!access.canChangeRole && !access.canToggle) return h('span', { class: 'a-staff__note' }, access.note);
    const select = h(
      'select',
      { class: 'c-field__control a-staff__role', 'aria-label': `Role for ${row.name}` },
      ROLES.map((r) => h('option', { value: r.value, selected: r.value === row.roleKey }, r.label)),
    );
    const save = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save role');
    const toggle = h('button', { type: 'button', class: 'c-button c-button--secondary' }, row.isActive ? 'Disable' : 'Enable');
    const confirmText = h('span', { class: 'a-staff__ask' }, `Disable ${row.name}? They lose admin access at once.`);
    const yes = h('button', { type: 'button', class: 'c-button c-button--danger' }, 'Yes, disable');
    const no = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
    const confirmBox = h('span', { class: 'a-staff__confirm' }, [confirmText, yes, no]);
    confirmBox.hidden = true;
    const all = [select, save, toggle, yes, no];

    save.addEventListener('click', () => {
      if (select.value === row.roleKey) {
        toast.info('That is already their role.');
        return;
      }
      act(all, () => adminStaffService.setRole(row.userId, select.value), 'Role changed.');
    });
    toggle.addEventListener('click', () => {
      if (!row.isActive) {
        act(all, () => adminStaffService.setActive(row.userId, true), 'Staff member enabled.');
        return;
      }
      toggle.hidden = true;
      confirmBox.hidden = false;
      yes.focus();
    });
    no.addEventListener('click', () => {
      confirmBox.hidden = true;
      toggle.hidden = false;
      toggle.focus();
    });
    yes.addEventListener('click', () => act(all, () => adminStaffService.setActive(row.userId, false), 'Staff member disabled.'));

    return h('div', { class: 'a-staff__actions' }, [select, save, toggle, confirmBox]);
  }

  table = createDataTable({
    caption: 'Staff',
    getRowId: (row) => row.userId,
    searchLabel: 'Search by name',
    columns: [
      { key: 'display_name', label: 'Name', sortable: true, render: (row) => row.name },
      { key: 'role', label: 'Role', render: (row) => row.roleName },
      { key: 'is_active', label: 'Status', sortable: true, render: (row) => (row.isActive ? 'Active' : 'Disabled') },
      { key: 'created_at', label: 'Added', sortable: true, render: (row) => dateText(row.createdAt) },
      { key: 'actions', label: 'Actions', render: actionsNode },
    ],
    filters: [
      { key: 'role', label: 'Role', type: 'select', options: ROLES },
      { key: 'status', label: 'Status', type: 'select', options: [{ value: 'active', label: 'Active' }, { value: 'disabled', label: 'Disabled' }] },
    ],
    emptyState: { title: 'No staff found', message: 'Invite someone above to give them access to the admin area.' },
    fetchPage: (query) => adminStaffService.list(query),
  });
  layout.content.append(table.el);
  await table.reload();
}

main();

// END OF FILE
