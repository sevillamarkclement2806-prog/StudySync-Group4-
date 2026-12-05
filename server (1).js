// StudySync backend: Express + MySQL 9 (mysql2). Run: npm install && npm start
require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: +(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'studysync',
  dateStrings: true,       // return DATETIME as plain strings, no timezone surprises
  connectionLimit: 10,
});
const SECRET = process.env.TOKEN_SECRET || 'dev-secret-change-me';

// ---------- password hashing (scrypt, built into Node) ----------
const hashPassword = (pw) => {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
};
const checkPassword = (pw, stored) => {
  const [s, h] = String(stored).split(':');
  if (!s || !h) return false;
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// ---------- signed login token (HMAC, 24h) ----------
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sign = (p) => crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
const makeToken = (studentId) => { const p = b64({ id: studentId, exp: Date.now() + 864e5 }); return p + '.' + sign(p); };
function readToken(t) {
  const [p, s] = String(t || '').split('.');
  if (!p || !s || sign(p) !== s) return null;
  const d = JSON.parse(Buffer.from(p, 'base64url').toString());
  return d.exp > Date.now() ? d.id : null;
}
const auth = (req, res, next) => {
  const id = readToken((req.headers.authorization || '').replace('Bearer ', ''));
  if (!id) return res.status(401).json({ error: 'Please log in.' });
  req.studentId = id; next();
};

// ---------- helpers ----------
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  if (e.status) return res.status(e.status).json({ error: e.message });
  if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That record already exists.' });
  if (e.sqlState === '45000') return res.status(400).json({ error: e.sqlMessage });
  res.status(500).json({ error: 'Server error.' });
});
const fail = (status, message) => Object.assign(new Error(message), { status });
const q = async (sql, params = []) => (await pool.query(sql, params))[0];
const sqlDate = (v) => { const d = new Date(v); if (isNaN(d)) return null; const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };

// Confirms a task belongs to the logged-in student (privacy: own data only)
async function ownTask(studentId, taskId) {
  const r = await q(`SELECT at.* FROM Academic_Task at
    JOIN Student_Subject ss ON ss.Student_Subject_ID = at.Student_Subject_ID
    WHERE at.Academic_Task_ID = ? AND ss.Student_ID = ?`, [taskId, studentId]);
  if (!r.length) throw fail(404, 'Task not found.');
  return r[0];
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ================= AUTH =================
app.get('/api/courses', wrap(async (req, res) => res.json(await q('SELECT * FROM Course ORDER BY Course_Code'))));

app.post('/api/auth/register', wrap(async (req, res) => {
  const { firstName, lastName, email, password, courseId } = req.body;
  if (!firstName?.trim() || !lastName?.trim() || !email?.trim() || !password || !courseId)
    throw fail(400, 'Fill in every field.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail(400, 'Enter a valid email.');
  if (password.length < 6) throw fail(400, 'Password must be at least 6 characters.');
  if (!(await q('SELECT 1 FROM Course WHERE Course_ID = ?', [courseId])).length) throw fail(400, 'Unknown course.');
  if ((await q('SELECT 1 FROM Student WHERE Email = ?', [email.trim().toLowerCase()])).length)
    throw fail(409, 'That email is already registered. Each student needs a unique email.');
  const r = await q('INSERT INTO Student (Student_FirstName, Student_LastName, Email, Password, Course_ID) VALUES (?,?,?,?,?)',
    [firstName.trim(), lastName.trim(), email.trim().toLowerCase(), hashPassword(password), courseId]);
  res.status(201).json({ token: makeToken(r.insertId) });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const r = await q('SELECT Student_ID, Password FROM Student WHERE Email = ?', [String(email || '').trim().toLowerCase()]);
  if (!r.length || !checkPassword(password || '', r[0].Password)) throw fail(401, 'Email or password is incorrect.');
  res.json({ token: makeToken(r[0].Student_ID) });
}));

app.get('/api/me', auth, wrap(async (req, res) => {
  const r = await q(`SELECT s.Student_ID, s.Student_FirstName, s.Student_LastName, s.Email, c.Course_ID, c.Course_Code, c.Course_Name
    FROM Student s JOIN Course c ON c.Course_ID = s.Course_ID WHERE s.Student_ID = ?`, [req.studentId]);
  if (!r.length) throw fail(401, 'Please log in.');
  res.json(r[0]);
}));

// ================= SUBJECTS =================
// Subjects offered by my course (what I can register for)
app.get('/api/subjects/available', auth, wrap(async (req, res) => {
  res.json(await q(`SELECT cs.Course_Subject_ID, sub.Subject_Code, sub.Subject_Name, sub.Units, cs.Subject_Type,
      EXISTS (SELECT 1 FROM Student_Subject x WHERE x.Student_ID = ? AND x.Course_Subject_ID = cs.Course_Subject_ID) AS Registered
    FROM Course_Subject cs JOIN Subject sub ON sub.Subject_ID = cs.Subject_ID
    JOIN Student s ON s.Course_ID = cs.Course_ID WHERE s.Student_ID = ? ORDER BY sub.Subject_Code`, [req.studentId, req.studentId]));
}));

app.get('/api/my-subjects', auth, wrap(async (req, res) => {
  res.json(await q(`SELECT ss.Student_Subject_ID, ss.Course_Subject_ID, ss.Date_Registered, sub.Subject_Code, sub.Subject_Name, sub.Units, cs.Subject_Type,
      (SELECT COUNT(*) FROM Academic_Task t WHERE t.Student_Subject_ID = ss.Student_Subject_ID) AS Task_Count
    FROM Student_Subject ss JOIN Course_Subject cs ON cs.Course_Subject_ID = ss.Course_Subject_ID
    JOIN Subject sub ON sub.Subject_ID = cs.Subject_ID WHERE ss.Student_ID = ? ORDER BY sub.Subject_Code`, [req.studentId]));
}));

app.post('/api/my-subjects', auth, wrap(async (req, res) => {
  const csId = +req.body.courseSubjectId;
  const ok = await q(`SELECT 1 FROM Course_Subject cs JOIN Student s ON s.Course_ID = cs.Course_ID
    WHERE cs.Course_Subject_ID = ? AND s.Student_ID = ?`, [csId, req.studentId]);
  if (!ok.length) throw fail(400, 'That subject can’t be registered.');   // only subjects of my own course
  const r = await q('INSERT INTO Student_Subject (Student_ID, Course_Subject_ID) VALUES (?, ?)', [req.studentId, csId]);
  res.status(201).json({ Student_Subject_ID: r.insertId });
}));

app.delete('/api/my-subjects/:id', auth, wrap(async (req, res) => {
  const own = await q('SELECT 1 FROM Student_Subject WHERE Student_Subject_ID = ? AND Student_ID = ?', [req.params.id, req.studentId]);
  if (!own.length) throw fail(404, 'Registration not found.');
  const n = (await q('SELECT COUNT(*) n FROM Academic_Task WHERE Student_Subject_ID = ?', [req.params.id]))[0].n;
  if (n) throw fail(409, 'This subject still has tasks. Delete them first.');
  await q('DELETE FROM Student_Subject WHERE Student_Subject_ID = ?', [req.params.id]);
  res.json({ ok: true });
}));

// ================= TASKS =================
app.get('/api/tasks', auth, wrap(async (req, res) => {
  const { subject, status, search } = req.query;
  let sql = `SELECT at.Academic_Task_ID, at.Task_Title, at.Task_Description, at.Date_Created, at.Due_Date,
      at.Task_ID AS Status_ID, tk.Task_Status, ss.Student_Subject_ID, sub.Subject_Code, sub.Subject_Name,
      (SELECT COUNT(*) FROM Reminder r WHERE r.Academic_Task_ID = at.Academic_Task_ID) AS Reminder_Count
    FROM Academic_Task at JOIN Task tk ON tk.Task_ID = at.Task_ID
    JOIN Student_Subject ss ON ss.Student_Subject_ID = at.Student_Subject_ID
    JOIN Course_Subject cs ON cs.Course_Subject_ID = ss.Course_Subject_ID
    JOIN Subject sub ON sub.Subject_ID = cs.Subject_ID WHERE ss.Student_ID = ?`;
  const p = [req.studentId];
  if (subject) { sql += ' AND ss.Student_Subject_ID = ?'; p.push(subject); }
  if (status) { sql += ' AND at.Task_ID = ?'; p.push(status); }
  if (search) { sql += ' AND (at.Task_Title LIKE ? OR at.Task_Description LIKE ?)'; p.push(`%${search}%`, `%${search}%`); }
  res.json(await q(sql + ' ORDER BY at.Due_Date ASC', p));
}));

app.post('/api/tasks', auth, wrap(async (req, res) => {
  const { studentSubjectId, title, description, dueDate, addReminder } = req.body;
  if (!title?.trim() || !dueDate) throw fail(400, 'A title and a due date are required.');
  const due = sqlDate(dueDate);
  if (!due || new Date(dueDate) <= new Date()) throw fail(400, 'The due date must be after today.');
  const own = await q('SELECT 1 FROM Student_Subject WHERE Student_Subject_ID = ? AND Student_ID = ?', [studentSubjectId, req.studentId]);
  if (!own.length) throw fail(400, 'Register for that subject first.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query('INSERT INTO Academic_Task (Student_Subject_ID, Task_Title, Task_Description, Due_Date) VALUES (?,?,?,?)',
      [studentSubjectId, title.trim(), description?.trim() || null, due]);
    const remDate = new Date(new Date(dueDate).getTime() - 864e5);
    if (addReminder && remDate > new Date())
      await conn.query('INSERT INTO Reminder (Academic_Task_ID, Reminder_Date, Reminder_Message) VALUES (?,?,?)',
        [r.insertId, sqlDate(remDate), `Review “${title.trim()}”: deadline is tomorrow.`]);
    await conn.commit();
    res.status(201).json({ Academic_Task_ID: r.insertId });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

app.patch('/api/tasks/:id/status', auth, wrap(async (req, res) => {
  await ownTask(req.studentId, req.params.id);
  const st = +req.body.statusId;
  if (![1, 2, 3].includes(st)) throw fail(400, 'Status must be 1 (Pending), 2 (In Progress) or 3 (Completed).');
  await q('UPDATE Academic_Task SET Task_ID = ? WHERE Academic_Task_ID = ?', [st, req.params.id]);
  res.json({ ok: true });
}));

app.delete('/api/tasks/:id', auth, wrap(async (req, res) => {
  await ownTask(req.studentId, req.params.id);
  await q('DELETE FROM Academic_Task WHERE Academic_Task_ID = ?', [req.params.id]);  // reminders removed by ON DELETE CASCADE
  res.json({ ok: true });
}));

// ================= REMINDERS =================
app.get('/api/reminders', auth, wrap(async (req, res) => {
  res.json(await q(`SELECT r.* FROM Reminder r JOIN Academic_Task at ON at.Academic_Task_ID = r.Academic_Task_ID
    JOIN Student_Subject ss ON ss.Student_Subject_ID = at.Student_Subject_ID WHERE ss.Student_ID = ? ORDER BY r.Reminder_Date`, [req.studentId]));
}));

app.get('/api/tasks/:id/reminders', auth, wrap(async (req, res) => {
  await ownTask(req.studentId, req.params.id);
  res.json(await q('SELECT * FROM Reminder WHERE Academic_Task_ID = ? ORDER BY Reminder_Date', [req.params.id]));
}));

app.post('/api/tasks/:id/reminders', auth, wrap(async (req, res) => {
  const t = await ownTask(req.studentId, req.params.id);
  const d = sqlDate(req.body.reminderDate);
  if (!d) throw fail(400, 'Pick a reminder date and time.');
  if (d < t.Date_Created || d > t.Due_Date) throw fail(400, 'A reminder must fall between the task’s creation date and due date.');
  const r = await q('INSERT INTO Reminder (Academic_Task_ID, Reminder_Date, Reminder_Message) VALUES (?,?,?)',
    [req.params.id, d, req.body.message?.trim() || null]);
  res.status(201).json({ Reminder_ID: r.insertId });
}));

app.delete('/api/reminders/:id', auth, wrap(async (req, res) => {
  const r = await q(`DELETE r FROM Reminder r JOIN Academic_Task at ON at.Academic_Task_ID = r.Academic_Task_ID
    JOIN Student_Subject ss ON ss.Student_Subject_ID = at.Student_Subject_ID WHERE r.Reminder_ID = ? AND ss.Student_ID = ?`,
    [req.params.id, req.studentId]);
  if (!r.affectedRows) throw fail(404, 'Reminder not found.');
  res.json({ ok: true });
}));

// Reminders that are due now: unsent, date reached, task not Completed. Marks them as sent.
app.post('/api/reminders/check', auth, wrap(async (req, res) => {
  const due = await q(`SELECT r.Reminder_ID, r.Reminder_Message, at.Task_Title FROM Reminder r
    JOIN Academic_Task at ON at.Academic_Task_ID = r.Academic_Task_ID
    JOIN Student_Subject ss ON ss.Student_Subject_ID = at.Student_Subject_ID
    WHERE ss.Student_ID = ? AND r.Is_Sent = 0 AND r.Reminder_Date <= NOW() AND at.Task_ID <> 3`, [req.studentId]);
  if (due.length) await q('UPDATE Reminder SET Is_Sent = 1 WHERE Reminder_ID IN (?)', [due.map((d) => d.Reminder_ID)]);
  res.json(due);
}));

// ================= DASHBOARD =================
app.get('/api/dashboard', auth, wrap(async (req, res) => {
  const [c] = await q(`SELECT
      SUM(at.Task_ID = 1) AS Pending, SUM(at.Task_ID = 2) AS In_Progress, SUM(at.Task_ID = 3) AS Completed,
      SUM(at.Task_ID <> 3 AND at.Due_Date < NOW()) AS Overdue, COUNT(*) AS Total
    FROM Academic_Task at JOIN Student_Subject ss ON ss.Student_Subject_ID = at.Student_Subject_ID WHERE ss.Student_ID = ?`, [req.studentId]);
  const perSubject = await q(`SELECT sub.Subject_Code, COUNT(at.Academic_Task_ID) AS Tasks, COALESCE(SUM(at.Task_ID = 3),0) AS Completed
    FROM Student_Subject ss JOIN Course_Subject cs ON cs.Course_Subject_ID = ss.Course_Subject_ID
    JOIN Subject sub ON sub.Subject_ID = cs.Subject_ID
    LEFT JOIN Academic_Task at ON at.Student_Subject_ID = ss.Student_Subject_ID
    WHERE ss.Student_ID = ? GROUP BY sub.Subject_Code`, [req.studentId]);
  res.json({ counts: c, perSubject });
}));

const PORT = process.env.PORT || 3000;
if (require.main === module) app.listen(PORT, () => console.log(`StudySync API running on http://localhost:${PORT}`));
module.exports = { hashPassword, checkPassword, makeToken, readToken };
