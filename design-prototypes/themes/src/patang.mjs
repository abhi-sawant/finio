import { D } from './data.mjs';
import { ic } from './icons.mjs';

export const meta = {
  num: 7,
  slug: 'patang',
  name: 'Patang',
  blurb: 'Uttarayan kite day. Tissue-paper colour that multiplies where it overlaps, a winter sky, and your budget as manja unspooling from a firki.',
  tagline: 'Kite day over Ahmedabad rooftops. Translucent tissue colour against a clear winter sky (a dusk-indigo sky in dark), and the month’s budget drawn as string paying out from a firki.',
  fonts: 'https://fonts.googleapis.com/css2?family=Yatra+One&family=Onest:wght@400;500;600&display=swap',
  swatch: ['#eef5fa', '#14204a', '#e0287a', '#19a7d9', '#3fae2a', '#f59e0b'],
  swatchDark: ['#0b0e24', '#f1f3ff', '#ff5ea8', '#4cc9f0', '#7ddc5a', '#ffb938'],
  notes: [
    ['Shape', 'Soft 14px panels on open sky. The only sharp shapes are diamonds: the kite on the hero, the add button, and one small kite mark per account type.'],
    ['Type', 'Yatra One — a Latin face drawn with Devanagari’s headline stroke — for the hero figure and page titles. Onest with tabular numerals for every row.'],
    ['Density', 'Medium. Rows sit on one panel per section; the sky between sections is the breathing room.'],
    ['Motion', 'One moment: the manja draws out from the firki to the kite on load, and the kite settles 4px. Everything else is instant.'],
    ['Voice', 'Plain product words. The string metaphor lives in the graphics, never in the labels.'],
    ['Signature', 'The firki and manja: a ring around the spool is the budget still left; the string runs to a kite flying as high as the days still to go. Budgets reuse the string with a kite at the spent point.'],
  ],
};

const KC = { bank: 'var(--cyan)', savings: 'var(--green)', card: 'var(--mag)' };
const mark = (kind) => `<i class="km" style="background:${KC[kind]}"></i>`;

// Hero kite: four tissue panels that multiply (screen in dark), a straight spine and a bowed kaman.
const kite = `<svg class="kite" viewBox="0 0 200 200" aria-hidden="true">
  <g class="tis"><path d="M100 4 100 100 4 100z" fill="var(--mag)"/><path d="M100 4 196 100 100 100z" fill="var(--saff)"/><path d="M4 100 100 100 100 196z" fill="var(--vio)"/><path d="M196 100 100 100 100 196z" fill="var(--cyan)"/></g>
  <g class="tis two"><path d="M152 70 196 114 152 158 108 114z" fill="var(--green)"/></g>
  <path class="spine" d="M100 4V196M4 100Q100 52 196 100"/>
  <path class="edge" d="M100 4 196 100 100 196 4 100z"/>
</svg>`;

const manja = (leftPct, daysLeft, total = 31) => {
  const C = 2 * Math.PI * 14;
  const ky = 58 - (daysLeft / total) * 46;
  return `<svg class="manja" viewBox="0 0 300 72" role="img" aria-label="${leftPct}% of the month's budget left, ${daysLeft} days to go">
  <circle cx="22" cy="50" r="14" class="trk"/>
  <circle cx="22" cy="50" r="14" class="ring" stroke-dasharray="${(C * leftPct) / 100} ${C}" transform="rotate(-90 22 50)"/>
  <circle cx="22" cy="50" r="6" class="hub"/><path d="M22 36v28M8 50h28" class="axle"/>
  <path class="str" pathLength="100" d="M34 42 Q170 ${ky + 26} 276 ${ky + 6}"/>
  <g class="fly" transform="translate(282 ${ky})"><path d="M0 -10 8 0 0 10 -8 0z" class="kk"/><path d="M0 -10V10M-8 0H8" class="ks"/><path d="M0 10q-3 6 2 10" class="tail"/></g>
</svg>`;
};

const line = (pct, warn) => {
  const t = Math.min(pct, 100) / 100;
  const x = 4 + 292 * t;
  const y = (1 - t) ** 2 * 8 + 2 * (1 - t) * t * 20 + t * t * 8;
  return `<svg class="bl" viewBox="0 0 300 26" role="img" aria-label="${pct}% spent">
  <path d="M4 8Q150 20 296 8" class="b0"/>
  <path d="M4 8Q150 20 296 8" pathLength="100" class="b1${warn ? ' w' : ''}" stroke-dasharray="${pct} 100"/>
  <g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><path d="M0 -7 5.5 0 0 7 -5.5 0z" class="bk${warn ? ' w' : ''}"/></g>
</svg>`;
};

const tabs = (active = 'Home') =>
  `<nav class="tabs">${D.nav.map(([n, i]) => `<span${n === active ? ' class="on"' : ''}>${ic(i, 21, n === active ? 2 : 1.6)}${n}</span>`).join('')}</nav>`;
const fab = `<span class="fab" aria-label="Add transaction"><span>${ic('plus', 24, 2.25)}</span></span>`;
const ib = (i) => `<span class="ib">${ic(i, 20, 1.75)}</span>`;
const hd = (title, l = '', r = '') => `<header class="hd">${l}<div class="ti"><h1>${title}</h1></div><div class="rt">${r}</div></header>`;

const row = (r) => `<div class="rw"><div class="nm"><b>${r.name}${r.rec ? ' ' + ic('repeat', 13, 1.75) : ''}</b><small>${r.cat} · ${r.acct}${r.tag ? ` · <span class="tg ${r.tag === 'Essential' ? 'e' : 'd'}">${r.tag}</span>` : ''}</small></div><span class="a${r.inc ? ' inc' : ''}">${r.inc ? '+' : '−'}₹${r.amt}</span></div>`;
const acc = (a) => `<div class="rw">${mark(a.kind)}<div class="nm"><b>${a.name}</b><small>${a.type}</small></div><span class="a${a.owed ? ' neg' : ''}">${a.owed ? '−' : ''}₹${a.bal}</span></div>`;
const due = `<p class="due">${ic('clock', 18, 1.75)}<span>${D.due.name} payment of <b>₹${D.due.amt}</b> is due in ${D.due.days} days</span><a>Pay</a></p>`;

const heroInner = `
  <div class="lab">Safe to spend today</div>
  <div class="fig">₹${D.safe}</div>
  <p class="sub">₹${D.left} left this month</p>`;
const heroFoot = `${manja(100 - D.pct, D.days)}
  <div class="hf"><span>Spent ₹${D.spent} of ₹${D.budget}</span><span>${D.days} days to go</span></div>`;

const home = `
<div class="pg">
  <header class="hd"><div class="ti"><h1 class="nm0">${D.user}</h1><p>${ic('shield', 12, 1.75)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  <section class="hero">${kite}${heroInner}${heroFoot}</section>
  ${due}
  <div class="sh"><h2>Where it sits</h2><a>See all</a></div>
  <div class="pn">${D.accounts.map(acc).join('')}<div class="tot"><span>Total balance</span><b>₹${D.total}</b></div></div>
  <div class="sh"><h2>Latest</h2><a>See all</a></div>
  <div class="pn">${row(D.groups[0].rows[1])}</div>
</div>
${fab}${tabs('Home')}`;

const txns = `
<div class="pg">
  ${hd('Transactions', '', ib('search') + ib('eye'))}
  <div class="seg2"><span class="on">All</span><span>Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="mo"><span>${ic('chevl', 18, 1.75)}</span><b>October 2026</b><span>${ic('chevr', 18, 1.75)}</span></div>
  ${D.groups.map((g) => `<div class="dl">${g.date}</div><div class="pn">${g.rows.map(row).join('')}</div>`).join('')}
</div>
${fab}${tabs('Transactions')}`;

const add = `
<div class="pg">
  ${hd('Add transaction', ib('back'), '')}
  <div class="seg2"><span class="on">Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="amtb"><small>Amount</small><div class="fig"><sup>₹</sup>2,450<i class="caret"></i></div></div>
  <div class="np">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', ic('backspace', 22, 1.75)].map((k) => `<span>${k}</span>`).join('')}</div>
  <div class="fl">${mark('bank')}<div><small>Account</small><b>HDFC Checking</b></div>${ic('chevd', 18, 1.75)}</div>
  <div class="sh"><h2>Category</h2><a>Split</a></div>
  <div class="cg">${D.cats.map(([n, i], k) => `<span${k === 0 ? ' class="on"' : ''}><em>${ic(i, 20, 1.75)}</em>${n}</span>`).join('')}</div>
</div>
<div class="cta"><button>Add transaction</button></div>`;

const budgets = `
<div class="pg">
  ${hd('Budgets', ib('back'), ib('eye') + ib('plus'))}
  ${D.budgets
    .map((b) => {
      const warn = b.pct > 85;
      return `<section class="bu">
    <div class="bh"><h3>${b.name}</h3><span class="st${warn ? ' w' : ''}">${b.state}</span></div>
    <small class="per">Monthly · October 2026</small>
    ${line(b.pct, warn)}
    <div class="bf"><span>₹${b.spent} of ₹${b.limit}</span><b>₹${b.left} left</b></div>
  </section>`;
    })
    .join('')}
</div>
${tabs('Settings')}`;

const desk = `
<aside class="sd">
  <div class="logo"><i class="lk"></i>Finio</div>
  <span class="addb">${ic('plus', 17, 2.25)} Add transaction</span>
  ${D.nav.map(([n, i]) => `<span class="ni${n === 'Home' ? ' on' : ''}">${ic(i, 18, 1.75)}${n}</span>`).join('')}
  <div class="gl">Tools</div>
  ${D.tools.map((t) => `<span class="ni">${t}</span>`).join('')}
</aside>
<main class="mn">
  <header class="hd"><div class="ti"><h1 class="nm0">${D.user}</h1><p>${ic('shield', 13, 1.75)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  <section class="hero w">${kite}<div>${heroInner}</div><div class="mw">${heroFoot}</div></section>
  ${due}
  <div class="cols">
    <div>
      <div class="sh"><h2>Where it sits</h2><a>See all</a></div>
      <div class="pn">${D.accounts.map(acc).join('')}<div class="tot"><span>Total balance</span><b>₹${D.total}</b></div></div>
      <div class="sh"><h2>Savings goals</h2><a>See all</a></div>
      <div class="pn">${D.goals.map((g) => `<div class="rw g"><div class="nm"><b>${g.name}</b><small>₹${g.have} of ₹${g.target}</small></div><div class="gl2">${line(g.pct, false)}</div></div>`).join('')}</div>
    </div>
    <div>
      <div class="sh"><h2>Latest</h2><a>See all</a></div>
      <div class="pn">${D.groups.flatMap((g) => g.rows).map(row).join('')}</div>
    </div>
  </div>
</main>`;

export const css = `
.app{--sky1:#e8f1f8;--sky2:#f4f8fb;--surf:#fbfdff;--ink:#14204a;--mut:#4f5a85;--line:#dbe5ef;
  --mag:#e0287a;--saff:#f59e0b;--green:#3fae2a;--cyan:#19a7d9;--vio:#7b4fd6;
  --pos:#1d7612;--neg:#c01a61;--warn:#975500;--acc:#b8185c;--blend:multiply;--tis:.78;
  --tint:rgb(25 167 217 / .14);--duep:18%;--sh:0 14px 30px -22px rgb(20 32 74 / .45);
  background:linear-gradient(180deg,var(--sky1),var(--sky2) 60%);color:var(--ink);font-family:'Onest',system-ui,sans-serif;font-size:14px;font-variant-numeric:tabular-nums}
html[data-mode=dark] .app{--sky1:#0b0e24;--sky2:#0e1231;--surf:#161b40;--ink:#f1f3ff;--mut:#aab1d8;--line:#262c5a;
  --mag:#ff5ea8;--saff:#ffb938;--green:#7ddc5a;--cyan:#4cc9f0;--vio:#a98bff;
  --pos:#8be36b;--neg:#ff86bb;--warn:#ffc35a;--acc:#ff86bb;--blend:screen;--tis:.62;
  --tint:rgb(76 201 240 / .05);--duep:9%;--sh:0 16px 32px -22px rgb(6 8 30 / .8)}
.app ::selection{background:var(--mag);color:#fff}
.app .pg{position:absolute;inset:44px 0 78px;padding:6px 18px;overflow:hidden}
.hd{display:flex;align-items:center;gap:6px;padding:10px 0 14px}
.hd .ti{flex:1;min-width:0}
.hd h1{font-family:'Yatra One',serif;font-weight:400;font-size:29px;line-height:1.15;letter-spacing:-.005em}
.hd h1.nm0{font-family:'Onest',sans-serif;font-size:18px;font-weight:600}
.hd p{font-size:12.5px;color:var(--mut);display:flex;gap:5px;align-items:center;margin-top:1px}
.hd .rt{display:flex;gap:2px}
.ib{width:40px;height:40px;display:grid;place-items:center;border-radius:12px;color:var(--ink)}
.hero{position:relative;overflow:hidden;border-radius:14px;padding:18px 18px 12px;background:var(--surf);box-shadow:var(--sh);isolation:isolate}
.hero::before{content:'';position:absolute;inset:0;background:var(--tint);z-index:-1}
.kite{position:absolute;width:176px;height:176px;top:-34px;right:-44px;z-index:-1}
.tis path{mix-blend-mode:var(--blend);opacity:var(--tis)}
.tis.two path{opacity:calc(var(--tis) - .1)}
.spine{fill:none;stroke:var(--ink);stroke-width:1.4;opacity:.55}
.edge{fill:none;stroke:var(--ink);stroke-width:1;opacity:.35}
.lab{font-size:14px;color:var(--mut);font-weight:500}
.fig{font-family:'Yatra One',serif;font-size:58px;line-height:1.05;margin:6px 0 2px;letter-spacing:-.01em}
.sub{font-size:15px;font-weight:500}
.manja{display:block;width:100%;height:auto;margin-top:-4px;overflow:visible}
.trk{fill:none;stroke:var(--line);stroke-width:5}
.ring{fill:none;stroke:var(--mag);stroke-width:5;stroke-linecap:round}
.hub{fill:var(--saff)}.axle{stroke:var(--ink);stroke-width:1.5;opacity:.6}
.str{fill:none;stroke:var(--mag);stroke-width:1.4;stroke-dasharray:100;animation:pay 1.3s cubic-bezier(.16,1,.3,1) backwards}
@keyframes pay{from{stroke-dashoffset:100}}
.fly{animation:settle 1.6s cubic-bezier(.16,1,.3,1) backwards}
@keyframes settle{from{opacity:0;translate:-30px 10px}}
.kk{fill:var(--cyan);stroke:var(--ink);stroke-width:1}.ks{stroke:var(--ink);stroke-width:.9;opacity:.7}.tail{fill:none;stroke:var(--mag);stroke-width:1.2}
.hf{display:flex;justify-content:space-between;font-size:13px;color:var(--mut);margin-top:2px}
.hf span:first-child{color:var(--ink);font-weight:500}
.due{display:flex;align-items:center;gap:10px;margin-top:12px;padding:10px 14px;border-radius:14px;background:color-mix(in srgb,var(--saff) var(--duep),var(--surf));font-size:13px}
.due .ic{color:var(--warn)}.due span{flex:1}.due a{color:var(--acc);font-weight:600}
.sh{display:flex;justify-content:space-between;align-items:baseline;margin:16px 2px 7px}
.sh h2{font-size:15px;font-weight:600}
.sh a{font-size:13px;color:var(--acc);font-weight:500}
.pn{background:var(--surf);border-radius:14px;box-shadow:var(--sh);padding:2px 14px}
.rw{display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid var(--line)}
.pn>.rw:first-child{border-top:0}
.rw .nm{flex:1;min-width:0}
.rw .nm b{display:flex;align-items:center;gap:5px;font-weight:500;font-size:15.5px;line-height:1.3}
.rw .nm b .ic{color:var(--mut)}
.rw small{display:block;font-size:12.5px;color:var(--mut);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rw .a{font-size:15.5px;font-weight:600;white-space:nowrap}
.a.inc{color:var(--pos)}.a.neg{color:var(--neg)}
.tg.e{color:var(--pos)}.tg.d{color:var(--warn)}
.km{flex:none;width:11px;height:11px;transform:rotate(45deg);border-radius:2px;margin:0 3px}
.tot{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid var(--line);padding:12px 0;color:var(--mut)}
.tot b{font-size:18px;font-weight:600;color:var(--ink)}
.tabs{position:absolute;left:0;right:0;bottom:0;height:78px;background:var(--surf);box-shadow:0 -10px 26px -20px rgb(20 32 74 / .5);display:flex;justify-content:space-around;padding:10px 2px 0}
.tabs span{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11.5px;color:var(--mut);width:64px}
.tabs span.on{color:var(--ink);font-weight:600}
.tabs span.on .ic{color:var(--acc)}
.fab{position:absolute;right:26px;bottom:98px;width:58px;height:58px;display:grid;place-items:center;z-index:5}
.fab::before{content:'';position:absolute;inset:7px;transform:rotate(45deg);border-radius:12px;background:var(--mag);box-shadow:0 12px 22px -10px rgb(192 26 97 / .7)}
.fab span{position:relative;color:#fff;display:grid}
html[data-mode=dark] .fab span{color:#0b0e24}
.seg2{display:flex;background:color-mix(in srgb,var(--ink) 7%,transparent);border-radius:12px;padding:3px}
.seg2 span{flex:1;text-align:center;font-size:14px;padding:8px 0;border-radius:9px;color:var(--mut);font-weight:500}
.seg2 span.on{background:var(--surf);color:var(--ink);box-shadow:0 4px 10px -6px rgb(20 32 74 / .5)}
.mo{display:flex;justify-content:space-between;align-items:center;padding:14px 2px 0;font-size:15px}
.mo span{color:var(--mut)}
.dl{font-size:13px;color:var(--mut);font-weight:500;margin:16px 2px 6px}
.amtb{text-align:center;padding:16px 0 4px}.amtb small{font-size:13px;color:var(--mut)}
.amtb .fig{font-size:66px;display:flex;justify-content:center;align-items:flex-start;margin:0}
.amtb sup{font-size:28px;color:var(--mut);margin:12px 4px 0 0}
.caret{width:2px;height:54px;background:var(--mag);margin:10px 0 0 5px;animation:bl 1s steps(1) infinite}
@keyframes bl{50%{opacity:0}}
.np{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0 12px}
.np span{height:48px;display:grid;place-items:center;font-size:24px;font-weight:500;border-radius:12px;background:var(--surf);box-shadow:0 6px 14px -12px rgb(20 32 74 / .6)}
.fl{display:flex;align-items:center;gap:10px;background:var(--surf);border-radius:14px;padding:10px 14px;box-shadow:var(--sh)}
.fl div{flex:1}.fl small{display:block;font-size:12px;color:var(--mut)}.fl b{font-weight:500;font-size:15.5px}
.cg{display:grid;grid-template-columns:repeat(4,1fr);gap:10px 6px}
.cg span{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:12px;color:var(--mut)}
.cg em{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;background:var(--surf);color:var(--ink);box-shadow:0 6px 14px -12px rgb(20 32 74 / .6)}
.cg span.on{color:var(--ink);font-weight:600}
.cg span.on em{background:var(--mag);color:#fff}
html[data-mode=dark] .cg span.on em{color:#0b0e24}
.cta{position:absolute;left:0;right:0;bottom:0;padding:12px 18px 30px;background:var(--surf)}
.cta button{width:100%;height:54px;border:0;border-radius:14px;background:var(--mag);color:#fff;font-size:16px;font-weight:600}
html[data-mode=dark] .cta button{color:#0b0e24}
.bu{background:var(--surf);border-radius:14px;box-shadow:var(--sh);padding:14px 16px 12px;margin-bottom:12px}
.bh{display:flex;justify-content:space-between;align-items:baseline}
.bh h3{font-size:16.5px;font-weight:600}
.st{font-size:12.5px;font-weight:600;color:var(--pos)}.st.w{color:var(--warn)}
.per{display:block;font-size:12.5px;color:var(--mut)}
.bl{display:block;width:100%;height:auto;margin:6px 0 2px;overflow:visible}
.b0{fill:none;stroke:var(--line);stroke-width:2;stroke-dasharray:3 4}
.b1{fill:none;stroke:var(--mag);stroke-width:2.2;stroke-linecap:round}.b1.w{stroke:var(--saff)}
.bk{fill:var(--cyan);stroke:var(--ink);stroke-width:1}.bk.w{fill:var(--saff)}
.bf{display:flex;justify-content:space-between;font-size:13px;color:var(--mut)}.bf b{color:var(--ink);font-weight:600}
/* desktop */
.sd{position:absolute;left:0;top:0;bottom:0;width:228px;background:var(--surf);padding:26px 18px;display:flex;flex-direction:column;gap:2px;box-shadow:10px 0 30px -26px rgb(20 32 74 / .5)}
.logo{font-family:'Yatra One',serif;font-size:24px;display:flex;align-items:center;gap:12px;margin:0 8px 22px}
.lk{width:15px;height:15px;transform:rotate(45deg);border-radius:3px;background:var(--mag);box-shadow:5px -5px 0 -1px var(--cyan)}
.addb{display:flex;align-items:center;justify-content:center;gap:8px;height:42px;border-radius:12px;background:var(--mag);color:#fff;font-weight:600;margin-bottom:18px}
html[data-mode=dark] .addb{color:#0b0e24}
.ni{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;color:var(--mut);font-size:14px;font-weight:500}
.ni.on{background:var(--tint);color:var(--ink)}.ni.on .ic{color:var(--acc)}
.gl{font-size:12.5px;color:var(--mut);margin:20px 10px 4px}
.mn{position:absolute;left:228px;right:0;top:0;bottom:0;padding:22px 44px;overflow:hidden}
.mn .hd{padding-top:0}
.hero.w{display:grid;grid-template-columns:auto 1fr;gap:0 56px;align-items:end;padding:22px 210px 16px 26px}
.hero.w .kite{width:250px;height:250px;top:-50px;right:-40px}
.hero.w .fig{font-size:66px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 28px}
.rw.g .gl2{width:220px}
`;

export const screens = { home, txns, add, budgets, desk };
