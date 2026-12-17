// LJ-EXTENSION-UPDATE: 扩展更新只调用酒馆更新接口，用户保存独立保留。
export function createUpdateManager({ context, fetcher = globalThis.fetch, extensionName = 'Living-Japan-Test-Library', global: isGlobal, version, channel } = {}) {
  function matchesChannel(result) {
    if (!channel) return true;
    const remote = String(result.remoteUrl || '').replace(/\/$/, '').replace(/\.git$/i, '');
    return remote.toLowerCase() === channel.repo.toLowerCase() && result.currentBranchName === channel.branch;
  }
  const release = /^v?(\d{8}(?:\.\d+)?)$/i.exec(version || '');
  let scope, discovery, checking = null, state = { checking: false, available: false, supported: null, error: null, version: release ? 'v' + release[1] : null };
  let reportCheckErrors = false;
  const listeners = new Set(), getState = () => structuredClone(state);
  let updating;
  function publish(value) { state = { ...state, ...value }; for (const fn of listeners) { try { fn(getState()); } catch (error) { console.error('[活点地图] 程序更新状态订阅失败', error); } } }
  async function installationScope() {
    if (typeof isGlobal === 'boolean') return isGlobal ? 'global' : 'local';
    if (scope !== undefined) return scope;
    discovery ||= (async () => {
      const response = await fetcher('/api/extensions/discover', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error(`程序安装位置读取失败（${response.status}）`);
      const entries = await response.json();
      const matches = (Array.isArray(entries) ? entries : []).filter(entry => entry.name === `third-party/${extensionName}` || entry.name === extensionName);
      scope = matches.find(entry => entry.type === 'local')?.type || matches.find(entry => entry.type === 'global')?.type || null;
      return scope;
    })();
    try { return await discovery; } finally { discovery = null; }
  }
  async function request(action) {
    const installScope = await installationScope();
    if (!installScope) throw new Error('未找到可更新的程序安装信息');
    const response = await fetcher(`/api/extensions/${action}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(context?.getRequestHeaders?.() || {}) },
      body: JSON.stringify({ extensionName, global: installScope === 'global' }),
    });
    if (!response.ok) throw new Error(`扩展${action === 'update' ? '更新' : '检查'}失败（${response.status}）`);
    return response.json();
  }
  return {
    getState,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    check({ silent = false } = {}) {
      if (state.updating || state.reloadRequired) return Promise.resolve(getState());
      if (!silent) reportCheckErrors = true;
      if (checking) return checking;
      publish(silent ? { checking: true } : { checking: true, error: null });
      checking = Promise.resolve().then(async () => {
        try {
          const result = await installationScope() ? await request('version') : {};
          const supported = Boolean(result.currentCommitHash && result.remoteUrl && matchesChannel(result));
          publish({ ...result, supported, error: null, available: supported && result.isUpToDate === false });
        } catch (error) { if (reportCheckErrors) publish({ error: error.message }); throw error; }
        finally { checking = null; reportCheckErrors = false; publish({ checking: false }); }
        return getState();
      });
      return checking;
    },
    update() {
      if (updating) return updating;
      updating = Promise.resolve().then(async () => {
        if (checking) await checking.catch(() => {});
        if (channel && !matchesChannel(await request('version'))) throw new Error('当前安装来源与活点地图测试库不一致，未更新。');
        const result = await request('update');
        if (!result.shortCommitHash || typeof result.isUpToDate !== 'boolean') throw new Error('服务器未确认扩展更新结果');
        const reloadRequired = !result.isUpToDate;
        publish({ available: false, error: null, reloadRequired });
        return { ...result, reloadRequired };
      }).finally(() => {
        updating = null;
        publish({ updating: false });
      });
      publish({ updating: true, error: null });
      return updating;
    },
  };
}

export function inspectBuiltinChanges(container, manifest = {}) {
  const slots = manifest.slots || manifest.editableTextSlots?.slots || {};
  const records = container?.livingJapanTextOverrides?.records || {};
  const changedSlotKeys = [], missingSlotKeys = [];
  for (const [slotKey, record] of Object.entries(records)) {
    if (!slots[slotKey]) missingSlotKeys.push(slotKey);
    else if (record.baseBuiltinSha256 !== slots[slotKey].bodySha256) changedSlotKeys.push(slotKey);
  }
  return { dataVersion: manifest.dataVersion || manifest.version || null, changedSlotKeys, missingSlotKeys };
}
