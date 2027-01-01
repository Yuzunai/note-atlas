export function showDialog(message, { confirm = false, danger = false } = {}) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'field-dialog';
    const title = document.createElement('h2');
    title.textContent = confirm ? '请确认操作' : '提示';
    const text = document.createElement('p');
    text.textContent = message;
    const actions = document.createElement('div');
    actions.className = 'field-dialog-actions';
    let accepted = false;
    function button(label, primary) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      if (primary) el.className = danger ? 'field-dialog-danger' : 'field-dialog-primary';
      el.onclick = () => {
        accepted = primary;
        dialog.close();
      };
      actions.append(el);
    }
    if (confirm) button('取消', false);
    button('确定', true);
    dialog.append(title, text, actions);
    document.body.append(dialog);
    dialog.addEventListener(
      'close',
      () => {
        dialog.remove();
        resolve(accepted);
      },
      { once: true }
    );
    dialog.showModal();
  });
}
export const ask = message => showDialog(message, { confirm: true, danger: /删除|撤销/.test(message) });
export const notify = message => showDialog(message);
const style = document.createElement('style');
style.textContent = `
.field-dialog{box-sizing:border-box;width:min(400px,calc(100vw - 32px));border:1px solid #dce6de;border-radius:20px;padding:24px;background:#fff;color:#26392d;box-shadow:0 20px 65px #16291e35;font-family:inherit}
.field-dialog::backdrop{background:#14251e66;backdrop-filter:blur(3px)}
.field-dialog h2{margin:0 0 10px;font-size:19px}
.field-dialog p{margin:0 0 22px;color:#647369;font-size:14px;line-height:1.65;overflow-wrap:anywhere}
.field-dialog-actions{display:flex;justify-content:flex-end;gap:9px}
.field-dialog-actions button{border:1px solid #dce6de;border-radius:10px;padding:9px 18px;background:#f5f8f5;color:#395241;font:inherit;font-weight:650;cursor:pointer}
.field-dialog-actions .field-dialog-primary{background:#527c5f;color:white;border-color:#527c5f}
.field-dialog-actions .field-dialog-danger{background:#b8473d;color:white;border-color:#b8473d}
`;
document.head.append(style);
