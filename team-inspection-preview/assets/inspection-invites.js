'use strict';
const InspectionInvitesUI = (() => {
  const base = '/api/inspection-invites';
  const labels = {pending:'待处理', accepted:'已接受', declined:'已拒绝', expired:'当前已失效'};
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const same = (left, right) => !!left && !!right && left.user === right.user && left.authVersion === right.authVersion;

  function createSender({api, storageKey, storage, newId, current}) {
    const pending = new Map();
    const active = new Set();
    const key = (ctx, instance) => storageKey('inspection-invite:' + JSON.stringify([ctx.user, instance]));
    function get(ctx, instance) {
      const id = key(ctx, instance);
      if (pending.has(id)) return pending.get(id);
      try {
        const saved = JSON.parse(storage.getItem(id));
        if (saved?.instance === instance && typeof saved.invitee === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(saved.client_id)) {
          pending.set(id, saved);
          return saved;
        }
      } catch {}
      return null;
    }
    function keep(id, payload) {
      if (payload) pending.set(id, payload);
      else pending.delete(id);
      try {
        if (payload) storage.setItem(id, JSON.stringify(payload));
        else storage.removeItem(id);
      } catch {}
    }
    async function send(ctx, instance, invitee) {
      if (!current(ctx)) return null;
      const id = key(ctx, instance);
      if (active.has(id)) throw Error('邀请正在发送，请稍候');
      const payload = get(ctx, instance) || {instance, invitee, client_id:newId()};
      keep(id, payload);
      active.add(id);
      try {
        const result = await api(base + '/send', payload, ctx);
        if (!current(ctx)) return null;
        if (result?.ok !== true || !result.invitation?.id) throw Error('邀请结果尚未确认，请重试原请求');
        keep(id, null);
        return result;
      } catch (error) {
        if (!current(ctx)) return null;
        if ([400,403,404,409,422].includes(error.status)) keep(id, null);
        throw error;
      } finally {
        active.delete(id);
      }
    }
    return {get, send};
  }

  function create({api, getSession, showDialog, closeDialog, toast, reloadTasks, storageKey = key => key}) {
    let mountNode, cache, owner, serial = 0;
    const context = () => {
      const session = getSession();
      return session?.user?.user_key ? {user:session.user.user_key, authVersion:session.authVersion} : null;
    };
    const current = ctx => same(ctx, context());
    const sender = createSender({api, storageKey, current,
      storage:{getItem:key=>sessionStorage.getItem(key),setItem:(key,value)=>sessionStorage.setItem(key,value),removeItem:key=>sessionStorage.removeItem(key)},
      newId:()=>crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,'0')).join('')});
    const lookup = selector => document.querySelector(selector);
    const present = (ctx, selector, node) => current(ctx) && lookup(selector) === node && !!lookup('#dialog')?.open;

    function paint() {
      if (!mountNode?.isConnected || !context()) return;
      const data = current(owner) ? cache : null;
      const unread = Number(data?.unread_count) || 0, pending = Number(data?.pending_count) || 0;
      mountNode.innerHTML = `<button type="button" data-invite-notifications>临时点检邀请${unread ? ` · ${unread}条未读` : ''}${pending ? ` · ${pending}条待处理` : ''}</button>`;
      mountNode.querySelector('[data-invite-notifications]').onclick = openNotifications;
    }

    async function refresh() {
      const ctx = context();
      if (!ctx) return null;
      const request = ++serial;
      try {
        const data = await api(base, undefined, ctx);
        if (!current(ctx) || request !== serial) return null;
        owner = ctx;
        cache = data;
        paint();
        return data;
      } catch {
        return null;
      }
    }

    function mount(node) {
      mountNode = node;
      paint();
    }

    function renderNotifications(panel, data, ctx) {
      const card = (item, incoming) => `<article class="task"><h3>${esc(item.task_name)}</h3><p>${incoming ? '来自' : '发给'} ${esc((incoming ? item.inviter : item.invitee)?.name)} · ${esc(item.day)} · ${esc(labels[item.state] || item.state)}</p>${incoming && item.can_respond ? `<div class="row actions"><button type="button" class="primary" data-invite-action="accept" data-id="${esc(item.id)}">接受</button><button type="button" data-invite-action="decline" data-id="${esc(item.id)}">拒绝</button>${item.read_at ? '' : `<button type="button" data-invite-action="read" data-id="${esc(item.id)}">标为已读</button>`}</div>` : ''}</article>`;
      panel.innerHTML = `<p class="muted">接受后可执行邀请中的当日项目。</p><h3>收到的邀请</h3>${data.incoming?.map(item=>card(item,true)).join('') || '<p class="muted">今天还没有收到邀请。</p>'}<h3>发出的邀请</h3>${data.outgoing?.map(item=>card(item,false)).join('') || '<p class="muted">今天还没有发出邀请。</p>'}`;
      panel.querySelectorAll('[data-invite-action]').forEach(button => button.onclick = async () => {
        if (!present(ctx, '#inspection-invite-inbox', panel)) return;
        const action = button.dataset.inviteAction, id = button.dataset.id;
        const buttons = [...button.closest('article').querySelectorAll('button')];
        buttons.forEach(item => item.disabled = true);
        try {
          await api(base + (action === 'read' ? '/read' : '/respond'), action === 'read' ? {id} : {id,decision:action}, ctx);
          if (!current(ctx)) return;
          if (action === 'accept' && present(ctx, '#inspection-invite-inbox', panel)) {
            closeDialog();
            toast('已接受邀请，可查看当天点检');
            void reloadTasks();
          }
          const next = await refresh();
          if (next && present(ctx, '#inspection-invite-inbox', panel)) renderNotifications(panel, next, ctx);
        } catch (error) {
          if (!present(ctx, '#inspection-invite-inbox', panel)) return;
          toast(error.message);
          if (error.status === 409) {
            const next = await refresh();
            if (next && present(ctx, '#inspection-invite-inbox', panel)) renderNotifications(panel, next, ctx);
          }
        } finally {
          buttons.forEach(item => item.disabled = false);
        }
      });
    }

    async function openNotifications() {
      const ctx = context();
      if (!ctx) return;
      showDialog('<h2>临时点检邀请</h2><div id="inspection-invite-inbox" aria-live="polite">正在读取邀请…</div><button type="button" data-close>关闭</button>');
      const panel = lookup('#inspection-invite-inbox');
      if (current(owner) && cache) renderNotifications(panel, cache, ctx);
      const data = await refresh();
      if (!present(ctx, '#inspection-invite-inbox', panel)) return;
      if (data) renderNotifications(panel, data, ctx);
      else if (!current(owner) || !cache) panel.textContent = '暂时无法读取邀请，请关闭后重试。';
    }

    async function invite(instance, taskName) {
      const ctx = context();
      if (!ctx) return;
      showDialog(`<h2>邀请人员执行</h2><p>${esc(taskName)}</p><div id="inspection-invite-form">正在读取可邀请人员…</div><button type="button" data-close>关闭</button>`);
      const panel = lookup('#inspection-invite-form');
      let candidates = [];
      if (!sender.get(ctx, instance)) {
        try {
          const result = await api(base + '/candidates?instance=' + encodeURIComponent(instance), undefined, ctx);
          candidates = result.candidates || [];
        } catch (error) {
          if (present(ctx, '#inspection-invite-form', panel)) panel.textContent = error.message;
          return;
        }
      }
      function render() {
        if (!present(ctx, '#inspection-invite-form', panel)) return;
        const pending = sender.get(ctx, instance);
        if (!pending && !candidates.length) {
          panel.textContent = '当前没有可邀请的人员。';
          return;
        }
        const options = candidates.map(person=>`<option value="${esc(person.key)}">${esc(person.name)}</option>`).join('');
        panel.innerHTML = `<form><p class="muted">对方接受后获得此项目当天的执行权限。</p>${pending ? '<p>上次发送结果尚未确认。重试会确认同一份邀请。</p>' : `<label>被邀请人员<select name="invitee" required><option value="">请选择</option>${options}</select></label>`}<button type="submit" class="primary">${pending ? '重试原邀请' : '发送邀请'}</button></form>`;
        const form = panel.querySelector('form');
        form.onsubmit = async event => {
          event.preventDefault();
          if (!present(ctx, '#inspection-invite-form', panel)) return;
          const invitee = pending?.invitee || form.elements.invitee.value;
          if (!invitee) return;
          const button = form.querySelector('button');
          if (button.disabled) return;
          button.disabled = true;
          try {
            const reply = await sender.send(ctx, instance, invitee);
            if (!reply || !current(ctx)) return;
            if (present(ctx, '#inspection-invite-form', panel)) closeDialog();
            toast(reply.replayed ? '已确认原邀请状态' : '邀请已发送');
            void refresh();
          } catch (error) {
            if (present(ctx, '#inspection-invite-form', panel)) {
              render();
              toast(error.message);
            }
          }
        };
      }
      render();
    }

    return {mount, refresh, invite, openNotifications};
  }
  return {create, createSender};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = InspectionInvitesUI;
