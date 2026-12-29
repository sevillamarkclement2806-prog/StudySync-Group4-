require('dotenv').config();
const mysql = require('mysql2/promise');
const { hashPassword } = require('../server');

(async () => {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    throw new Error('Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) in .env first.');
  }
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'studysync',
    allowPublicKeyRetrieval: true,
  });
  try {
    const [found] = await db.execute('SELECT Admin_ID FROM Admin WHERE Email=?', [ADMIN_EMAIL.trim().toLowerCase()]);
    if (found.length) throw new Error('An administrator with that email already exists. Use database administration to change credentials.');
    await db.execute('INSERT INTO Admin (Admin_Name,Email,Password) VALUES (?,?,?)',
      [ADMIN_NAME.trim(), ADMIN_EMAIL.trim().toLowerCase(), hashPassword(ADMIN_PASSWORD)]);
    console.log('Administrator account created. Remove ADMIN_PASSWORD from the environment after setup.');
  } finally { await db.end(); }
})().catch((err) => { console.error(err.message); process.exitCode = 1; });
