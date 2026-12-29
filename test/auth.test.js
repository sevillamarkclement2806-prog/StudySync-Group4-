const test = require('node:test');
const assert = require('node:assert/strict');
const { app, hashPassword, checkPassword, makeToken, readToken } = require('../server');

test('password hashes verify the original password and reject a wrong one', () => {
  const stored = hashPassword('correct horse battery');
  assert.notEqual(stored, 'correct horse battery');
  assert.equal(checkPassword('correct horse battery', stored), true);
  assert.equal(checkPassword('wrong password', stored), false);
});

test('signed access tokens carry role and identity and reject tampering', () => {
  const token = makeToken('admin', 41);
  assert.deepEqual(readToken(token), { role: 'admin', id: 41 });
  assert.equal(readToken(token + 'x'), null);
  assert.equal(readToken('not-a-token'), null);
});

test('protected student and administrator endpoints reject anonymous requests', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const route of ['/api/dashboard', '/api/admin/courses']) {
    const response = await fetch(base + route);
    assert.equal(response.status, 401, route);
    assert.match((await response.json()).error, /log in/i);
  }
});
