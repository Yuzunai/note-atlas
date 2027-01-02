import './style.css';
import layout from './app/layout.html?raw';
import { api } from './app/api.js';
import { initUsers } from './app/users.js';
import { initInvites } from './app/invites.js';

document.querySelector('#app').innerHTML = layout;
let currentUser = null;
const loadUsers = initUsers(() => currentUser);
const loadInvites = initInvites();

function showLogin(message = '') {
  document.querySelector('#dashboard').classList.add('hidden');
  document.querySelector('#login-wrap').classList.remove('hidden');
  document.querySelector('#login-message').textContent = message;
}

// 两端共享登录状态，普通账号的会话也可能出现在后台入口。
async function enter(user) {
  if (!['admin', 'superadmin'].includes(user.role)) {
    document.querySelector('#username').value = 'admin';
    document.querySelector('#password').value = '';
    showLogin('当前浏览器 Cookie 属于普通账号。请使用 admin 账号和管理员密码登录后台。');
    return;
  }
  currentUser = user;
  document.querySelector('#login-wrap').classList.add('hidden');
  document.querySelector('#dashboard').classList.remove('hidden');
  document.querySelector('#account-label').textContent =
    `${user.username} · ${user.role === 'superadmin' ? '顶级管理员' : '管理员'}`;
  await Promise.all([loadUsers(1), loadInvites(1)]);
}

document.querySelector('#login-form').onsubmit = async event => {
  event.preventDefault();
  const button = document.querySelector('#login-button');
  button.disabled = true;
  try {
    const { user } = await api('/api/admin/auth/login', 'POST', {
      username: document.querySelector('#username').value.trim(),
      password: document.querySelector('#password').value,
    });
    await enter(user);
  } catch (error) {
    showLogin(error.message);
  } finally {
    button.disabled = false;
  }
};

document.querySelector('#logout').onclick = async () => {
  try {
    await api('/api/admin/auth/logout', 'POST');
  } catch {}
  currentUser = null;
  showLogin('');
};

api('/api/admin/auth/refresh', 'POST')
  .then(({ user }) => enter(user))
  .catch(() => showLogin(''));
