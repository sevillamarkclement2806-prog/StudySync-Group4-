/* ============================================================
   StudySync — api.js  (THE BRIDGE: frontend <-> backend)
   Loaded by every page. Detects which page it is on and
   connects that page to the real API (localhost:3000/api).

   Concepts used (Part 10):
   - fetch()  = the order window: send a request, get data back
   - token    = your wristband 🎫 from logging in (saved in
                localStorage, attached to every request)
   ============================================================ */

// ---------- which page am I on? ----------
const PAGE = (location.pathname.split('/').pop() || 'index.html').toLowerCase();

// ---------- token helpers (the wristband) ----------
const TOKEN_KEY = 'studysync_token';
const getToken   = () => localStorage.getItem(TOKEN_KEY);
const setToken   = (t) => localStorage.setItem(TOKEN_KEY, t);
const clearToken = () => localStorage.removeItem(TOKEN_KEY);

// ---------- tiny helpers ----------
const $  = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

// escape user text so < > & never break the HTML
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// "2026-10-11 23:59:00" -> "Oct 11, 2026, 11:59 PM"
function fmtDateTime(v) {
  const d = new Date(String(v ?? '').replace(' ', 'T'));
  return isNaN(d) ? String(v ?? '—')
    : d.toLocaleString('en-US', { month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit' });
}
function fmtDateOnly(v) {
  const d = new Date(String(v ?? '').replace(' ', 'T'));
  return isNaN(d) ? String(v ?? '—')
    : d.toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
}

const STATUS_NAMES = { 1: 'Pending', 2: 'In Progress', 3: 'Completed' };

// little icons used when building cards in JS
const calSvg   = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="5.5" width="16" height="15" rx="2.5"/><path d="M8 3.5v4M16 3.5v4M4 10.5h16"/></svg>';
const bellSvg  = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/></svg>';
const clockSvg = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
const bookSvg  = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5C10.4 5 8.2 4.5 5.5 4.5c-1 0-2 .1-2.5.3v13.4c.5-.2 1.5-.3 2.5-.3 2.7 0 4.9.5 6.5 2 1.6-1.5 3.8-2 6.5-2 1 0 2 .1 2.5.3V4.8c-.5-.2-1.5-.3-2.5-.3-2.7 0-4.9.5-6.5 2z"/><path d="M12 6.5v13.4"/></svg>';

// ---------- popup message (bottom-right) ----------
function toast(message, isError = false) {
  let holder = $('#toast-holder');
  if (!holder) {
    holder = document.createElement('div');
    holder.id = 'toast-holder';
    holder.style.cssText = 'position:fixed;bottom:18px;right:18px;display:flex;flex-direction:column;gap:8px;z-index:99;';
    document.body.appendChild(holder);
  }
  const t = document.createElement('div');
  t.style.cssText = 'background:' + (isError ? '#b3261e' : '#7d6ee8') + ';color:#fff;padding:10px 14px;'
    + 'border-radius:10px;font:600 13px/1.4 system-ui,sans-serif;max-width:320px;box-shadow:0 6px 18px rgba(0,0,0,.18)';
  t.textContent = message;
  holder.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

// ============================================================
//  THE BRIDGE FUNCTION — every request goes through here
// ============================================================
async function api(path, options = {}) {
  const { method = 'GET', body } = options;
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;   // show the wristband

  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  let data = {};
  try { data = await res.json(); } catch (_) { /* no JSON body */ }

  if (!res.ok) {
    // wristband expired/invalid -> back to login (but not when the login itself failed)
    if (res.status === 401 && !path.includes('/api/auth')) {
      clearToken();
      location.replace('index.html');
      throw new Error('Please log in again.');
    }
    throw new Error(data.error || ('Request failed (' + res.status + ')'));
  }
  return data;
}

// ============================================================
//  TASK CARD BUILDER (used by dashboard + tasks page)
// ============================================================
function taskCardHTML(t, opts = {}) {
  const due = new Date(String(t.Due_Date).replace(' ', 'T'));
  const done = t.Status_ID === 3;
  const overdue = due < new Date() && !done;
  const dueSoon = !overdue && !done && (due - new Date()) < 36 * 3600 * 1000;
  const badge = overdue ? '<span class="chip">Overdue</span>'
              : dueSoon ? '<span class="chip">Due soon</span>' : '';
  const opt = (v) => `<option value="${v}" ${t.Status_ID == v ? 'selected' : ''}>${STATUS_NAMES[v]}</option>`;

  return `<article class="task-card" data-id="${t.Academic_Task_ID}">
    <h4 class="task-title">${esc(t.Task_Title)}</h4>
    <p class="task-desc">${esc(t.Task_Description || '')}</p>
    <div class="task-meta">
      <span class="chip">${esc(t.Subject_Code)}</span>
      <span class="meta-line">${calSvg} ${fmtDateTime(t.Due_Date)}</span>
    </div>
    <div class="task-actions">
      ${badge}
      <select class="input select-sm status-select" title="Change status">${opt(1)}${opt(2)}${opt(3)}</select>
      <button class="btn btn-ghost btn-sm comment-btn" title="Reminders on this task">${bellSvg} ${t.Reminder_Count ?? 0}</button>
      <button class="btn btn-outline btn-sm edit-btn">Edit</button>
      <button class="btn btn-outline btn-sm delete-btn">Delete</button>
    </div>
  </article>`;
}

// give the freshly-rendered cards their brains (events)
function wireTaskCards(container, onChanged) {
  container.querySelectorAll('.task-card').forEach((card) => {
    const id = card.dataset.id;

    card.querySelector('.status-select').addEventListener('change', async (e) => {
      try {
        await api('/api/tasks/' + id + '/status', { method: 'PATCH', body: { statusId: +e.target.value } });
        toast('Task updated ✅');
        onChanged && onChanged();
      } catch (err) { toast(err.message, true); }
    });

    card.querySelector('.delete-btn').addEventListener('click', async () => {
      if (!confirm('Delete this task? Its reminders are removed too.')) return;
      try {
        await api('/api/tasks/' + id, { method: 'DELETE' });
        toast('Task deleted 🗑️');
        onChanged && onChanged();
      } catch (err) { toast(err.message, true); }
    });

    card.querySelector('.edit-btn').addEventListener('click', () => {
      toast('Editing existing tasks is not in the API yet — on the roadmap! 🙂');
    });
  });
}

// ============================================================
//  AUTH PAGES  (index.html = login, register.html)
// ============================================================
function initAuthPage() {
  clearToken(); // visiting the login page = logging out (that's how Log out works!)

  // register: fill the course dropdown with REAL courses from the database
  if (PAGE === 'register.html') {
    api('/api/courses').then((list) => {
      const sel = $('#course');
      if (sel) sel.innerHTML = '<option value="" selected>Select your course</option>' +
        list.map((c) => `<option value="${c.Course_ID}">${esc(c.Course_Code)} — ${esc(c.Course_Name)}</option>`).join('');
    }).catch(() => { /* offline? keep the static options */ });
  }

  const form = $('.auth-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); // stop the old "just navigate" behavior
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      if (PAGE === 'index.html') {
        const { token } = await api('/api/auth/login', {
          method: 'POST',
          body: { email: $('#email').value, password: $('#password').value },
        });
        setToken(token);
        location.href = 'dashboard.html';
      } else {
        const { token } = await api('/api/auth/register', {
          method: 'POST',
          body: {
            firstName: $('#first-name').value,
            lastName:  $('#last-name').value,
            email:     $('#email').value,
            password:  $('#password').value,
            courseId:  $('#course').value,
          },
        });
        setToken(token);
        location.href = 'dashboard.html';
      }
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
    }
  });
}

// ============================================================
//  APP SHELL (every app page): date chip, LIVE chip, badge
// ============================================================
function initAppShell() {
  const chip = $('.date-chip');
  if (chip && chip.lastChild) {
    chip.lastChild.textContent = ' ' + new Date().toLocaleString('en-US',
      { month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit' });
  }
  const sim = $('.sim-chip');
  if (sim) sim.textContent = 'LIVE';

  // reminders badge in the sidebar = real count
  api('/api/reminders').then((list) => {
    const badge = $('.nav-badge');
    if (badge) { badge.textContent = list.length; badge.style.display = list.length ? '' : 'none'; }
  }).catch(() => {});
}

// ============================================================
//  DASHBOARD
// ============================================================
async function initDashboard() {
  const [me, dash, tasks, subjects, reminders] = await Promise.all([
    api('/api/me'), api('/api/dashboard'), api('/api/tasks'),
    api('/api/my-subjects'), api('/api/reminders'),
  ]);

  // hero greeting — real name & course
  $('.hero h2').textContent = `Hi ${me.Student_FirstName} — ${me.Course_Name}`;
  $('.hero p').textContent = `${subjects.length} subjects · ${dash.counts.Total} tasks`;

  // the 4 stat cards
  const c = dash.counts;
  [c.Pending, c.In_Progress, c.Completed, c.Overdue].forEach((v, i) => {
    const el = $$('.stat-num')[i];
    if (el) el.textContent = v ?? 0;
  });

  // side column: overall progress
  const pct = c.Total ? Math.round((c.Completed / c.Total) * 100) : 0;
  const sideCards = $$('.dash-side .card');
  sideCards[0].querySelector('.progress-fill').style.width = pct + '%';
  sideCards[0].querySelector('.card-sub').textContent = pct + '% of tasks completed';

  // side column: tasks per subject (real bars)
  barCardReset(sideCards[1]);
  (dash.perSubject || []).forEach((s) => {
    const w = s.Tasks ? Math.round((s.Completed / s.Tasks) * 100) : 0;
    const row = document.createElement('div');
    row.className = 'bar-row';
    row.innerHTML = `<span class="bar-code">${esc(s.Subject_Code)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div>
      <span class="bar-count">${s.Tasks}</span>`;
    sideCards[1].appendChild(row);
  });

  // up next: the 2 earliest tasks, real cards
  const upNext = $('.dash-grid > .card');
  if (upNext) {
    const head = upNext.querySelector('.card-head').outerHTML;
    const cards = tasks.slice(0, 2).map((t) => taskCardHTML(t, { edit: true })).join('');
    upNext.innerHTML = head + (cards || '<p class="card-sub">No tasks yet — add one from My Tasks!</p>');
    wireTaskCards(upNext, initDashboard);
  }

  // side column: recent reminders
  const titleMap = new Map(tasks.map((t) => [t.Academic_Task_ID, t.Task_Title]));
  const first = reminders[0];
  if (first) {
    sideCards[2].querySelector('.reminder-task').textContent =
      titleMap.get(first.Academic_Task_ID) || first.Reminder_Message || 'Reminder';
    sideCards[2].querySelector('.card-sub').textContent = first.Reminder_Message || '';
    sideCards[2].querySelector('.reminder-meta').textContent = fmtDateTime(first.Reminder_Date);
  } else {
    sideCards[2].querySelector('.reminder-task').textContent = 'No reminders yet';
    sideCards[2].querySelector('.card-sub').textContent = 'Schedule one from the Reminders page.';
    sideCards[2].querySelector('.reminder-meta').textContent = '';
  }
}
function barCardReset(card) { card.querySelectorAll('.bar-row').forEach((r) => r.remove()); }

// ============================================================
//  MY TASKS
// ============================================================
async function initTasks() {
  // subject filter = MY real subjects
  try {
    const subs = await api('/api/my-subjects');
    $('#f-subject').innerHTML = '<option value="">All subjects</option>' +
      subs.map((s) => `<option value="${s.Student_Subject_ID}">${esc(s.Subject_Code)} — ${esc(s.Subject_Name)}</option>`).join('');
  } catch (_) {}

  // status filter needs the number values the API understands
  $('#f-status').innerHTML = '<option value="">All statuses</option>'
    + '<option value="1">Pending</option><option value="2">In Progress</option><option value="3">Completed</option>';

  $('#f-search').addEventListener('input', loadTasks);
  $('#f-subject').addEventListener('change', loadTasks);
  $('#f-status').addEventListener('change', loadTasks);
  $('#f-order').addEventListener('change', loadTasks);
  await loadTasks();
}

async function loadTasks() {
  const list = $('.task-list');
  list.innerHTML = '<p class="card-sub">Loading tasks…</p>';
  try {
    const params = new URLSearchParams();
    if ($('#f-search').value.trim()) params.set('search', $('#f-search').value.trim());
    if ($('#f-subject').value) params.set('subject', $('#f-subject').value);
    if ($('#f-status').value) params.set('status', $('#f-status').value);

    let tasks = await api('/api/tasks?' + params.toString());
    if ($('#f-order').value === 'Latest first') tasks = [...tasks].reverse();

    list.innerHTML = tasks.length
      ? tasks.map((t) => taskCardHTML(t, { edit: true })).join('')
      : '<p class="card-sub">No tasks found. Try clearing the filters, or add a new task!</p>';
    wireTaskCards(list, loadTasks);

    $('.results-line').textContent =
      `Showing ${tasks.length} task${tasks.length === 1 ? '' : 's'} · live from the database`;
  } catch (err) {
    list.innerHTML = '';
    toast(err.message, true);
  }
}

// ============================================================
//  MY SUBJECTS
// ============================================================
async function initSubjects() {
  const [mine, catalog] = await Promise.all([api('/api/my-subjects'), api('/api/subjects/available')]);
  const photos = ['images/subject-it311.png', 'images/subject-it312.png'];

  // my registered subject cards
  const grid = $('.subject-grid');
  grid.innerHTML = mine.length ? mine.map((s, i) => `
    <article class="subject-card" data-id="${s.Student_Subject_ID}">
      <img src="${photos[i % photos.length]}" alt="${esc(s.Subject_Name)}">
      <div class="subject-body">
        <span class="subject-code">${bookSvg} ${esc(s.Subject_Code)}</span>
        <h3 class="subject-name">${esc(s.Subject_Name)}</h3>
        <dl class="subject-stats">
          <div><dt>UNITS</dt><dd>${esc(s.Units ?? '—')}</dd></div>
          <div><dt>TYPE</dt><dd>${esc(s.Subject_Type ?? '—')}</dd></div>
          <div><dt>REGISTERED</dt><dd>${fmtDateOnly(s.Date_Registered)}</dd></div>
          <div><dt>TASKS</dt><dd>${s.Task_Count ?? 0}</dd></div>
        </dl>
        <div class="subject-actions">
          <button class="btn btn-outline btn-sm edit-subject">Edit</button>
          <button class="btn btn-outline btn-sm remove-subject">Remove</button>
        </div>
      </div>
    </article>`).join('')
    : '<p class="card-sub">No registered subjects yet — register from the catalog below!</p>';

  grid.querySelectorAll('.remove-subject').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.closest('.subject-card').dataset.id;
      if (!confirm('Remove this subject? (Blocked while it still has tasks.)')) return;
      try { await api('/api/my-subjects/' + id, { method: 'DELETE' }); toast('Subject removed'); initSubjects(); }
      catch (err) { toast(err.message, true); }
    });
  });
  grid.querySelectorAll('.edit-subject').forEach((btn) => {
    btn.addEventListener('click', () => toast('Editing subjects is not in the API yet 🙂'));
  });

  // the catalog table — with a working Register button!
  const tbody = $('.table tbody');
  tbody.innerHTML = catalog.map((s) => `<tr>
      <td class="code-cell">${esc(s.Subject_Code)}</td>
      <td>${esc(s.Subject_Name)}</td>
      <td>${esc(s.Units)}</td>
      <td>${esc(s.Subject_Type)}</td>
      <td class="reg-cell">${s.Registered
        ? '✓ Registered'
        : `<button class="btn btn-primary btn-sm register-subject" data-cs="${s.Course_Subject_ID}">Register</button>`}
      </td>
    </tr>`).join('');

  tbody.querySelectorAll('.register-subject').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api('/api/my-subjects', { method: 'POST', body: { courseSubjectId: +btn.dataset.cs } });
        toast('Subject registered 🎉');
        initSubjects();
      } catch (err) { toast(err.message, true); }
    });
  });
}

// ============================================================
//  REMINDERS
// ============================================================
let reminderTasks = [];
let allReminders = [];

async function initReminders() {
  const when = $('#r-when');
  if (when) when.type = 'datetime-local'; // real date-time picker

  reminderTasks = await api('/api/tasks');
  const opts = '<option value="">Select a task</option>' +
    reminderTasks.map((t) => `<option value="${t.Academic_Task_ID}">${esc(t.Task_Title)}</option>`).join('');
  $('#r-task').innerHTML = opts;
  $('#rf-task').innerHTML = '<option value="">All tasks</option>' +
    reminderTasks.map((t) => `<option value="${t.Academic_Task_ID}">${esc(t.Task_Title)}</option>`).join('');

  $('.reminder-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const taskId = $('#r-task').value;
    if (!taskId) return toast('Select a task first.', true);
    if (!$('#r-when').value) return toast('Pick a date and time.', true);
    try {
      await api('/api/tasks/' + taskId + '/reminders', {
        method: 'POST',
        body: { reminderDate: $('#r-when').value, message: $('#r-msg').value },
      });
      toast('Reminder scheduled ⏰');
      e.target.reset();
      await loadReminders();
    } catch (err) { toast(err.message, true); }
  });

  $('#rf-task').addEventListener('change', renderReminders);
  $('#rf-status').addEventListener('change', renderReminders);
  $('.filter-row button').addEventListener('click', async () => {
    try {
      const due = await api('/api/reminders/check', { method: 'POST' });
      toast(due.length ? `🔔 ${due.length} reminder(s) are due now!` : 'No reminders due right now.');
      await loadReminders();
    } catch (err) { toast(err.message, true); }
  });

  await loadReminders();
}

async function loadReminders() {
  allReminders = await api('/api/reminders');
  renderReminders();
}

function renderReminders() {
  const taskMap = new Map(reminderTasks.map((t) => [t.Academic_Task_ID, t]));
  let rows = allReminders;
  const fTask = $('#rf-task').value, fStatus = $('#rf-status').value;
  if (fTask) rows = rows.filter((r) => String(r.Academic_Task_ID) === fTask);
  if (fStatus === 'Scheduled') rows = rows.filter((r) => !r.Is_Sent);
  if (fStatus === 'Sent') rows = rows.filter((r) => !!r.Is_Sent);

  const list = $('.reminder-list');
  list.innerHTML = rows.length ? rows.map((r) => {
    const t = taskMap.get(r.Academic_Task_ID);
    return `<li class="reminder-item" data-id="${r.Reminder_ID}">
      <span class="reminder-icon">${r.Is_Sent ? bellSvg : clockSvg}</span>
      <div class="reminder-body">
        <h4>${esc(t ? t.Task_Title : 'Task #' + r.Academic_Task_ID)}</h4>
        <p>${esc(r.Reminder_Message || '')}</p>
        <span class="meta-line">${fmtDateTime(r.Reminder_Date)}${t ? ' · Task due ' + fmtDateTime(t.Due_Date) : ''}</span>
      </div>
      <span class="reminder-state">${r.Is_Sent ? 'Sent' : 'Scheduled'}</span>
      <button class="btn btn-outline btn-sm delete-reminder">Delete</button>
    </li>`;
  }).join('')
  : `<li class="reminder-item"><div class="reminder-body"><h4>No reminders found</h4>
       <p>Schedule one with the form above.</p></div></li>`;

  list.querySelectorAll('.delete-reminder').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.closest('.reminder-item').dataset.id;
      try { await api('/api/reminders/' + id, { method: 'DELETE' }); toast('Reminder deleted'); loadReminders(); }
      catch (err) { toast(err.message, true); }
    });
  });
}

// ============================================================
//  PROFILE
// ============================================================
async function initProfile() {
  const me = await api('/api/me');
  $('#p-first').value = me.Student_FirstName;
  $('#p-last').value  = me.Student_LastName;
  $('#p-email').value = me.Email;
  $('#p-course').value = `${me.Course_Code} — ${me.Course_Name}`;

  $('.profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    toast('Profile editing is not part of the API yet — coming soon! 🙂');
  });
  $('.danger-card button').addEventListener('click', () => {
    toast('An account cannot be deleted while it has subjects and tasks. Remove them first.', true);
  });
}

// ============================================================
//  ADD TASK
// ============================================================
async function initAddTask() {
  const due = $('#t-due');
  if (due) due.type = 'datetime-local';
  $('#t-created').value = new Date().toLocaleString('en-US',
    { month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit' });

  const subs = await api('/api/my-subjects');
  $('#t-subject').innerHTML = subs.length
    ? subs.map((s) => `<option value="${s.Student_Subject_ID}">${esc(s.Subject_Code)} — ${esc(s.Subject_Name)}</option>`).join('')
    : '<option value="">No registered subjects</option>';

  $('.dialog-card form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const subjectId = $('#t-subject').value;
    const title = $('#t-title').value.trim();
    const dueDate = $('#t-due').value;
    if (!subjectId) return toast('Register for a subject first (My Subjects page).', true);
    if (!title) return toast('Give the task a title.', true);
    if (!dueDate) return toast('Pick a due date and time.', true);
    try {
      await api('/api/tasks', {
        method: 'POST',
        body: {
          studentSubjectId: +subjectId,
          title,
          description: $('#t-desc').value,
          dueDate,
          addReminder: $('.check-row input').checked,
        },
      });
      toast('Task saved to the database 🎉');
      setTimeout(() => { location.href = 'tasks.html'; }, 900);
    } catch (err) { toast(err.message, true); }
  });
}

// ============================================================
//  BOOT — runs automatically on every page
// ============================================================
(function boot() {
  const authPages = ['index.html', 'register.html'];
  try {
    if (authPages.includes(PAGE)) { initAuthPage(); return; }
    if (!getToken()) { location.replace('index.html'); return; } // no wristband? -> login
    initAppShell();
    if (PAGE === 'dashboard.html') initDashboard();
    else if (PAGE === 'tasks.html') initTasks();
    else if (PAGE === 'subjects.html') initSubjects();
    else if (PAGE === 'reminders.html') initReminders();
    else if (PAGE === 'profile.html') initProfile();
    else if (PAGE === 'add-task.html') initAddTask();
  } catch (err) { toast(err.message, true); }
})();
