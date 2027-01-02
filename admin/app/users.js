import { ask } from '../dialogs.js';
import { api } from './api.js';
import { initPagination } from './pagination.js';
import { date, esc, tell } from './ui.js';

export function initUsers(getCurrentUser) {
  let users = [];

  function renderUser(user) {
    // 前端按当前角色显示操作按钮，服务端再次校验权限。
    const isAdmin = user.role === 'admin';
    const canManage = getCurrentUser().role === 'superadmin' || !isAdmin;
    const id = esc(user.id);
    const actions = canManage
      ? `
      <button data-action="role" data-id="${id}">${isAdmin ? '取消管理员' : '设为管理员'}</button>
      <button data-action="disable" data-id="${id}">${user.disabled ? '启用' : '禁用'}</button><button class="danger-link" data-action="delete" data-id="${id}">删除</button>`
      : '';
    return `<tr>
      <td><strong>${esc(user.username)}</strong></td>
      <td>${isAdmin ? '管理员' : '普通用户'}</td>
      <td><span class="pill ${user.disabled ? 'off' : 'on'}">${user.disabled ? '已禁用' : '正常'}</span></td>
      <td>${esc(date(user.createdAt))}</td>
      <td class="row-actions">${actions}</td>
    </tr>`;
  }

  const loadUsers = initPagination('#user-pages', '/api/admin/users', response => {
    users = response.users;
    document.querySelector('#user-list').innerHTML =
      users.map(renderUser).join('') || '<tr><td colspan="5" class="empty">暂时没有注册用户</td></tr>';
  });

  document.querySelector('#user-list').onclick = async event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const record = users.find(item => item.id === button.dataset.id);
    if (!record) return;
    const action = button.dataset.action;
    try {
      if (action === 'delete') {
        if (!(await ask(`删除账号“${record.username}”及其标注？`))) return;
        await api(`/api/admin/users/${encodeURIComponent(record.id)}`, 'DELETE');
      } else if (action === 'role') {
        const role = record.role === 'admin' ? 'user' : 'admin';
        if (!(await ask(`${role === 'admin' ? '授予' : '取消'} ${record.username} 的管理员身份？`))) {
          return;
        }
        await api(`/api/admin/users/${encodeURIComponent(record.id)}/role`, 'POST', { role });
      } else {
        await api(`/api/admin/users/${encodeURIComponent(record.id)}/disabled`, 'POST', {
          disabled: !record.disabled,
        });
      }
      await loadUsers();
    } catch (error) {
      tell(error.message, true);
    }
  };

  document.querySelector('#reload-users').onclick = () =>
    loadUsers().catch(error => tell(error.message, true));

  return loadUsers;
}
