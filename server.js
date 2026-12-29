// StudySync API: Express + MySQL. All database writes are parameterized.
require('dotenv').config();
process.env.TZ = process.env.TZ || 'Asia/Manila';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'studysync', 
  allowPublicKeyRetrieval: true,
  dateStrings: true,
  connectionLimit: 10, waitForConnections: true, queueLimit: 0,
});
const SECRET = process.env.TOKEN_SECRET || 'replace-this-with-a-long-random-secret';
if (process.env.NODE_ENV === 'production' && (!process.env.TOKEN_SECRET || process.env.TOKEN_SECRET.length < 32)) {
  throw new Error('Production requires TOKEN_SECRET with at least 32 characters.');
}
const DB_TIME_ZONE = /^[-+]\\d{2}:\\d{2}$/.test(process.env.DB_TIME_ZONE || '') ? process.env.DB_TIME_ZONE : '+08:00';
pool.on('connection', (connection) => connection.query(`SET time_zone = '${DB_TIME_ZONE}'`));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = (p) => crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
function makeToken(role, id) { const p = b64({ role, id, exp: Date.now() + 864e5 }); return `${p}.${sign(p)}`; }
function readToken(token) {
  try { const [p, s] = String(token || '').split('.'); if (!p || !s || sign(p) !== s) return null;
    const data = JSON.parse(Buffer.from(p, 'base64url').toString());
    return data.exp > Date.now() ? { role: data.role || 'student', id: Number(data.id) } : null;
  } catch (_) { return null; }
}
const hashPassword = (password) => { const salt = crypto.randomBytes(16); return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64).toString('hex')}`; };
const checkPassword = (password, stored) => {
  const [salt, hash] = String(stored || '').split(':'); if (!salt || !hash) return false;
  try { const a = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64), b = Buffer.from(hash, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch (_) { return false; }
};
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));
const q = async (sql, params = []) => (await pool.execute(sql, params))[0];
const fail = (status, message) => Object.assign(new Error(message), { status });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
  console.error(e);
  if (e.status) return res.status(e.status).json({ error: e.message });
  if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That record already exists.' });
  if (e.code === 'ER_ROW_IS_REFERENCED_2' || e.code === 'ER_ROW_IS_REFERENCED') return res.status(409).json({ error: 'This record is in use and cannot be deleted.' });
  if (e.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'Choose a valid related record.' });
  if (e.sqlState === '45000') return res.status(400).json({ error: e.sqlMessage });
  res.status(500).json({ error: 'Server error. Please try again.' });
});
const trim = (s) => String(s ?? '').trim();
const sqlDate = (v) => {
  if (!v) return null;
  // datetime-local arrives as a local clock; format it in the app/database timezone.
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const validEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v || ''));

// Authentication rechecks account state on every protected request, so a rejected or
// pending student cannot keep using an old token. Admins live in a separate table.
const auth = wrap(async (req, res, next) => {
  const identity = readToken((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!identity) throw fail(401, 'Please log in.');
  if (identity.role === 'admin') {
    const rows = await q('SELECT Admin_ID, Admin_Name, Email FROM Admin WHERE Admin_ID=? AND Is_Active=1', [identity.id]);
    if (!rows.length) throw fail(401, 'Administrator account is inactive.');
    req.user = { role: 'admin', id: identity.id, name: rows[0].Admin_Name, email: rows[0].Email };
  } else {
    const rows = await q('SELECT Student_ID, Student_FirstName, Student_LastName, Email, Account_Status FROM Student WHERE Student_ID=?', [identity.id]);
    if (!rows.length) throw fail(401, 'Please log in.');
    if (rows[0].Account_Status !== 'Approved') throw fail(403, rows[0].Account_Status === 'Rejected' ? 'Your registration was not approved. Contact the administrator.' : 'Your account is pending administrator verification.');
    req.user = { role: 'student', id: identity.id, name: `${rows[0].Student_FirstName} ${rows[0].Student_LastName}`, email: rows[0].Email };
  }
  next();
});
const adminOnly = (req, res, next) => req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Administrator access required.' });
const studentOnly = (req, res, next) => req.user?.role === 'student' ? next() : res.status(403).json({ error: 'Student access required.' });
const studentAuth = [auth, studentOnly];
const adminAuth = [auth, adminOnly];

async function ownTask(studentId, taskId) {
  const rows = await q(`SELECT at.*, tk.Task_Status, ss.Student_ID FROM Academic_Task at
    JOIN Task tk ON tk.Task_ID=at.Task_ID JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID
    WHERE at.Academic_Task_ID=? AND ss.Student_ID=?`, [taskId, studentId]);
  if (!rows.length) throw fail(404, 'Task not found.');
  return rows[0];
}
async function addAutomaticReminders(conn, taskId, dueDate, createdDate) {
  const due = new Date(String(dueDate).replace(' ', 'T'));
  const created = new Date(String(createdDate).replace(' ', 'T'));
  const now = new Date();
  for (const [minutes, label] of [[1440, '1 day'], [60, '1 hour']]) {
    const at = new Date(due.getTime() - minutes * 60000);
    if (at <= now || at < created || at >= due) continue;
    const local = sqlDate(at);
    await conn.execute(`INSERT INTO Reminder (Academic_Task_ID, Reminder_Date, Reminder_Message, Is_Sent, Reminder_Offset_Minutes, Is_Automatic)
      VALUES (?,?,?,0,?,1) ON DUPLICATE KEY UPDATE Reminder_Message=VALUES(Reminder_Message), Is_Sent=0`,
      [taskId, local, `Your task is due in ${label}.`, minutes]);
  }
}

// ---------- Public and authentication ----------
app.get('/api/health', wrap(async (req, res) => { await q('SELECT 1'); res.json({ ok: true, service: 'StudySync API' }); }));
app.get('/api/courses', wrap(async (req, res) => res.json(await q('SELECT Course_ID, Course_Code, Course_Name FROM Course ORDER BY Course_Code'))));
app.post('/api/auth/register', wrap(async (req, res) => {
  const first = trim(req.body.firstName), last = trim(req.body.lastName), email = trim(req.body.email).toLowerCase(), password = String(req.body.password || ''), courseId = Number(req.body.courseId);
  if (!first || !last || !email || !password || !courseId) throw fail(400, 'Fill in every field.');
  if (!validEmail(email)) throw fail(400, 'Enter a valid email address.');
  if (password.length < 8) throw fail(400, 'Password must be at least 8 characters.');
  if (!(await q('SELECT 1 FROM Course WHERE Course_ID=?', [courseId])).length) throw fail(400, 'Choose a valid course.');
  const result = await q(`INSERT INTO Student (Student_FirstName, Student_LastName, Email, Password, Course_ID, Account_Status, Registered_At)
    VALUES (?,?,?,?,?,'Pending',NOW())`, [first, last, email, hashPassword(password), courseId]);
  res.status(201).json({ ok: true, status: 'Pending', message: 'Registration received. Your account is pending administrator verification.', studentId: result.insertId });
}));
app.post('/api/auth/login', wrap(async (req, res) => {
  const email = trim(req.body.email).toLowerCase();
  const rows = await q('SELECT Student_ID, Password, Account_Status FROM Student WHERE Email=?', [email]);
  if (!rows.length || !checkPassword(req.body.password || '', rows[0].Password)) throw fail(401, 'Email or password is incorrect.');
  if (rows[0].Account_Status !== 'Approved') throw fail(403, rows[0].Account_Status === 'Rejected' ? 'Your registration was not approved. Contact the administrator.' : 'Your account is pending administrator verification.');
  res.json({ token: makeToken('student', rows[0].Student_ID), role: 'student' });
}));
app.post('/api/auth/admin-login', wrap(async (req, res) => {
  const rows = await q('SELECT Admin_ID, Password FROM Admin WHERE Email=? AND Is_Active=1', [trim(req.body.email).toLowerCase()]);
  if (!rows.length || !checkPassword(req.body.password || '', rows[0].Password)) throw fail(401, 'Administrator email or password is incorrect.');
  res.json({ token: makeToken('admin', rows[0].Admin_ID), role: 'admin' });
}));
app.get('/api/me', auth, wrap(async (req, res) => {
  if (req.user.role === 'admin') return res.json({ role: 'admin', name: req.user.name, email: req.user.email });
  const rows = await q(`SELECT s.Student_ID,s.Student_FirstName,s.Student_LastName,s.Email,s.Registered_At,s.Account_Status,
    c.Course_ID,c.Course_Code,c.Course_Name FROM Student s JOIN Course c ON c.Course_ID=s.Course_ID WHERE s.Student_ID=?`, [req.user.id]);
  res.json({ ...rows[0], role: 'student' });
}));

// ---------- Subjects (student) ----------
app.get('/api/subjects/available', studentAuth, wrap(async (req, res) => res.json(await q(`SELECT cs.Course_Subject_ID, sub.Subject_ID, sub.Subject_Code, sub.Subject_Name, sub.Units, cs.Subject_Type,
  EXISTS(SELECT 1 FROM Student_Subject x WHERE x.Student_ID=? AND x.Course_Subject_ID=cs.Course_Subject_ID) AS Registered
  FROM Course_Subject cs JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID JOIN Student s ON s.Course_ID=cs.Course_ID
  WHERE s.Student_ID=? ORDER BY sub.Subject_Code`, [req.user.id, req.user.id]))));
app.get('/api/my-subjects', studentAuth, wrap(async (req, res) => res.json(await q(`SELECT ss.Student_Subject_ID,ss.Course_Subject_ID,ss.Date_Registered,sub.Subject_ID,sub.Subject_Code,sub.Subject_Name,sub.Units,cs.Subject_Type,
  (SELECT COUNT(*) FROM Academic_Task t WHERE t.Student_Subject_ID=ss.Student_Subject_ID) AS Task_Count
  FROM Student_Subject ss JOIN Course_Subject cs ON cs.Course_Subject_ID=ss.Course_Subject_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID
  WHERE ss.Student_ID=? ORDER BY sub.Subject_Code`, [req.user.id]))));
app.post('/api/my-subjects', studentAuth, wrap(async (req, res) => {
  const courseSubjectId = Number(req.body.courseSubjectId);
  const own = await q('SELECT 1 FROM Course_Subject cs JOIN Student s ON s.Course_ID=cs.Course_ID WHERE cs.Course_Subject_ID=? AND s.Student_ID=?', [courseSubjectId, req.user.id]);
  if (!own.length) throw fail(400, 'That subject is not available to your course.');
  const r = await q('INSERT INTO Student_Subject (Student_ID,Course_Subject_ID) VALUES (?,?)', [req.user.id, courseSubjectId]);
  res.status(201).json({ Student_Subject_ID: r.insertId });
}));
app.delete('/api/my-subjects/:id', studentAuth, wrap(async (req, res) => {
  const rows = await q('SELECT Student_Subject_ID FROM Student_Subject WHERE Student_Subject_ID=? AND Student_ID=?', [req.params.id, req.user.id]);
  if (!rows.length) throw fail(404, 'Subject registration not found.');
  if ((await q('SELECT COUNT(*) n FROM Academic_Task WHERE Student_Subject_ID=?', [req.params.id]))[0].n) throw fail(409, 'This subject still has tasks. Delete them first.');
  await q('DELETE FROM Student_Subject WHERE Student_Subject_ID=?', [req.params.id]); res.json({ ok: true });
}));

// ---------- Student task CRUD ----------
app.get('/api/tasks', studentAuth, wrap(async (req, res) => {
  let sql = `SELECT at.Academic_Task_ID,at.Task_Title,at.Task_Description,at.Date_Created,at.Due_Date,at.Completed_At,at.Task_ID AS Status_ID,tk.Task_Status,
    ss.Student_Subject_ID,sub.Subject_ID,sub.Subject_Code,sub.Subject_Name,
    (SELECT COUNT(*) FROM Reminder r WHERE r.Academic_Task_ID=at.Academic_Task_ID AND r.Is_Sent=0) Reminder_Count,
    (at.Task_ID<>3 AND at.Due_Date<NOW()) AS Is_Overdue
    FROM Academic_Task at JOIN Task tk ON tk.Task_ID=at.Task_ID JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID
    JOIN Course_Subject cs ON cs.Course_Subject_ID=ss.Course_Subject_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID WHERE ss.Student_ID=?`;
  const params = [req.user.id];
  if (req.query.subject) { sql += ' AND ss.Student_Subject_ID=?'; params.push(Number(req.query.subject)); }
  if (req.query.status) { sql += ' AND at.Task_ID=?'; params.push(Number(req.query.status)); }
  if (req.query.search) { sql += ' AND (at.Task_Title LIKE ? OR at.Task_Description LIKE ?)'; params.push(`%${req.query.search}%`, `%${req.query.search}%`); }
  res.json(await q(`${sql} ORDER BY at.Due_Date`, params));
}));
app.post('/api/tasks', studentAuth, wrap(async (req, res) => {
  const { title, description, dueDate } = req.body; const subjectId = Number(req.body.studentSubjectId); const due = sqlDate(dueDate);
  if (!trim(title) || !due) throw fail(400, 'A task title and deadline are required.');
  if (!subjectId || !(await q('SELECT 1 FROM Student_Subject WHERE Student_Subject_ID=? AND Student_ID=?', [subjectId, req.user.id])).length) throw fail(400, 'Register for that subject first.');
  if (new Date(String(due).replace(' ', 'T')) <= new Date()) throw fail(400, 'The deadline must be in the future.');
  const conn = await pool.getConnection();
  try { await conn.beginTransaction();
    const [r] = await conn.execute('INSERT INTO Academic_Task (Student_Subject_ID,Task_ID,Task_Title,Task_Description,Due_Date) VALUES (?,1,?,?,?)', [subjectId, trim(title), trim(description) || null, due]);
    await addAutomaticReminders(conn, r.insertId, due, new Date().toISOString().slice(0,19).replace('T',' '));
    await conn.commit(); res.status(201).json({ Academic_Task_ID: r.insertId });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));
app.put('/api/tasks/:id', studentAuth, wrap(async (req, res) => {
  const task = await ownTask(req.user.id, req.params.id);
  const title = trim(req.body.title ?? task.Task_Title); const description = req.body.description === undefined ? task.Task_Description : (trim(req.body.description) || null);
  const due = req.body.dueDate ? sqlDate(req.body.dueDate) : task.Due_Date;
  const subjectId = req.body.studentSubjectId === undefined ? task.Student_Subject_ID : Number(req.body.studentSubjectId);
  if (!title) throw fail(400, 'Task title is required.');
  if (!due) throw fail(400, 'Choose a valid deadline.');
  if (req.body.studentSubjectId !== undefined && !(await q('SELECT 1 FROM Student_Subject WHERE Student_Subject_ID=? AND Student_ID=?', [subjectId, req.user.id])).length) throw fail(400, 'Choose one of your registered subjects.');
  if (new Date(String(due).replace(' ', 'T')) <= new Date(String(task.Date_Created).replace(' ', 'T'))) throw fail(400, 'Deadline must be after the task creation date.');
  const conn = await pool.getConnection();
  try { await conn.beginTransaction();
    await conn.execute('UPDATE Academic_Task SET Student_Subject_ID=?,Task_Title=?,Task_Description=?,Due_Date=? WHERE Academic_Task_ID=?', [subjectId, title, description, due, req.params.id]);
    await conn.execute('DELETE FROM Reminder WHERE Academic_Task_ID=? AND Is_Automatic=1', [req.params.id]);
    await addAutomaticReminders(conn, req.params.id, due, task.Date_Created);
    await conn.commit(); res.json({ ok: true, Academic_Task_ID: Number(req.params.id) });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));
app.patch('/api/tasks/:id/status', studentAuth, wrap(async (req, res) => {
  const task = await ownTask(req.user.id, req.params.id); const statusId = Number(req.body.statusId);
  if (![1,2,3].includes(statusId)) throw fail(400, 'Choose Pending, In Progress, or Completed.');
  await q('UPDATE Academic_Task SET Task_ID=?, Completed_At=IF(?,NOW(),NULL) WHERE Academic_Task_ID=?', [statusId, statusId === 3 ? 1 : 0, task.Academic_Task_ID]);
  res.json({ ok: true, Completed_At: statusId === 3 ? 'recorded' : null });
}));
app.delete('/api/tasks/:id', studentAuth, wrap(async (req, res) => { await ownTask(req.user.id, req.params.id); await q('DELETE FROM Academic_Task WHERE Academic_Task_ID=?', [req.params.id]); res.json({ ok: true }); }));

// ---------- Reminders / in-app notifications ----------
app.get('/api/reminders', studentAuth, wrap(async (req, res) => res.json(await q(`SELECT r.*,at.Task_Title,at.Due_Date,sub.Subject_Code,sub.Subject_Name
  FROM Reminder r JOIN Academic_Task at ON at.Academic_Task_ID=r.Academic_Task_ID JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID
  JOIN Course_Subject cs ON cs.Course_Subject_ID=ss.Course_Subject_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID
  WHERE ss.Student_ID=? AND at.Task_ID<>3 ORDER BY r.Reminder_Date`, [req.user.id]))));
app.get('/api/tasks/:id/reminders', studentAuth, wrap(async (req, res) => { await ownTask(req.user.id, req.params.id); res.json(await q('SELECT * FROM Reminder WHERE Academic_Task_ID=? ORDER BY Reminder_Date', [req.params.id])); }));
app.post('/api/tasks/:id/reminders', studentAuth, wrap(async (req, res) => {
  const t = await ownTask(req.user.id, req.params.id); const date = sqlDate(req.body.reminderDate);
  if (!date) throw fail(400, 'Pick a reminder date and time.');
  if (date < t.Date_Created || date > t.Due_Date) throw fail(400, 'Reminder time must be between task creation and its deadline.');
  const r = await q('INSERT INTO Reminder (Academic_Task_ID,Reminder_Date,Reminder_Message,Is_Automatic) VALUES (?,?,?,0)', [req.params.id, date, trim(req.body.message) || null]);
  res.status(201).json({ Reminder_ID: r.insertId });
}));
app.delete('/api/reminders/:id', studentAuth, wrap(async (req, res) => {
  const r = await q(`DELETE r FROM Reminder r JOIN Academic_Task at ON at.Academic_Task_ID=r.Academic_Task_ID JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID
    WHERE r.Reminder_ID=? AND ss.Student_ID=?`, [req.params.id, req.user.id]);
  if (!r.affectedRows) throw fail(404, 'Reminder not found.'); res.json({ ok: true });
}));
app.get('/api/notifications', studentAuth, wrap(async (req, res) => res.json(await q(`SELECT n.Notification_ID,n.Message,n.Created_At,n.Is_Read,at.Academic_Task_ID,at.Task_Title,at.Due_Date,sub.Subject_Code,sub.Subject_Name
  FROM Notification n JOIN Reminder r ON r.Reminder_ID=n.Reminder_ID JOIN Academic_Task at ON at.Academic_Task_ID=r.Academic_Task_ID
  JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID JOIN Course_Subject cs ON cs.Course_Subject_ID=ss.Course_Subject_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID
  WHERE ss.Student_ID=? ORDER BY n.Created_At DESC LIMIT 100`, [req.user.id]))));
app.patch('/api/notifications/:id/read', studentAuth, wrap(async (req, res) => {
  const r = await q(`UPDATE Notification n JOIN Reminder rm ON rm.Reminder_ID=n.Reminder_ID JOIN Academic_Task at ON at.Academic_Task_ID=rm.Academic_Task_ID
    JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID SET n.Is_Read=1 WHERE n.Notification_ID=? AND ss.Student_ID=?`, [req.params.id, req.user.id]);
  if (!r.affectedRows) throw fail(404, 'Notification not found.'); res.json({ ok: true });
}));
app.post('/api/reminders/check', studentAuth, wrap(async (req, res) => {
  // Kept for compatibility with the previous app: the scheduler is server-side.
  const list = await q(`SELECT n.Notification_ID,n.Message,n.Created_At,at.Task_Title,at.Due_Date,sub.Subject_Code FROM Notification n
    JOIN Reminder r ON r.Reminder_ID=n.Reminder_ID JOIN Academic_Task at ON at.Academic_Task_ID=r.Academic_Task_ID
    JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID JOIN Course_Subject cs ON cs.Course_Subject_ID=ss.Course_Subject_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID
    WHERE ss.Student_ID=? AND n.Is_Read=0 ORDER BY n.Created_At DESC`, [req.user.id]); res.json(list);
}));

// Automatic worker: due reminders become durable in-app notifications without a student page open.
async function runReminderScheduler() {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    // Do not deliver stale alerts after a deadline has already passed or a task is complete.
    await conn.query(`UPDATE Reminder r JOIN Academic_Task at ON at.Academic_Task_ID=r.Academic_Task_ID
      SET r.Is_Sent=1 WHERE r.Is_Sent=0 AND r.Reminder_Date<=NOW() AND (at.Task_ID=3 OR at.Due_Date<=NOW())`);
    const [rows] = await conn.query(`SELECT r.Reminder_ID,r.Reminder_Message,at.Task_Title FROM Reminder r
      JOIN Academic_Task at ON at.Academic_Task_ID=r.Academic_Task_ID WHERE r.Is_Sent=0 AND r.Reminder_Date<=NOW() AND at.Task_ID<>3 AND at.Due_Date>NOW()
      ORDER BY r.Reminder_Date LIMIT 100 FOR UPDATE SKIP LOCKED`);
    for (const r of rows) {
      await conn.execute('INSERT IGNORE INTO Notification (Reminder_ID,Message) VALUES (?,?)', [r.Reminder_ID, r.Reminder_Message || `Reminder: ${r.Task_Title}`]);
      await conn.execute('UPDATE Reminder SET Is_Sent=1 WHERE Reminder_ID=? AND Is_Sent=0', [r.Reminder_ID]);
    }
    await conn.commit();
  } catch (e) { await conn?.rollback().catch(() => {}); console.error('Reminder scheduler failed:', e.code || e.message); }
  finally { conn?.release(); }
}

// ---------- Dashboard ----------
app.get('/api/dashboard', studentAuth, wrap(async (req, res) => {
  const [counts] = await q(`SELECT
    COALESCE(SUM(at.Task_ID=1 AND at.Due_Date>=NOW()),0) Pending,
    COALESCE(SUM(at.Task_ID=2 AND at.Due_Date>=NOW()),0) In_Progress,
    COALESCE(SUM(at.Task_ID=3),0) Completed,
    COALESCE(SUM(at.Task_ID<>3 AND at.Due_Date<NOW()),0) Overdue,
    COUNT(*) Total FROM Academic_Task at JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID WHERE ss.Student_ID=?`, [req.user.id]);
  const perSubject = await q(`SELECT sub.Subject_Code,COUNT(at.Academic_Task_ID) Tasks,COALESCE(SUM(at.Task_ID=3),0) Completed
    FROM Student_Subject ss JOIN Course_Subject cs ON cs.Course_Subject_ID=ss.Course_Subject_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID
    LEFT JOIN Academic_Task at ON at.Student_Subject_ID=ss.Student_Subject_ID WHERE ss.Student_ID=? GROUP BY sub.Subject_ID,sub.Subject_Code ORDER BY sub.Subject_Code`, [req.user.id]);
  res.json({ counts, perSubject });
}));

// ---------- Admin dashboard, approvals and master files ----------
app.get('/api/admin/summary', adminAuth, wrap(async (req,res) => {
  const [[students]] = await Promise.all([q(`SELECT COUNT(*) Students, SUM(Account_Status='Pending') Pending_Verification FROM Student`)]);
  const [courses,subjects,tasks] = await Promise.all([q('SELECT COUNT(*) n FROM Course'),q('SELECT COUNT(*) n FROM Subject'),q('SELECT COUNT(*) n FROM Academic_Task')]);
  res.json({ students: students.Students, pending: students.Pending_Verification || 0, courses: courses[0].n, subjects: subjects[0].n, tasks: tasks[0].n });
}));
app.get('/api/admin/students', adminAuth, wrap(async (req,res) => {
  let sql = `SELECT s.Student_ID,s.Student_FirstName,s.Student_LastName,s.Email,s.Registered_At,s.Account_Status,s.Verification_Reviewed_At,c.Course_Code,c.Course_Name
    FROM Student s JOIN Course c ON c.Course_ID=s.Course_ID WHERE 1=1`; const p=[];
  if (req.query.status) { sql += ' AND s.Account_Status=?'; p.push(req.query.status); }
  if (req.query.search) { sql += ' AND (s.Student_FirstName LIKE ? OR s.Student_LastName LIKE ? OR s.Email LIKE ?)'; p.push(`%${req.query.search}%`,`%${req.query.search}%`,`%${req.query.search}%`); }
  res.json(await q(sql+' ORDER BY s.Registered_At DESC',p));
}));
app.patch('/api/admin/students/:id/verification', adminAuth, wrap(async (req,res) => {
  const status = req.body.status;
  if (!['Approved','Rejected','Pending','Disabled'].includes(status)) throw fail(400,'Status must be Approved, Rejected, Pending, or Disabled.');
  const result = await q('UPDATE Student SET Account_Status=?,Verification_Reviewed_At=NOW() WHERE Student_ID=?',[status,req.params.id]);
  if (!result.affectedRows) throw fail(404,'Student not found.'); res.json({ok:true,status});
}));
app.get('/api/admin/courses', adminAuth, wrap(async (req,res) => res.json(await q(`SELECT c.Course_ID,c.Course_Code,c.Course_Name,COUNT(DISTINCT s.Student_ID) Student_Count,COUNT(DISTINCT cs.Subject_ID) Subject_Count
 FROM Course c LEFT JOIN Student s ON s.Course_ID=c.Course_ID LEFT JOIN Course_Subject cs ON cs.Course_ID=c.Course_ID GROUP BY c.Course_ID ORDER BY c.Course_Code`))));
app.post('/api/admin/courses', adminAuth, wrap(async (req,res) => { const code=trim(req.body.code).toUpperCase(),name=trim(req.body.name); if(!code||!name) throw fail(400,'Course code and name are required.'); const r=await q('INSERT INTO Course (Course_Code,Course_Name) VALUES (?,?)',[code,name]);res.status(201).json({Course_ID:r.insertId}); }));
app.put('/api/admin/courses/:id', adminAuth, wrap(async (req,res) => { const code=trim(req.body.code).toUpperCase(),name=trim(req.body.name);if(!code||!name)throw fail(400,'Course code and name are required.');const r=await q('UPDATE Course SET Course_Code=?,Course_Name=? WHERE Course_ID=?',[code,name,req.params.id]);if(!r.affectedRows)throw fail(404,'Course not found.');res.json({ok:true}); }));
app.delete('/api/admin/courses/:id', adminAuth, wrap(async (req,res) => { const r=await q('DELETE FROM Course WHERE Course_ID=?',[req.params.id]);if(!r.affectedRows)throw fail(404,'Course not found.');res.json({ok:true}); }));
app.get('/api/admin/subjects', adminAuth, wrap(async (req,res) => res.json(await q(`SELECT sub.Subject_ID,sub.Subject_Code,sub.Subject_Name,sub.Units,COUNT(DISTINCT cs.Course_ID) Course_Count FROM Subject sub
 LEFT JOIN Course_Subject cs ON cs.Subject_ID=sub.Subject_ID GROUP BY sub.Subject_ID ORDER BY sub.Subject_Code`))));
app.post('/api/admin/subjects', adminAuth, wrap(async (req,res) => { const code=trim(req.body.code).toUpperCase(),name=trim(req.body.name),units=Number(req.body.units);if(!code||!name||!Number.isInteger(units)||units<1)throw fail(400,'Enter a subject code, name, and positive whole-number units.');const r=await q('INSERT INTO Subject (Subject_Code,Subject_Name,Units) VALUES (?,?,?)',[code,name,units]);res.status(201).json({Subject_ID:r.insertId}); }));
app.put('/api/admin/subjects/:id', adminAuth, wrap(async (req,res) => { const code=trim(req.body.code).toUpperCase(),name=trim(req.body.name),units=Number(req.body.units);if(!code||!name||!Number.isInteger(units)||units<1)throw fail(400,'Enter a subject code, name, and positive whole-number units.');const r=await q('UPDATE Subject SET Subject_Code=?,Subject_Name=?,Units=? WHERE Subject_ID=?',[code,name,units,req.params.id]);if(!r.affectedRows)throw fail(404,'Subject not found.');res.json({ok:true}); }));
app.delete('/api/admin/subjects/:id', adminAuth, wrap(async (req,res) => { const r=await q('DELETE FROM Subject WHERE Subject_ID=?',[req.params.id]);if(!r.affectedRows)throw fail(404,'Subject not found.');res.json({ok:true}); }));
app.get('/api/admin/course-subjects', adminAuth, wrap(async (req,res) => res.json(await q(`SELECT cs.Course_Subject_ID,cs.Course_ID,cs.Subject_ID,cs.Subject_Type,c.Course_Code,c.Course_Name,sub.Subject_Code,sub.Subject_Name
 FROM Course_Subject cs JOIN Course c ON c.Course_ID=cs.Course_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID ORDER BY c.Course_Code,sub.Subject_Code`))));
app.post('/api/admin/course-subjects', adminAuth, wrap(async (req,res) => { const course=Number(req.body.courseId),subject=Number(req.body.subjectId),type=trim(req.body.type);if(!course||!subject||!['Major','Minor','General Education','Elective'].includes(type))throw fail(400,'Choose a course, subject, and valid subject type.');const r=await q('INSERT INTO Course_Subject (Course_ID,Subject_ID,Subject_Type) VALUES (?,?,?)',[course,subject,type]);res.status(201).json({Course_Subject_ID:r.insertId}); }));
app.put('/api/admin/course-subjects/:id', adminAuth, wrap(async (req,res) => { const course=Number(req.body.courseId),subject=Number(req.body.subjectId),type=trim(req.body.type);if(!course||!subject||!['Major','Minor','General Education','Elective'].includes(type))throw fail(400,'Choose a course, subject, and valid subject type.');const r=await q('UPDATE Course_Subject SET Course_ID=?,Subject_ID=?,Subject_Type=? WHERE Course_Subject_ID=?',[course,subject,type,req.params.id]);if(!r.affectedRows)throw fail(404,'Course-subject mapping not found.');res.json({ok:true}); }));
app.delete('/api/admin/course-subjects/:id', adminAuth, wrap(async (req,res) => { const r=await q('DELETE FROM Course_Subject WHERE Course_Subject_ID=?',[req.params.id]);if(!r.affectedRows)throw fail(404,'Course-subject mapping not found.');res.json({ok:true}); }));

// Printer-friendly report data; filtering is all server-side.
app.get('/api/admin/reports/registrations', adminAuth, wrap(async (req,res) => {
  let sql=`SELECT s.Student_ID,s.Student_FirstName,s.Student_LastName,s.Email,c.Course_Code,s.Registered_At,s.Account_Status FROM Student s JOIN Course c ON c.Course_ID=s.Course_ID WHERE 1=1`;const p=[];
  if(req.query.from){sql+=' AND DATE(s.Registered_At)>=?';p.push(req.query.from);}if(req.query.to){sql+=' AND DATE(s.Registered_At)<=?';p.push(req.query.to);}if(req.query.status){sql+=' AND s.Account_Status=?';p.push(req.query.status);}res.json(await q(sql+' ORDER BY s.Registered_At DESC',p));
}));
app.get('/api/admin/reports/uncompleted-tasks', adminAuth, wrap(async (req,res) => {
  let sql=`SELECT s.Student_ID,CONCAT(s.Student_FirstName,' ',s.Student_LastName) Student_Name,s.Email,c.Course_Code,sub.Subject_Code,sub.Subject_Name,at.Academic_Task_ID,at.Task_Title,at.Due_Date,tk.Task_Status,
    CASE WHEN at.Due_Date<NOW() THEN 'Overdue' ELSE tk.Task_Status END Display_Status
    FROM Academic_Task at JOIN Task tk ON tk.Task_ID=at.Task_ID JOIN Student_Subject ss ON ss.Student_Subject_ID=at.Student_Subject_ID JOIN Student s ON s.Student_ID=ss.Student_ID
    JOIN Course c ON c.Course_ID=s.Course_ID JOIN Course_Subject cs ON cs.Course_Subject_ID=ss.Course_Subject_ID JOIN Subject sub ON sub.Subject_ID=cs.Subject_ID WHERE at.Task_ID<>3`;const p=[];
  if(req.query.course){sql+=' AND c.Course_ID=?';p.push(req.query.course);}if(req.query.subject){sql+=' AND sub.Subject_ID=?';p.push(req.query.subject);}if(req.query.dueFrom){sql+=' AND DATE(at.Due_Date)>=?';p.push(req.query.dueFrom);}if(req.query.dueTo){sql+=' AND DATE(at.Due_Date)<=?';p.push(req.query.dueTo);}if(req.query.status==='Overdue')sql+=' AND at.Due_Date<NOW()';else if(['Pending','In Progress'].includes(req.query.status)){sql+=' AND tk.Task_Status=? AND at.Due_Date>=NOW()';p.push(req.query.status==='Pending'?'Pending':'In Progress');}res.json(await q(sql+' ORDER BY at.Due_Date,s.Student_LastName',p));
}));

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => console.log(`StudySync running on port ${PORT}`));
  runReminderScheduler(); setInterval(runReminderScheduler, 30_000).unref();
}
module.exports = { app, pool, hashPassword, checkPassword, makeToken, readToken, runReminderScheduler };
