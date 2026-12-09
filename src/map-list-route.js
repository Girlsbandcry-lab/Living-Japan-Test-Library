export function updateListRouteButtons(host, endpoints, entityForId) {
  if (!host || !endpoints) return;
  for (const button of host.querySelectorAll('[data-list-endpoint]')) {
    const kind=button.dataset.listEndpoint, entity=entityForId(button.dataset.rowId);
    const active=Boolean(entity && endpoints[kind]?.id===entity.id);
    button.disabled=!entity || Boolean(endpoints.board || endpoints.isAdmin?.(entity));
    if (active && !button.disabled) button.dataset.clearReady='true';
    else delete button.dataset.clearReady;
    button.textContent=active?'✓':kind==='origin'?'起':'终';
    button.setAttribute('aria-pressed',String(active));
    const role=kind==='origin'?'起点':'终点';
    button.title=(active?'取消':'设为')+role+' · '+(entity?.name||entity?.n||'');
    button.setAttribute('aria-label',button.title);
  }
}
