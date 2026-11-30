'use strict';
const ToolExpiryUI = (() => {
  const MANAGERS = new Set(['张铮', '刘岸晓', '吕光照', '魏坤']);
  const DAY = 86400000;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[character]));
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
  const daysBetween = (left, right) => Math.round((Date.parse(left + 'T00:00:00Z') - Date.parse(right + 'T00:00:00Z')) / DAY);
  let instanceSerial = 0;

  function create(options) {
    const {api, getSession, showDialog, closeDialog, toast, onSummary} = options;
    const demoMode = typeof document !== 'undefined' && document.body?.dataset?.appBase === '/demo';
    const instance = 'tool-expiry-' + (++instanceSerial);
    let owner = null, epoch = 0, mountNode = null, lastHome = null, cache = null, error = '', loading = false;
    let readFlight = null, readSerial = 0, readDeleted = false, timer = null, dialog = null, dialogSerial = 0;
    let ledgerFilter = 'all', ledgerSearch = '', includeDeleted = false, mutation = null;
    const forms = new Map();

    function context() {
      const session = getSession();
      return session?.user?.user_key ? {user: session.user.user_key, authVersion: session.authVersion} : null;
    }
    const same = (left, right) => !!left && !!right && left.user === right.user && left.authVersion === right.authVersion;
    const current = (ctx, generation) => same(ctx, context()) && same(ctx, owner) && generation === epoch;
    function ownedDialog() {
      if (!dialog || dialog.root.open === false) return null;
      const marker = dialog.root.querySelector('[data-tool-expiry-view]');
      return marker?.getAttribute('data-tool-expiry-view') === dialog.token ? dialog.root : null;
    }
    function stopTimer() { if (timer !== null) clearInterval(timer); timer = null; }
    function clearState() {
      if (ownedDialog()) closeDialog();
      stopTimer();
      lastHome = null; if (mountNode) mountNode.innerHTML = '';
      owner = null; epoch++; cache = null; error = ''; loading = false; readFlight = null;
      includeDeleted = false; ledgerFilter = 'all'; ledgerSearch = ''; mutation = null; dialog = null;
      forms.clear();
    }
    function sessionContext() {
      const ctx = context();
      if (!same(ctx, owner)) { clearState(); owner = ctx; }
      return ctx;
    }
    function topLevel() { try { return window.top === window.self; } catch { return false; } }
    function canManage() { return !!cache?.canManage && same(owner, context()) && MANAGERS.has(owner.user) && topLevel(); }
    function today() {
      if (cache) return new Date(cache.serverMs + Math.max(0, Date.now() - cache.receivedAt) + 8 * 3600000).toISOString().slice(0, 10);
      return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    }
    function stateOf(item) {
      if (item.deleted_at) return {key: 'deleted', text: '已删除', tone: 'neutral', days: null};
      if (item.taken_on) {
        const delta = daysBetween(item.taken_on, item.expires_on);
        return {key: 'taken', text: '已取走', timing: delta < 0 ? '到期前取走' : delta === 0 ? '到期当天取走' : '到期后取走', tone: 'taken', days: null};
      }
      const days = daysBetween(item.expires_on, today());
      return days < 0 ? {key: 'expired', text: '已过期 ' + (-days) + ' 天', tone: 'red', days}
        : days === 0 ? {key: 'due_today', text: '今天到期', tone: 'red', days}
        : days <= 7 ? {key: 'due_soon', text: '还有 ' + days + ' 天到期', tone: 'amber', days}
        : {key: 'normal', text: '还有 ' + days + ' 天到期', tone: 'neutral', days};
    }
    function items() { return cache?.items || []; }
    function urgentItems() { return items().filter(item => ['expired', 'due_today', 'due_soon'].includes(stateOf(item).key)).sort((left, right) => daysBetween(left.expires_on, right.expires_on) || left.id.localeCompare(right.id)); }
    const findItem = id => items().find(item => item.id === id);
    const formCurrent = form => current(form.ctx, form.generation) && forms.get(form.key) === form;
    function invalidateRead() { readSerial++; readFlight = null; loading = false; }
    function itemDetails(item, status) {
      return `<p class="tool-expiry-meta">${item.code ? '编号：' + escape(item.code) + ' · ' : ''}${item.location ? '位置：' + escape(item.location) + ' · ' : ''}到期：${escape(item.expires_on)}</p>${item.taken_on ? `<p class="tool-expiry-taken">${escape(item.taken_on)} · ${escape(item.taken_person)} · ${escape(status.timing || '已取走')}</p>` : ''}${item.note ? `<p class="tool-expiry-note">${escape(item.note)}</p>` : ''}`;
    }
    function homeItemHTML(item) {
      const status = stateOf(item);
      return `<details class="tool-expiry-item tool-expiry-${status.tone}" data-tool-home-item="${escape(item.id)}"><summary class="tool-expiry-summary"><strong>${escape(item.name)}</strong><span class="tool-expiry-state">${escape(status.timing || status.text)}</span></summary>${itemDetails(item, status)}</details>`;
    }
    function itemHTML(item, actions = false) {
      const status = stateOf(item);
      const buttons = !actions || !canManage() ? '' : item.deleted_at
        ? `<button type="button" data-tool-action="restore" data-tool-id="${escape(item.id)}">恢复记录</button>`
        : `<button type="button" data-tool-action="edit" data-tool-id="${escape(item.id)}">编辑</button>${item.taken_on ? `<button type="button" data-tool-action="untake" data-tool-id="${escape(item.id)}">撤销取走</button>` : `<button type="button" data-tool-action="take" data-tool-id="${escape(item.id)}">标记已取走</button>`}<button type="button" class="danger" data-tool-action="delete" data-tool-id="${escape(item.id)}">删除</button>`;
      return `<article class="tool-expiry-item tool-expiry-${status.tone}"><div class="tool-expiry-itemhead"><h3>${escape(item.name)}</h3><span class="tool-expiry-state">${escape(status.text)}</span></div>${itemDetails(item, status)}${buttons ? `<div class="tool-expiry-actions">${buttons}</div>` : ''}</article>`;
    }
    function bindActions(root) {
      root.querySelectorAll('[data-tool-action]').forEach(button => {
        button.disabled = !!mutation;
        button.onclick = () => {
          sessionContext();
          if (!canManage() || mutation) return;
          const item = findItem(button.getAttribute('data-tool-id'));
          if (item) openForm(button.getAttribute('data-tool-action'), item);
        };
      });
    }
    function renderHome() {
      if (!mountNode || !same(owner, context())) return;
      const urgent = urgentItems(), recent = items().filter(item => !item.deleted_at && item.taken_on).sort((left, right) => right.taken_on.localeCompare(left.taken_on) || String(right.updated_at).localeCompare(String(left.updated_at))).slice(0, 2);
      if (typeof onSummary === 'function') onSummary({count:urgent.length, error:!!error, loading:!cache&&!error});
      const emptyText = items().some(item => !item.deleted_at) ? '当前台账没有7天内到期或已过期的在用工具。' : demoMode ? '工具台账尚未登记。由演示管理员登记后，全员可在这里查看提醒。' : '工具台账尚未登记。由张铮、刘岸晓、吕光照、魏坤登记后，全员可在这里查看提醒。';
      const html = `<section class="tool-expiry-home no-print" aria-label="工具到期提醒"><div class="tool-expiry-heading"><div><h2>工具到期提醒${cache && urgent.length ? `<span class="tool-expiry-count">${urgent.length} 项需关注</span>` : ''}</h2><p class="small muted">按北京时间今天 ${escape(today())} 计算，与点检日期筛选无关。</p></div><div class="tool-expiry-actions"><button type="button" data-tool-open>查看全部台账${cache ? '（' + items().filter(item => !item.deleted_at).length + '）' : ''}</button>${canManage() ? `<button type="button" class="primary" data-tool-new${mutation ? ' disabled' : ''}>新增工具</button>` : ''}</div></div>${mutation ? '<p class="small muted" role="status">正在保存工具台账，请稍候。</p>' : ''}${error ? `<div class="tool-expiry-feedback error" role="status">${escape(error)}${cache ? '。正在显示上次成功读取的台账，可能有更新尚未同步。' : '，暂时无法判断到期情况。'}<button type="button" data-tool-refresh>重新读取</button></div>` : ''}${!cache ? `<p class="tool-expiry-empty" role="status">${loading ? '正在读取工具到期信息…' : '工具到期信息尚未读取。'}</p>` : urgent.length ? `<div class="tool-expiry-alerts">${urgent.slice(0, 5).map(homeItemHTML).join('')}</div>${urgent.length > 5 ? `<p class="small muted">这里只显示最紧急的 5 项，其余 ${urgent.length - 5} 项请查看全部台账。</p>` : ''}` : `<p class="tool-expiry-empty">${emptyText}</p>`}${recent.length ? `<div class="tool-expiry-recent"><h3>最近已取走</h3>${recent.map(homeItemHTML).join('')}</div>` : ''}</section>`;
      if (lastHome?.node === mountNode && lastHome.html === html) return;
      const openItems = new Set();
      let focusedItem = null;
      for (const row of mountNode.querySelectorAll('[data-tool-home-item]')) {
        const id = row.getAttribute('data-tool-home-item');
        if (row.open) openItems.add(id);
        if (row.contains?.(document.activeElement)) focusedItem = id;
      }
      mountNode.innerHTML = html;
      lastHome = {node: mountNode, html};
      for (const row of mountNode.querySelectorAll('[data-tool-home-item]')) {
        const id = row.getAttribute('data-tool-home-item');
        row.open = openItems.has(id);
        if (id === focusedItem) row.querySelector('summary')?.focus({preventScroll: true});
      }
      mountNode.querySelector('[data-tool-open]').onclick = () => open();
      const add = mountNode.querySelector('[data-tool-new]'); if (add) add.onclick = () => openForm('new');
      const retry = mountNode.querySelector('[data-tool-refresh]'); if (retry) retry.onclick = () => refresh();
    }
    function render() {
      renderHome();
      if (ownedDialog() && dialog.kind === 'ledger') updateLedger();
    }
    function parseData(data) {
      if (!data || !Array.isArray(data.items) || !validDate(data.today) || !Number.isFinite(Date.parse(data.server_time))) throw Error('工具台账返回内容不完整');
      const ids = new Set();
      for (const item of data.items) {
        if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) || typeof item.name !== 'string' || !validDate(item.expires_on) || !Number.isInteger(item.version) || item.version < 1 || item.taken_on && !validDate(item.taken_on)) throw Error('工具台账记录格式异常');
        ids.add(item.id);
      }
      return {items: data.items.map(item => ({...item})), canManage: data.can_manage === true, serverMs: Date.parse(data.server_time), receivedAt: Date.now()};
    }
    function refresh() {
      const ctx = sessionContext();
      if (!ctx) return Promise.resolve(false);
      const deleted = includeDeleted && canManage();
      if (readFlight) return deleted && !readDeleted ? readFlight.then(() => same(ctx, context()) ? refresh() : false) : readFlight;
      const generation = epoch, serial = ++readSerial;
      readDeleted = deleted;
      loading = true; render();
      const flight = (async () => {
        try {
          const data = await api('/api/tool-expiry' + (deleted ? '?include_deleted=1' : ''), undefined, ctx);
          if (!current(ctx, generation) || serial !== readSerial) return false;
          cache = parseData(data); error = ''; return true;
        } catch (failure) {
          if (current(ctx, generation) && !failure.obsolete) error = failure.message || '暂时连接不上工具台账';
          return false;
        } finally {
          if (current(ctx, generation) && serial === readSerial) { loading = false; readFlight = null; render(); }
        }
      })();
      readFlight = flight;
      return flight;
    }
    function showOwned(html, kind, formKey) {
      const token = instance + ':' + (++dialogSerial);
      showDialog(`<section class="tool-expiry-view" data-tool-expiry-view="${token}">${html}</section>`, true);
      const root = document.querySelector('#dialog');
      dialog = {root, token, kind, formKey};
      return root;
    }
    function visibleItems() {
      return items().filter(item => {
        const status = stateOf(item).key;
        if (ledgerFilter === 'deleted' ? status !== 'deleted' : status === 'deleted') return false;
        if (ledgerFilter === 'soon' && !['due_today', 'due_soon'].includes(status)) return false;
        if (ledgerFilter === 'expired' && status !== 'expired') return false;
        if (ledgerFilter === 'taken' && status !== 'taken') return false;
        return !ledgerSearch.trim() || `${item.name} ${item.code || ''} ${item.location || ''} ${item.note || ''} ${item.taken_person || ''}`.toLowerCase().includes(ledgerSearch.trim().toLowerCase());
      }).sort((left, right) => left.expires_on.localeCompare(right.expires_on) || left.id.localeCompare(right.id));
    }
    function updateLedger() {
      const root = ownedDialog(); if (!root || dialog.kind !== 'ledger') return;
      const add = root.querySelector('[data-tool-new]'); if (add) { add.hidden = !canManage(); add.disabled = !!mutation; }
      const deleted = root.querySelector('[value="deleted"]'); if (deleted) { deleted.hidden = !canManage(); deleted.disabled = !canManage(); }
      if (ledgerFilter === 'deleted' && !canManage()) { ledgerFilter = 'all'; root.querySelector('[data-tool-filter]').value = 'all'; }
      const status = root.querySelector('[data-tool-ledger-status]'), list = root.querySelector('[data-tool-ledger-list]');
      const visible = visibleItems();
      status.textContent = (loading ? '正在更新… ' : '') + (error ? error + '；' : '') + (!cache ? '尚无已读取的台账，不能判断是否到期。' : `按今天 ${today()} 计算，当前显示 ${visible.length} 项。`);
      list.innerHTML = visible.length ? visible.map(item => itemHTML(item, true)).join('') : `<p class="tool-expiry-empty">${cache ? '没有符合当前筛选的工具记录。' : '请重新读取台账。'}</p>`;
      bindActions(root);
    }
    function showLedger() {
      if (ledgerFilter === 'deleted' && canManage()) includeDeleted = true;
      const root = showOwned(`<div class="tool-expiry-heading"><div><h2>工具到期台账</h2><p class="small muted">已取走记录保留查询，不再参与到期警报。</p></div>${canManage() ? '<button type="button" class="primary" data-tool-new>新增工具</button>' : ''}</div><div class="tool-expiry-ledger-controls"><input type="search" data-tool-search aria-label="搜索工具名称编号位置或取走人" placeholder="搜索工具、编号、位置、取走人" value="${escape(ledgerSearch)}"><select data-tool-filter aria-label="筛选工具记录"><option value="all">全部台账</option><option value="soon">7天内到期（含今天）</option><option value="expired">已过期</option><option value="taken">已取走</option>${canManage() ? '<option value="deleted">已删除（可恢复）</option>' : ''}</select></div><p class="small muted" data-tool-ledger-status role="status" aria-live="polite"></p><div class="tool-expiry-ledger" data-tool-ledger-list></div><div class="tool-expiry-dialog-footer"><button type="button" data-tool-refresh>刷新台账</button><button type="button" data-close>关闭</button></div>`, 'ledger');
      const select = root.querySelector('[data-tool-filter]'); select.value = ledgerFilter;
      select.onchange = async () => {
        ledgerFilter = select.value;
        if (ledgerFilter === 'deleted' && canManage()) { includeDeleted = true; await refresh(); }
        updateLedger();
      };
      root.querySelector('[data-tool-search]').oninput = event => { ledgerSearch = event.target.value; updateLedger(); };
      root.querySelector('[data-tool-refresh]').onclick = () => refresh();
      const add = root.querySelector('[data-tool-new]'); if (add) add.onclick = () => openForm('new');
      updateLedger();
    }
    function open() {
      if (!sessionContext()) return;
      ledgerFilter = 'all'; ledgerSearch = ''; showLedger();
      if (!cache && !readFlight) refresh();
    }
    function formValues(item) { return {name: item?.name || '', code: item?.code || '', location: item?.location || '', expires_on: item?.expires_on || '', note: item?.note || ''}; }
    function openForm(kind, item) {
      if (!sessionContext() || !canManage() || mutation) return;
      const key = kind === 'new' ? 'new' : kind + ':' + item.id;
      let form = forms.get(key);
      if (!form) {
        form = {key, kind, ctx: {...owner}, generation: epoch, id: item?.id, version: item?.version, values: kind === 'take' ? {taken_on: today(), taken_person: getSession().user.name || ''} : formValues(item), clientId: kind === 'new' ? makeClientId() : null, busy: false, pending: null, error: '', conflict: null, latestNotice: null};
        forms.set(key, form);
      } else if (item && item.version !== form.version && !form.pending) form.conflict = item;
      renderForm(form);
    }
    function makeClientId() {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') return Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
      throw Error('浏览器暂不支持安全创建标识，请换用系统浏览器');
    }
    const labels = {new: '新增工具', edit: '编辑工具', take: '标记已取走', untake: '撤销取走', delete: '删除工具记录', restore: '恢复工具记录'};
    function latestHTML(item) {
      return `<div class="tool-expiry-latest"><b>服务器最新记录（版本 ${escape(item.version)}）</b><p>${escape(item.name)} · ${escape(item.code || '无编号')} · ${escape(item.location || '未填位置')}<br>到期 ${escape(item.expires_on)} · ${escape(stateOf(item).text)}${item.taken_on ? '<br>取走 ' + escape(item.taken_on) + ' · ' + escape(item.taken_person) : ''}${item.note ? '<br>备注：' + escape(item.note) : ''}</p></div>`;
    }
    function inputHTML(name, label, type, limit, required, value) {
      return `<label for="tool-expiry-${name}">${label}</label><input id="tool-expiry-${name}" data-tool-field="${name}" type="${type}" ${limit ? `maxlength="${limit}"` : ''} ${required ? 'required' : ''} value="${escape(value)}">`;
    }
    function collectInputs(form) {
      const root = ownedDialog();
      if (!formCurrent(form) || form.busy || form.pending || form.conflict || !root || dialog.kind !== 'form' || dialog.formKey !== form.key) return;
      root.querySelectorAll('[data-tool-field]').forEach(input => { form.values[input.getAttribute('data-tool-field')] = input.value; });
    }
    function renderForm(form) {
      if (!formCurrent(form)) return;
      const editable = form.kind === 'new' || form.kind === 'edit', taking = form.kind === 'take';
      const details = editable ? `<div class="tool-expiry-formgrid"><div>${inputHTML('name', '工具名称', 'text', 120, true, form.values.name)}</div><div>${inputHTML('code', '工具编号（可选）', 'text', 80, false, form.values.code)}</div><div>${inputHTML('location', '存放位置（可选）', 'text', 120, false, form.values.location)}</div><div>${inputHTML('expires_on', '到期日期', 'date', 0, true, form.values.expires_on)}</div></div><label for="tool-expiry-note">备注（可选）</label><textarea id="tool-expiry-note" data-tool-field="note" maxlength="500">${escape(form.values.note)}</textarea>`
        : taking ? `<div class="tool-expiry-formgrid"><div>${inputHTML('taken_on', '取走日期', 'date', 0, true, form.values.taken_on)}</div><div>${inputHTML('taken_person', '取走人', 'text', 120, true, form.values.taken_person)}</div></div>`
        : `<p>${form.kind === 'untake' ? '撤销后，工具重新按到期日期参与提醒。' : form.kind === 'delete' ? '删除后不再提醒，原记录保留，可从“已删除”恢复。' : '恢复原记录，取走日期和人员会保留。'}请核对后确认。</p>`;
      const item = findItem(form.id);
      const latest = form.conflict;
      const canRecheck = latest && form.kind !== 'new' && (form.kind === 'restore' ? !!latest.deleted_at : !latest.deleted_at && (form.kind !== 'take' || !latest.taken_on) && (form.kind !== 'untake' || !!latest.taken_on));
      const conflict = latest ? `<section class="tool-expiry-conflict" role="alert"><b>记录已变化，本次内容尚未覆盖服务器</b>${latestHTML(latest)}<div class="tool-expiry-actions"><button type="button" data-tool-latest>查看最新台账</button>${canRecheck ? `<button type="button" data-tool-keep>${editable || taking ? '保留输入，按最新版本重新核对' : '按最新记录重新核对'}</button>${editable ? '<button type="button" data-tool-adopt>载入最新内容</button>' : ''}` : ''}${form.pending && matchesPending(latest, form.pending) ? '<button type="button" data-tool-confirm-result>确认当前结果</button>' : ''}</div></section>` : '';
      const root = showOwned(`<h2>${labels[form.kind]}</h2>${item && !editable ? itemHTML(item) : ''}<p class="small muted">${editable ? '填写日期后系统按真实今天提醒，保存工具不会提交任何点检任务。' : '仅维护此条工具台账，不改变点检任务。'}</p><form data-tool-form>${details}<div data-tool-form-feedback role="status" aria-live="polite" class="tool-expiry-feedback${form.error ? ' error' : ''}">${escape(form.error || (form.busy ? '正在保存，请稍候…' : form.pending ? '上次保存结果尚未确认。原内容已保留，请重试确认，不要重复新建。' : ''))}</div>${conflict}${form.latestNotice ? latestHTML(form.latestNotice) : ''}<div class="tool-expiry-dialog-footer"><button type="button" data-tool-back>返回台账（保留输入）</button><button type="submit" class="primary" data-tool-submit>${form.busy ? '正在保存…' : form.pending ? '重试确认保存' : editable ? '保存工具' : '确认' + labels[form.kind]}</button></div></form>`, 'form', form.key);
      root.querySelectorAll('[data-tool-field]').forEach(input => { const name = input.getAttribute('data-tool-field'); input.value = form.values[name]; input.disabled = form.busy || !!form.pending || !!form.conflict || !canManage(); input.onchange = input.oninput = () => { if (!form.busy && !form.pending && !form.conflict) form.values[name] = input.value; }; });
      const button = root.querySelector('[data-tool-submit]'); button.disabled = form.busy || !!mutation || !!form.conflict || !canManage();
      root.querySelector('[data-tool-form]').onsubmit = event => { event.preventDefault(); return submitForm(form); };
      root.querySelector('[data-tool-back]').onclick = () => { if (formCurrent(form)) { collectInputs(form); showLedger(); } };
      const latestButton = root.querySelector('[data-tool-latest]'); if (latestButton) latestButton.onclick = () => { if (!formCurrent(form)) return; putItem(form.conflict); ledgerFilter = form.conflict.deleted_at ? 'deleted' : 'all'; showLedger(); };
      const keep = root.querySelector('[data-tool-keep]'); if (keep) keep.onclick = () => { if (!formCurrent(form)) return; form.version = form.conflict.version; form.latestNotice = form.conflict; form.conflict = null; form.pending = null; form.error = '输入已保留。请与下方最新记录核对，再手动保存。'; renderForm(form); };
      const adopt = root.querySelector('[data-tool-adopt]'); if (adopt) adopt.onclick = () => { if (!formCurrent(form)) return; form.values = formValues(form.conflict); form.version = form.conflict.version; form.conflict = null; form.pending = null; form.error = ''; form.latestNotice = null; renderForm(form); };
      const confirm = root.querySelector('[data-tool-confirm-result]'); if (confirm) confirm.onclick = () => finishForm(form, form.conflict, '已核对当前记录，未再次写入');
    }
    function bodyFor(form) {
      if (form.kind === 'new' || form.kind === 'edit') {
        const values = Object.fromEntries(Object.entries(form.values).map(([key, value]) => [key, String(value).trim()]));
        if (!values.name || values.name.length > 120 || values.code.length > 80 || values.location.length > 120 || values.note.length > 500 || !validDate(values.expires_on)) throw Error('请填写工具名称和真实到期日期，并检查字数限制');
        return {...(form.kind === 'new' ? {client_id: form.clientId} : {id: form.id, expected_version: form.version}), ...values};
      }
      if (form.kind === 'take') {
        const person = form.values.taken_person.trim();
        if (!validDate(form.values.taken_on) || form.values.taken_on > today() || !person || person.length > 120) throw Error('请填写不晚于今天的取走日期和取走人');
        return {id: form.id, expected_version: form.version, taken_on: form.values.taken_on, taken_person: person};
      }
      return {id: form.id, expected_version: form.version};
    }
    function putItem(item) {
      if (!cache || !item) return;
      const index = cache.items.findIndex(existing => existing.id === item.id);
      if (index === -1) cache.items.push({...item}); else cache.items[index] = {...item};
    }
    function matchesPending(item, pending) {
      const {kind, body} = pending;
      if (kind === 'new' || kind === 'edit') return !item.deleted_at && ['name', 'code', 'location', 'expires_on', 'note'].every(key => String(item[key] || '') === body[key]);
      if (kind === 'take') return !item.deleted_at && item.taken_on === body.taken_on && item.taken_person === body.taken_person;
      if (kind === 'untake') return !item.deleted_at && !item.taken_on;
      return kind === 'delete' ? !!item.deleted_at : !item.deleted_at;
    }
    function finishForm(form, item, message) {
      if (!formCurrent(form)) return;
      putItem(item); forms.delete(form.key); form.pending = null; form.conflict = null;
      renderHome();
      if (ownedDialog() && dialog.kind === 'form' && dialog.formKey === form.key) { ledgerFilter = item?.deleted_at ? 'deleted' : form.kind === 'take' ? 'taken' : 'all'; ledgerSearch = ''; showLedger(); }
      toast(message || '工具台账已保存');
    }
    async function submitForm(form) {
      const ctx = sessionContext(), generation = epoch;
      if (!ctx || !formCurrent(form) || !canManage() || mutation || form.busy || form.conflict) return;
      collectInputs(form);
      let pending;
      try { pending = form.pending || {kind: form.kind, body: bodyFor(form)}; }
      catch (failure) { form.error = failure.message; renderForm(form); return; }
      form.pending = pending; form.busy = true; form.error = '';
      mutation = form; renderHome(); renderForm(form);
      try {
        const operation = form.kind === 'new' || form.kind === 'edit' ? 'save' : form.kind;
        const response = await api('/api/tool-expiry/' + operation, pending.body, ctx);
        if (!current(ctx, generation)) return;
        if (response?.ok !== true || !response.item) throw Error('保存结果尚未确认，请重试确认');
        invalidateRead();
        form.busy = false; mutation = null;
        finishForm(form, response.item, response.replayed ? '已确认上次保存，没有重复新建' : '工具台账已保存');
        await refresh();
      } catch (failure) {
        if (!current(ctx, generation) || failure.obsolete) return;
        form.busy = false; mutation = null;
        const latest = failure.data?.item;
        if (failure.status === 409 && latest) {
          invalidateRead();
          putItem(latest); form.conflict = latest;
          form.error = '记录已被更新，请先核对最新内容；不会自动覆盖。';
        } else if (failure.status) {
          form.pending = null;
          if (failure.status === 403) cache.canManage = false;
          form.error = failure.message || '保存未成功，输入已保留';
        } else form.error = (failure.message || '连接暂时失败') + '。原输入和本次请求已保留，请点击“重试确认保存”。';
        renderHome();
        if (ownedDialog() && dialog.kind === 'form' && dialog.formKey === form.key) renderForm(form);
      } finally {
        if (current(ctx, generation)) { form.busy = false; if (mutation === form) mutation = null; }
      }
    }
    function mount(target) {
      sessionContext();
      mountNode = typeof target === 'string' ? document.querySelector(target) : target;
      renderHome();
      if (mountNode && timer === null) timer = setInterval(() => { if (same(owner, context())) render(); }, 60000);
    }
    function unmount() { if (typeof onSummary === 'function') onSummary(null); lastHome = null; if (mountNode) mountNode.innerHTML = ''; mountNode = null; stopTimer(); }
    function reset() { if (typeof onSummary === 'function') onSummary(null); clearState(); mountNode = null; }
    return Object.freeze({mount, unmount, refresh, reset, open});
  }
  return Object.freeze({create});
})();
