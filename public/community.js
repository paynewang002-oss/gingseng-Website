(() => {
  const dataElement = document.getElementById('page-data');
  if (!dataElement) return;
  let data;
  try { data = JSON.parse(dataElement.textContent); } catch { return; }
  const copy = data.comments;
  if (!copy) return;
  const board = document.querySelector('[data-discussion]');
  let user = null, before = null, parentId = null, nonce = crypto.randomUUID(), posting = false;
  const known = new Map();
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  async function api(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', ...options, signal: AbortSignal.timeout(20000) });
    const result = await response.json();
    if (!response.ok) { const error = new Error(result.error); error.status = response.status; throw error; }
    return result;
  }
  function failure(error) {
    return error.status === 401 ? copy.login : error.status === 429 ? copy.rate : copy.failed;
  }
  function authView() {
    const account = document.querySelector('.account-link');
    if (user && account) {
      account.href = '/account/'; account.title = copy.account; account.setAttribute('aria-label', copy.account);
      const text = account.querySelector('span'); if (text) text.textContent = copy.account;
    }
    if (!board) return;
    const auth = board.querySelector('[data-comment-auth]');
    const form = board.querySelector('[data-comment-form]');
    auth.replaceChildren(); form.hidden = !user;
    if (user) {
      auth.append(element('p', `${copy.signed}: ${user.nickname}`));
      const logout = element('button', copy.logout, 'comment-text-button'); logout.type = 'button';
      logout.addEventListener('click', async () => {
        logout.disabled = true;
        try { await api('/api/auth/logout', { method: 'POST' }); location.reload(); }
        catch (error) { auth.append(element('p', failure(error))); logout.disabled = false; }
      });
      auth.append(logout); form.elements.nickname.value = user.nickname;
    } else {
      const login = element('a', copy.login, 'button');
      login.href = '/api/auth/login?' + new URLSearchParams({ returnTo: location.pathname + '#discussion' });
      auth.append(login);
    }
  }
  function setReply(comment) {
    parentId = comment?.id || null;
    const context = board.querySelector('[data-reply-context]'); context.replaceChildren(); context.hidden = !comment;
    if (comment) {
      context.append(element('span', `${copy.replying} ${comment.author}: ${comment.body.slice(0, 100)} `));
      const cancel = element('button', copy.cancel, 'comment-text-button'); cancel.type = 'button';
      cancel.addEventListener('click', () => setReply(null)); context.append(cancel);
      board.querySelector('[name="message"]').focus();
    }
  }
  function commentNode(comment) {
    const node = element('article', undefined, 'discussion-comment'); node.id = 'comment-' + comment.id;
    const header = element('div', undefined, 'comment-heading'); header.append(element('strong', comment.author));
    const date = element('time', new Intl.DateTimeFormat(data.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(comment.createdAt)));
    date.dateTime = comment.createdAt; header.append(date); node.append(header);
    if (comment.parentId) {
      const parent = known.get(comment.parentId); const reply = element('a', `${copy.replying} ${parent?.author || copy.original}`, 'comment-parent');
      reply.href = '#comment-' + comment.parentId; node.append(reply);
    }
    node.append(element('p', comment.body, 'comment-body'));
    if (user) {
      const reply = element('button', copy.reply, 'comment-text-button'); reply.type = 'button';
      reply.addEventListener('click', () => setReply(comment)); node.append(reply);
    }
    if (comment.canDelete) {
      const remove = element('button', copy.remove, 'comment-text-button'); remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (!confirm(copy.confirm)) return;
        remove.disabled = true;
        try { await api('/api/comments/' + comment.id, { method: 'DELETE' }); await load(true); }
        catch (error) { board.querySelector('[data-comments-status]').textContent = failure(error); remove.disabled = false; }
      }); node.append(remove);
    }
    return node;
  }
  async function load(reset = false) {
    const status = board.querySelector('[data-comments-status]');
    const more = board.querySelector('[data-comments-more]'); more.disabled = true;
    if (reset) { before = null; known.clear(); }
    try {
      const params = new URLSearchParams({ article: board.dataset.discussion }); if (before) params.set('before', before);
      const result = await api('/api/comments?' + params);
      for (const comment of result.comments) known.set(comment.id, comment);
      board.querySelector('[data-comments-list]').replaceChildren(...[...known.values()].map(commentNode));
      before = result.next; more.hidden = !before; status.textContent = known.size ? '' : copy.empty;
    } catch (error) {
      status.replaceChildren(element('span', failure(error) + ' '));
      const retry = element('button', copy.retry, 'comment-text-button'); retry.type = 'button'; retry.addEventListener('click', () => load(true)); status.append(retry);
    } finally { more.disabled = false; }
  }
  async function start() {
    try { user = (await api('/api/me')).user; } catch { /* Posting is still checked by the server. */ }
    authView();
    if (!board) return;
    await load();
    board.querySelector('[data-comments-more]').addEventListener('click', () => load());
    const form = board.querySelector('[data-comment-form]');
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (posting || !form.reportValidity()) return;
      posting = true; const submit = form.querySelector('[type="submit"]'); const status = form.querySelector('[data-comment-status]'); submit.disabled = true; status.textContent = '';
      try {
        await api('/api/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ article: board.dataset.discussion, body: form.elements.message.value, nickname: form.elements.nickname.value, locale: data.locale, parentId, nonce }) });
        user.nickname = form.elements.nickname.value.trim(); form.elements.message.value = ''; nonce = crypto.randomUUID(); setReply(null); status.textContent = copy.posted; await load(true);
      } catch (error) {
        status.textContent = failure(error);
        if (error.status === 401) { user = null; authView(); }
      } finally { posting = false; submit.disabled = false; }
    });
  }
  start();
})();
