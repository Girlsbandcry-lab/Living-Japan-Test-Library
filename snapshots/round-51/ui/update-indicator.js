// LJ-UPDATE-INDICATOR: the dots annotate each layout's existing controls and preserve their actions.
export function mountUpdateIndicator(ui) {
  const notices = ui.bridge.updateNotices;
  const hosts = document.querySelectorAll('.brand7,.top .lily,#settingsButton,.tools7 button[title="设置"]');
  const badges = Array.from(hosts, host => {
    const dot = document.createElement('span');
    dot.className = 'lj-update-indicator';
    dot.setAttribute('data-lj-update-indicator', '');
    dot.setAttribute('aria-hidden', 'true');
    host.append(dot);
    return {host, dot};
  });
  function render({kind = 'none'} = {}) {
    const label = {program:'本体程序可更新', packs:'地区资料包可更新', both:'本体与地区资料包均可更新', reloading:'本体已更新，正在刷新页面'}[kind];
    for (const {host, dot} of badges) {
      dot.hidden = !label;
      dot.dataset.updateTrack = kind;
      dot.title = label || '';
      if (label) host.setAttribute('aria-description', label);
      else host.removeAttribute('aria-description');
    }
  }
  render(notices?.getState());
  const stop = notices?.subscribe(render);
  return {destroy() {
    stop?.();
    for (const {host, dot} of badges) { host.removeAttribute('aria-description'); dot.remove(); }
  }};
}
