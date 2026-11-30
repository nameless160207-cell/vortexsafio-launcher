'use strict';

const { app } = require('electron');
const path = require('path');
const os = require('os');

app.setPath('userData', path.join(os.tmpdir(), 'vortex-test-account-' + Date.now()));

app.whenReady().then(async () => {
  const accounts = require('../src/main/accounts');
  console.log('Testing accounts.js with Electron...');

  try {
    accounts.loginOffline('ab');
    console.error('FAIL: Should have failed on short name');
    process.exit(1);
  } catch (e) {
    console.log('PASS: Short name check:', e.message);
  }

  try {
    accounts.loginOffline('User with spaces');
    console.error('FAIL: Should have failed on space');
    process.exit(1);
  } catch (e) {
    console.log('PASS: Spaces check:', e.message);
  }

  const user = accounts.loginOffline('JugadorPro');
  console.log('PASS: Created offline user:', user);

  if (user.type !== 'offline') {
    console.error('FAIL: user.type should be offline');
    process.exit(1);
  }

  const list = accounts.list();
  console.log('PASS: List contains', list.length, 'accounts');

  const sess = await accounts.session('');
  console.log('PASS: Session result:', sess);

  if (sess.type !== 'mojang' || sess.name !== 'JugadorPro' || sess.accessToken !== '0') {
    console.error('FAIL: Unexpected session values');
    process.exit(1);
  }

  const user2 = accounts.loginOffline('Steve');
  console.log('PASS: Created user2:', user2.name);
  console.log('PASS: Accounts list now has', accounts.list().length);

  accounts.select(user.uuid);
  console.log('PASS: Selected user1 back:', accounts.getPublic().name);

  accounts.logout(user.uuid);
  console.log('PASS: Logged out user1, active is now:', accounts.getPublic().name);

  accounts.logout(user2.uuid);
  console.log('PASS: Logged out user2, active is now:', accounts.getPublic());

  console.log('ALL TESTS PASSED!');
  app.quit();
});
