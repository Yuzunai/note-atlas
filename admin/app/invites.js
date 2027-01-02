import { ask } from '../dialogs.js';
import { api } from './api.js';
import { initPagination } from './pagination.js';
import { date, esc, tell } from './ui.js';

// 展示状态和操作按钮共用同一判断，撤销、过期、用尽按此顺序优先显示。
function inviteStatus(item, now = Date.now()) {
  if (item.revoked) return '撤销';
  if (item.expiresAt && item.expiresAt < now) return '过期';
  if (item.maxUses && item.usedCount >= item.maxUses) return '用尽';
  return '可用';
}

function inviteRow(item) {
  const status = inviteStatus(item);
  const available = status === '可用';
  const code = esc(item.code);
  const action = available
    ? `<button data-revoke="${code}">撤销</button>`
    : `<button class="danger" data-delete-invite="${code}">删除</button>`;
  return `<tr>
    <td><code>${code}</code><button class="copy" data-copy="${code}">复制</button></td>
    <td>${item.usedCount} / ${item.maxUses === 0 ? '不限' : item.maxUses}</td>
    <td>${esc(date(item.expiresAt))}</td>
    <td><span class="pill ${available ? 'on' : 'off'}">${status}</span></td>
    <td>${action}</td>
  </tr>`;
}

export function initInvites() {
  const loadInvites = initPagination('#invite-pages', '/api/admin/invites', ({ invites }) => {
    document.querySelector('#invite-list').innerHTML =
      invites.map(inviteRow).join('') || '<tr><td colspan="5" class="empty">还没有邀请码</td></tr>';
  });

  document.querySelector('#invite-form').onsubmit = async event => {
    event.preventDefault();
    try {
      await api('/api/admin/invites', 'POST', {
        maxUses: Number(document.querySelector('#invite-uses').value),
        expiresInHours: Number(document.querySelector('#invite-hours').value),
      });
      await loadInvites(1);
      tell('邀请码已生成');
    } catch (error) {
      tell(error.message, true);
    }
  };

  document.querySelector('#invite-list').onclick = async event => {
    const copy = event.target.closest('[data-copy]');
    if (copy) {
      await navigator.clipboard.writeText(copy.dataset.copy);
      tell('邀请码已复制');
      return;
    }
    const remove = event.target.closest('[data-delete-invite]');
    if (remove) {
      if (!(await ask('删除这个已失效的邀请码？'))) return;
      try {
        await api(
          `/api/admin/invites/${encodeURIComponent(remove.dataset.deleteInvite)}/purge`,
          'DELETE'
        );
        await loadInvites();
        tell('邀请码已删除');
      } catch (error) {
        tell(error.message, true);
      }
      return;
    }
    const revoke = event.target.closest('[data-revoke]');
    if (!revoke || !(await ask('撤销这个邀请码？'))) return;
    try {
      await api(`/api/admin/invites/${encodeURIComponent(revoke.dataset.revoke)}`, 'DELETE');
      await loadInvites();
    } catch (error) {
      tell(error.message, true);
    }
  };

  return loadInvites;
}
