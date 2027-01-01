import { $ } from './dom.js';

export function initDrawer() {
  const drawer = $('.drawer'),
    drawerHandle = $('.grab');
  let drawerState = 'half',
    drawerPointer = null,
    drawerDragged = false;

  function setDrawerState(state) {
    drawerState = state;
    drawer.dataset.state = state;
    $('main').dataset.drawer = state;
    drawerHandle.setAttribute('aria-expanded', String(state !== 'collapsed'));
    if (state === 'collapsed') drawer.scrollTop = 0;
  }

  function moveDrawer(delta) {
    setDrawerState(
      delta > 0
        ? drawerState === 'expanded'
          ? 'half'
          : 'collapsed'
        : drawerState === 'collapsed'
          ? 'half'
          : 'expanded'
    );
  }
  setDrawerState('half');
  drawerHandle.addEventListener('pointerdown', event => {
    if (!event.isPrimary) return;
    drawerPointer = event.clientY;
    drawerDragged = false;
    drawerHandle.setPointerCapture(event.pointerId);
  });
  drawerHandle.addEventListener('pointerup', event => {
    if (drawerPointer === null) return;
    const delta = event.clientY - drawerPointer;
    drawerPointer = null;
    if (Math.abs(delta) < 25) return;
    drawerDragged = true;
    moveDrawer(delta);
  });
  drawerHandle.addEventListener('pointercancel', () => {
    drawerPointer = null;
  });
  drawerHandle.addEventListener('click', () => {
    if (drawerDragged) {
      drawerDragged = false;
      return;
    }
    setDrawerState(drawerState === 'collapsed' ? 'half' : 'collapsed');
  });

  // 内容区域在滚动到顶部后可使用与把手相同的手势。
  let drawerTouchStart = null;
  drawer.addEventListener(
    'touchstart',
    event => {
      drawerTouchStart = null;
      if (
        innerWidth > 700 ||
        event.touches.length !== 1 ||
        event.target.closest('.grab, input, textarea, select')
      ) {
        return;
      }
      drawerTouchStart = { y: event.touches[0].clientY, top: drawer.scrollTop <= 1 };
    },
    { passive: true }
  );
  drawer.addEventListener(
    'touchmove',
    event => {
      if (!drawerTouchStart || event.touches.length !== 1) return;
      const y = event.touches[0].clientY;
      if (drawer.scrollTop > 1) {
        drawerTouchStart.top = false;
        drawerTouchStart.y = y;
        return;
      }
      if (!drawerTouchStart.top) {
        drawerTouchStart = { y, top: true };
        return;
      }
      const delta = y - drawerTouchStart.y;
      if (Math.abs(delta) < 25) return;
      if (event.cancelable) event.preventDefault();
      moveDrawer(delta);
      drawerTouchStart = null;
    },
    { passive: false }
  );
  drawer.addEventListener('touchend', () => {
    drawerTouchStart = null;
  });
  drawer.addEventListener('touchcancel', () => {
    drawerTouchStart = null;
  });

  return { drawer, setDrawerState };
}
