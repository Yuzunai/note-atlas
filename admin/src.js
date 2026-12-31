import './style.css';

const app = document.querySelector('#app');
const state = { user: null, users: [], invites: [], broadcast: [] };
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

app.innerHTML = `
  <section class="login-wrap" id="login-wrap">
    <form class="login-card" id="login-form">
      <div class="brand-mark">送</div>
      <p class="eyebrow">FIELD MAP · ADMIN</p>
      <h1>管理后台</h1>
      <p class="muted">管理员账号登录后可管理账号、邀请码和广播标注。后台登录状态与主应用分开保存。</p>
      <label>账号<input id="username" value="admin" autocomplete="username" required></label>
      <label>密码<input id="password" type="password" autocomplete="current-password" required></label>
      <p class="password-help" style="margin:8px 0;color:#79867c;font-size:11px;line-height:1.5">未设置 ADMIN_PASSWORD 时，查看生成密码：<code style="white-space:normal;overflow-wrap:anywhere">docker compose logs fieldmap</code></p>
      <p class="message" id="login-message"></p>
      <button class="primary" id="login-button">登录后台</button>
    </form>
  </section>
  <section class="dashboard hidden" id="dashboard">
    <header class="topbar"><div><span class="eyebrow">FIELD MAP · ADMIN</span><h1>管理后台</h1></div><div class="account"><span id="account-label"></span><button class="quiet" id="logout">退出登录</button></div></header>
    <div class="notice hidden" id="notice"></div>
    <section class="panel">
      <div class="panel-head"><div><h2>邀请码</h2><p>新账号注册必须提供尚未失效的邀请码。</p></div></div>
      <form class="invite-form" id="invite-form">
        <label>可注册次数 <input id="invite-uses" type="number" min="1" max="10000" value="1"></label>
        <label>有效小时 <input id="invite-hours" type="number" min="0" max="87600" value="0"><small>0 表示不过期</small></label>
        <button class="primary" type="submit">生成邀请码</button>
      </form>
      <div class="table-wrap"><table><thead><tr><th>邀请码</th><th>使用次数</th><th>有效期</th><th>状态</th><th></th></tr></thead><tbody id="invite-list"></tbody></table></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h2>账号管理</h2><p>顶级管理员可以调整管理员身份；普通管理员不能管理其他管理员。</p></div><button class="quiet" id="reload-users">刷新</button></div>
      <div class="table-wrap"><table><thead><tr><th>账号</th><th>角色</th><th>状态</th><th>注册时间</th><th>操作</th></tr></thead><tbody id="user-list"></tbody></table></div>
    </section>
    <section class="panel">
      <div class="panel-head"><div><h2>广播地图标注</h2><p>保存后，所有登录用户会在地图上看到这些标注。标注以虚线样式显示。</p></div></div>
      <div class="broadcast-tools"><button class="quiet" id="load-local">导入本机标注</button><button class="quiet" id="load-broadcast">读取当前广播</button><span id="broadcast-status"></span></div>
      <label class="json-label">标注 JSON 数组<textarea id="broadcast-json" spellcheck="false" rows="12" placeholder='[{"id":"...","type":"point","title":"...","latlng":[31.0,121.5],"color":"#25865b"}]'></textarea></label>
      <div class="actions"><button class="danger" id="clear-broadcast">清空广播</button><button class="primary" id="save-broadcast">保存并广播</button></div>
    </section>
  </section>`;

async function api(path, method = 'GET', body) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `请求失败 (${response.status})`);
  return payload;
}

function tell(message, isError = false) {
  const node = document.querySelector('#notice');
  node.textContent = message;
  node.classList.toggle('error', isError);
  node.classList.remove('hidden');
  clearTimeout(tell.timer);
  tell.timer = setTimeout(() => node.classList.add('hidden'), 4500);
}

function showLogin(message = '') {
  document.querySelector('#dashboard').classList.add('hidden');
  document.querySelector('#login-wrap').classList.remove('hidden');
  document.querySelector('#login-message').textContent = message;
}

async function enter(user) {
  if (!['admin', 'superadmin'].includes(user.role)) {
    document.querySelector('#username').value = 'admin';
    document.querySelector('#password').value = '';
    showLogin('当前浏览器 Cookie 属于普通账号。请使用 admin 账号和管理员密码登录后台。');
    return;
  }
  state.user = user;
  document.querySelector('#login-wrap').classList.add('hidden');
  document.querySelector('#dashboard').classList.remove('hidden');
  document.querySelector('#account-label').textContent = `${user.username} · ${user.role === 'superadmin' ? '顶级管理员' : '管理员'}`;
  await Promise.all([loadUsers(), loadInvites(), loadBroadcast()]);
}

function date(value) {
  return value ? new Date(value).toLocaleString() : '不过期';
}

async function loadUsers() {
  const { users } = await api('/api/admin/users');
  state.users = users;
  document.querySelector('#user-list').innerHTML = users.map(user => {
    const canManage = state.user.role === 'superadmin' || user.role !== 'admin';
    const canSetRole = state.user.role === 'superadmin' || user.role !== 'admin';
    return `<tr>
      <td><strong>${esc(user.username)}</strong></td>
      <td>${user.role === 'admin' ? '管理员' : '普通用户'}</td>
      <td><span class="pill ${user.disabled ? 'off' : 'on'}">${user.disabled ? '已禁用' : '正常'}</span></td>
      <td>${esc(date(user.createdAt))}</td>
      <td class="row-actions">
        ${canSetRole ? `<button data-action="role" data-id="${esc(user.id)}">${user.role === 'admin' ? '取消管理员' : '设为管理员'}</button>` : ''}
        ${canManage ? `<button data-action="disable" data-id="${esc(user.id)}">${user.disabled ? '启用' : '禁用'}</button><button class="danger-link" data-action="delete" data-id="${esc(user.id)}">删除</button>` : ''}
      </td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" class="empty">暂时没有注册用户</td></tr>';
}

async function loadInvites() {
  const { invites } = await api('/api/admin/invites');
  state.invites = invites;
  document.querySelector('#invite-list').innerHTML = invites.map(item => `<tr>
    <td><code>${esc(item.code)}</code><button class="copy" data-copy="${esc(item.code)}">复制</button></td>
    <td>${item.usedCount} / ${item.maxUses === 0 ? '不限' : item.maxUses}</td>
    <td>${esc(date(item.expiresAt))}</td>
    <td><span class="pill ${item.revoked || (item.expiresAt && item.expiresAt < Date.now()) || (item.maxUses && item.usedCount >= item.maxUses) ? 'off' : 'on'}">${item.revoked ? '已撤销' : '可用'}</span></td>
    <td>${item.revoked ? '' : `<button data-revoke="${esc(item.code)}">撤销</button>`}</td>
  </tr>`).join('') || '<tr><td colspan="5" class="empty">还没有邀请码</td></tr>';
}

async function loadBroadcast() {
  const result = await api('/api/admin/broadcast');
  state.broadcast = result.annotations || [];
  document.querySelector('#broadcast-json').value = JSON.stringify(state.broadcast, null, 2);
  document.querySelector('#broadcast-status').textContent = `${state.broadcast.length} 条标注 · ${result.updatedAt ? date(result.updatedAt) : '尚未广播'}`;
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
  try { await api('/api/admin/auth/logout', 'POST'); } catch {}
  state.user = null;
  showLogin('');
};

document.querySelector('#invite-form').onsubmit = async event => {
  event.preventDefault();
  try {
    await api('/api/admin/invites', 'POST', {
      maxUses: Number(document.querySelector('#invite-uses').value),
      expiresInHours: Number(document.querySelector('#invite-hours').value),
    });
    await loadInvites();
    tell('邀请码已生成');
  } catch (error) { tell(error.message, true); }
};

document.querySelector('#invite-list').onclick = async event => {
  const copy = event.target.closest('[data-copy]');
  if (copy) {
    await navigator.clipboard.writeText(copy.dataset.copy);
    tell('邀请码已复制');
    return;
  }
  const revoke = event.target.closest('[data-revoke]');
  if (!revoke || !confirm('撤销这个邀请码？')) return;
  try { await api(`/api/admin/invites/${encodeURIComponent(revoke.dataset.revoke)}`, 'DELETE'); await loadInvites(); }
  catch (error) { tell(error.message, true); }
};

document.querySelector('#user-list').onclick = async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const record = state.users.find(item => item.id === button.dataset.id);
  if (!record) return;
  const action = button.dataset.action;
  try {
    if (action === 'delete') {
      if (!confirm(`永久删除账号“${record.username}”及其标注？`)) return;
      await api(`/api/admin/users/${encodeURIComponent(record.id)}`, 'DELETE');
    } else if (action === 'role') {
      const role = record.role === 'admin' ? 'user' : 'admin';
      if (!confirm(`${role === 'admin' ? '授予' : '取消'} ${record.username} 的管理员身份？`)) return;
      await api(`/api/admin/users/${encodeURIComponent(record.id)}/role`, 'POST', { role });
    } else {
      await api(`/api/admin/users/${encodeURIComponent(record.id)}/disabled`, 'POST', { disabled: !record.disabled });
    }
    await loadUsers();
  } catch (error) { tell(error.message, true); }
};

document.querySelector('#reload-users').onclick = () => loadUsers().catch(error => tell(error.message, true));
document.querySelector('#load-broadcast').onclick = () => loadBroadcast().catch(error => tell(error.message, true));
document.querySelector('#load-local').onclick = () => {
  const items = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (key !== 'fieldmap-v3' && !key?.startsWith('fieldmap-v3:user:')) continue;
    try {
      const value = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(value)) items.push(...value);
    } catch {}
  }
  const unique = new Map(items.map(item => [item.id || JSON.stringify(item), item]));
  document.querySelector('#broadcast-json').value = JSON.stringify([...unique.values()], null, 2);
  tell(`已载入 ${unique.size} 条本机标注`);
};

async function saveBroadcast(annotations) {
  await api('/api/admin/broadcast', 'PUT', { annotations });
  await loadBroadcast();
  tell('广播标注已更新');
}

document.querySelector('#save-broadcast').onclick = async () => {
  try {
    const annotations = JSON.parse(document.querySelector('#broadcast-json').value || '[]');
    if (!Array.isArray(annotations)) throw new Error('内容必须是 JSON 数组');
    await saveBroadcast(annotations);
  } catch (error) { tell(error.message, true); }
};

document.querySelector('#clear-broadcast').onclick = async () => {
  if (!confirm('清空所有已广播标注？')) return;
  try { await saveBroadcast([]); } catch (error) { tell(error.message, true); }
};

api('/api/admin/auth/refresh', 'POST').then(({ user }) => enter(user)).catch(() => showLogin(''));
