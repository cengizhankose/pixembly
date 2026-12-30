// Everything here was typed by strangers: it only ever goes into textContent.
const $ = (id) => document.getElementById(id);
const KIND = { bug: 'Hata', idea: 'İstek', hello: 'Mesaj' };
const TABS = [['open', 'Açık'], ['bug', 'Hatalar'], ['idea', 'İstekler'], ['hello', 'Mesajlar'], ['done', 'Bitenler'], ['players', 'Oyuncular'], ['activity', 'Etkinlik']];
const TRACK = { true: 'Oyun geçmişi: izin verdi', false: 'Oyun geçmişi: izin vermedi', null: 'Oyun geçmişi: sorulmadı' };
const PANEL = {
  patents: "Patent Ofisi'ni açtı", notebook: 'Defteri açtı', warehouse: 'Depoyu açtı', contracts: 'Sözleşmeleri açtı',
  exhibition: 'Sergiyi açtı', telegrams: 'Telgrafları açtı', online: 'Çevrimiçi panelini açtı', settings: 'Ayarları açtı',
  help: 'Yardımı açtı', menu: 'Menüyü açtı', confirmNew: 'Yeni oyun onayını açtı', feedback: 'Geri bildirim formunu açtı',
};
const SHOWN = 6;
const NOT_COUNTED = 'Oyun geçmişine izin vermeyenler bu sayılarda yok.';
let data = { feedback: [], players: [], visits: [], summary: null };
let tab = 'open';

const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const when = (t) => new Date(t).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
const clock = (t) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const span = (s) => (s < 60 ? `${s} sn` : s < 3600 ? `${Math.floor(s / 60)} dk ${s % 60} sn` : `${Math.floor(s / 3600)} sa ${Math.floor(s / 60) % 60} dk`);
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
        onclick: () => confirm(`${p.email}, yazdığı ${p.feedback} mesaj ve ${p.visits} ziyaretin geçmişi kalıcı olarak silinsin mi?`) && act('/inbox/forget', { id: p.id }),
      })),
    el('span', { className: 'muted', textContent: `İlk giriş ${when(p.created_at)} · son giriş ${when(p.last_seen_at)} · ${p.feedback} mesaj` }),
    el('br'),
    el('span', { className: 'muted', textContent: `${TRACK[p.track]} · ${p.visits} ziyaret` }));
}

/** One event in plain Turkish; names and values came from a stranger's browser, so unknown ones are shown as they are. */
function said([name, value]) {
  switch (name) {
    case 'factory': return value === 'new' ? 'Yeni fabrika kurdu' : 'Fabrikasına devam etti';
    case 'charter': return `${value}. bölümü bitirdi`;
    case 'invention': return `${value} icat etti`;
    case 'patent': return `${value} patentini aldı`;
    case 'won': return 'Oyunu kazandı';
    case 'jury_lost': return 'Jüride kaybetti';
    case 'panel': return PANEL[value] ?? `Panel açtı: ${value}`;
    default: return `${name}: ${value ?? ''}`;
  }
}

function summary(s) {
  // The last entry counts the winners; each row is at most the one above, so the drop shows where people stop.
  const rows = [['Başladı', s.players], ...s.finished.map((n, i) => [i === s.finished.length - 1 ? 'Kazandı' : `en az ${i + 1}. bölümü bitiren`, n])];
  const most = Math.max(s.players, 1);
  return el('li', {},
    el('h2', { textContent: 'Son 7 gün' }),
    el('p', { textContent: `${s.visits} ziyaret · ${s.players} oyuncu · ortanca aktif süre ${s.median === null ? '—' : span(s.median)}` }),
    el('span', { className: 'muted', textContent: 'Bu hafta gelen oyuncuların şimdiye kadar en ileri gittiği yer: insanların nerede bıraktığı.' }),
    el('div', { className: 'bars' }, ...rows.flatMap(([label, n]) => {
      const bar = el('div', { className: 'bar', title: `${n} oyuncu` });
      bar.style.width = `${(100 * n) / most}%`;
      return [el('span', { className: 'muted', textContent: label }), bar, el('span', { className: 'num', textContent: String(n) })];
    })),
    el('span', { className: 'muted', textContent: NOT_COUNTED }));
}

function visit(v) {
  const steps = (list, start) => el('ol', { start }, ...list.map((e) => el('li', { textContent: `${clock(e[2])} ${said(e)}` })));
  const more = v.count - v.events.length;
  const c = v.context;
  return el('li', {},
    el('div', { className: 'row' },
      el('strong', { textContent: v.email }),
      ...(v.live ? [el('span', { className: 'tag', textContent: 'şu an oyunda' })] : []),
      el('span', { className: 'muted push', textContent: `${when(v.started_at)} – ${clock(v.seen_at)}` })),
    el('span', { className: 'muted', textContent: [
      `Aktif süre ${span(v.seconds)}`,
      ...(c.charter === null ? [] : [`${c.charter}. bölümde`]),
      ...(c.minutes === null ? [] : [`${c.minutes} dk oynanmış`]),
      ...(c.inventions === null ? [] : [`${c.inventions} icat`]),
      ...(c.buildings === null ? [] : [`${c.buildings} bina`]),
      `${c.viewport ?? '?'}${c.touch ? ' dokunmatik' : ''}`,
      c.browser ?? '?',
    ].join(' · ') }),
    ...(v.events.length === 0 ? [] : [steps(v.events.slice(0, SHOWN), 1)]),
    ...(v.events.length <= SHOWN ? [] : [el('details', {},
      el('summary', { textContent: `${v.events.length - SHOWN} olay daha${more > 0 ? ` (ilk ${v.events.length} gösteriliyor, toplam ${v.count})` : ''}` }),
      steps(v.events.slice(SHOWN), SHOWN + 1))]));
}

function activity() {
  const items = data.summary ? [summary(data.summary)] : [];
  items.push(...data.visits.map(visit));
  if (data.visits.length === 0) items.push(el('li', { className: 'muted', textContent: 'Henüz ziyaret yok.' }));
  return items;
}

function draw() {
  $('tabs').replaceChildren(...TABS.map(([id, label]) => {
    const n = id === 'players' ? data.players.length : id === 'activity' ? data.visits.length : shown(id).length;
    const b = el('button', { type: 'button', textContent: `${label} ${n}`, onclick: () => { tab = id; draw(); } });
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
  const items = tab === 'players' ? data.players.map(player) : tab === 'activity' ? activity() : shown(tab).map(letter);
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
