// Everything here was typed by strangers: it only ever goes into textContent.
const $ = (id) => document.getElementById(id);
const KIND = { bug: 'Hata', idea: 'İstek', hello: 'Mesaj' };
const TABS = [['open', 'Açık'], ['bug', 'Hatalar'], ['idea', 'İstekler'], ['hello', 'Mesajlar'], ['done', 'Bitenler'], ['players', 'Oyuncular']];
let data = { feedback: [], players: [] };
let tab = 'open';

const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const when = (t) => new Date(t).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
const shown = (t) =>
  data.feedback.filter((f) => (t === 'done' ? f.done_at : !f.done_at && (t === 'open' || f.kind === t)));

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (res.ok) return;
  const { error } = await res.json().catch(() => ({ error: `Olmadı (${res.status})` }));
  throw new Error(error);
}
async function act(path, body) {
  $('error').textContent = '';
  try {
    await post(path, body);
    await load();
  } catch (e) {
    $('error').textContent = e.message;
  }
}

/** "Chrome 159 · macOS"; the whole string is in the tooltip. */
function browser(agent) {
  const b = /(Edg|OPR|Firefox|FxiOS|CriOS|Chrome)\/(\d+)/.exec(agent) ?? /(Version)\/(\d+).*Safari/.exec(agent);
  const os = /iPhone|iPad|Android|Windows|Mac OS X|Linux/.exec(agent)?.[0] ?? '?';
  const name = { Edg: 'Edge', OPR: 'Opera', FxiOS: 'Firefox', CriOS: 'Chrome', Version: 'Safari' };
  return `${b ? `${name[b[1]] ?? b[1]} ${b[2]}` : 'tarayıcı ?'} · ${os === 'Mac OS X' ? 'macOS' : os}`;
}

function details(c) {
  const parts = [
    c.screen === 'game' ? `bölüm ${c.charter ?? '?'}, ${c.minutes ?? '?'} dk, ${c.inventions ?? '?'} icat, ${c.buildings ?? '?'} bina` : 'açılış ekranı',
    `${c.viewport ?? '?'}${c.touch ? ' dokunmatik' : ''}`,
    browser(c.agent ?? ''),
    `sürüm ${c.build ?? '?'}`,
  ];
  return parts.join(' · ');
}

function letter(f) {
  const subject = encodeURIComponent('Pixembly: your message');
  const quote = encodeURIComponent(`\n\n> ${f.text.slice(0, 1000).replaceAll('\n', '\n> ')}`);
  return el('li', { className: f.done_at ? 'done' : '' },
    el('div', { className: 'row' },
      el('span', { className: 'tag', textContent: KIND[f.kind] }),
      el('a', { href: `mailto:${encodeURIComponent(f.email)}?subject=${subject}&body=${quote}`, textContent: f.email }),
      el('span', { className: 'muted push', textContent: when(f.created_at) })),
    el('p', { className: 'text', textContent: f.text }),
    el('div', { className: 'row' },
      el('span', { className: 'muted', textContent: details(f.context), title: f.context.agent ?? '' }),
      el('button', { type: 'button', className: 'push', textContent: f.done_at ? 'Yeniden aç' : 'Bitti', onclick: () => act('/inbox/done', { id: f.id, done: !f.done_at }) })));
}

function player(p) {
  return el('li', {},
    el('div', { className: 'row' },
      el('strong', { textContent: p.email }),
      ...(p.news ? [el('span', { className: 'tag', textContent: 'Haber istiyor (doğrulanmadı)' })] : []),
      el('button', {
        type: 'button', className: 'push', textContent: 'Sil',
        onclick: () => confirm(`${p.email} ve yazdığı ${p.feedback} mesaj kalıcı olarak silinsin mi?`) && act('/inbox/forget', { id: p.id }),
      })),
    el('span', { className: 'muted', textContent: `İlk giriş ${when(p.created_at)} · son giriş ${when(p.last_seen_at)} · ${p.feedback} mesaj` }));
}

function draw() {
  $('tabs').replaceChildren(...TABS.map(([id, label]) => {
    const b = el('button', { type: 'button', textContent: `${label} ${id === 'players' ? data.players.length : shown(id).length}`, onclick: () => { tab = id; draw(); } });
    b.setAttribute('aria-pressed', String(tab === id));
    return b;
  }));
  const news = data.players.filter((p) => p.news);
  $('players-tools').hidden = tab !== 'players' || news.length === 0;
  $('copy').textContent = `Haber isteyen ${news.length} adresi kopyala (sahipliği doğrulanmadı)`;
  $('copy').onclick = async () => {
    await navigator.clipboard.writeText(news.map((p) => p.email).join('\n'));
    $('copy').textContent = 'Kopyalandı';
  };
  const items = tab === 'players' ? data.players.map(player) : shown(tab).map(letter);
  $('list').replaceChildren(...(items.length ? items : [el('li', { className: 'muted', textContent: tab === 'players' ? 'Henüz oyuncu yok.' : 'Burada bir şey yok.' })]));
}

async function load() {
  const res = await fetch('/inbox/data');
  $('login').hidden = res.status !== 401;
  $('box').hidden = res.status === 401;
  if (res.status === 401) return $('password').focus();
  if (!res.ok) return void ($('error').textContent = 'Veritabanına ulaşılamadı. Biraz sonra yenile.');
  data = await res.json();
  draw();
}

$('refresh').onclick = () => { $('error').textContent = ''; void load(); };
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  try {
    await post('/inbox/login', { password: $('password').value });
    $('password').value = '';
    await load();
  } catch (err) {
    $('login-error').textContent = err.message === 'Wrong password' ? 'Şifre yanlış.' : err.message;
  }
};
void load();
