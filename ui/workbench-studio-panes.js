const panes = [
  ['sources', '取材设置'],
  ['discussion', '讨论与清单'],
  ['staging', '待审草稿'],
];
const lastPane = new WeakMap();
let mountId = 0;

// Round60C: 窄窗切栏沿用同一份参谋工作区与草稿。
export function mountStudioPanes(host, draft) {
  const grid = host.querySelector('.wb-ai-studio-grid');
  if (!grid) return;
  const panels = [...grid.children];
  const doc = host.ownerDocument;
  const nav = doc.createElement('div');
  nav.className = 'wb-studio-pane-tabs';
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', '参谋工作区');
  const id = ++mountId;
  const buttons = panes.map(([key, title], index) => {
    const panel = panels[index];
    panel.dataset.studioPanel = key;
    panel.id = 'wb-studio-' + id + '-' + key;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'wb-btn';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panel.id);
    button.dataset.studioPane = key;
    button.textContent = title;
    nav.append(button);
    return button;
  });
  function select(key) {
    lastPane.set(draft, key);
    buttons.forEach((button, index) => {
      const active = button.dataset.studioPane === key;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      panels[index].classList.toggle('is-studio-selected', active);
    });
  }
  nav.addEventListener('click', event => {
    const button = event.target.closest('[data-studio-pane]');
    if (button) select(button.dataset.studioPane);
  });
  nav.addEventListener('keydown', event => {
    const index = buttons.indexOf(event.target);
    const next = {ArrowLeft:(index + buttons.length - 1) % buttons.length,
      ArrowRight:(index + 1) % buttons.length, Home:0, End:buttons.length - 1}[event.key];
    if (index < 0 || next === undefined) return;
    event.preventDefault();
    select(buttons[next].dataset.studioPane);
    buttons[next].focus();
  });
  select(lastPane.get(draft) || 'discussion');
  grid.before(nav);
}
