import { D } from './data.mjs';
import { ic } from './icons.mjs';

export const meta = {
  num: 6,
  slug: 'dabba',
  name: 'Dabba',
  blurb: 'The steel tiffin and the dabbawala’s painted lid codes. Brushed-steel tiers stack the home screen; every category and account carries a short enamel code you learn to read at a glance.',
  tagline: 'The steel tiffin, and the codes Mumbai’s dabbawalas paint on its lid. Sections stack like tiers; categories and accounts carry short enamel-painted codes, an index you read faster than words.',
  fonts: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=Saira+Stencil+One&display=swap',
  swatch: ['#e6e8e9', '#15191c', '#d8322a', '#e9a21b', '#1f6fc2'],
  swatchDark: ['#111416', '#eef0f1', '#ff6a5c', '#f2b63c', '#6aa8ee'],
  notes: [
    ['Shape', 'A stacked tiffin. Hero, accounts and activity are rounded steel tiers (14px) with a ridged rim between them; rows inside a tier are plain lists, never cards.'],
    ['Type', 'Archivo expanded (wdth 122) for the figure and titles, normal width for rows, tabular numerals throughout. Saira Stencil One appears only inside the painted codes.'],
    ['Density', 'Medium. Tiers keep rows close; the rim between tiers does the separating, so there is little dead air.'],
    ['Motion', 'One moment: the enamel stripe on the hero rim is brushed on left to right on load. Tiers do not move.'],
    ['Voice', 'Plain and practical, like a delivery chit. Codes and figures first; words support them.'],
    ['Signature', 'The route code. The hero lid carries the month’s code, and budget progress is an enamel stripe painted along the tier rim with today marked by a painted tick.'],
  ],
};

// Painted enamel codes: a short, stable index per category and account.
const CODE = {
  Income: ['IN', 1, 'g'], Housing: ['HS', 2, 'b'], Food: ['FD', 3, 'y'], Transport: ['TR', 4, 'r'],
  Shopping: ['SH', 5, 'b'], Entertainment: ['EN', 6, 'r'], Utilities: ['UT', 7, 'y'], Healthcare: ['HC', 8, 'g'], Education: ['ED', 9, 'w'],
  'Overall expenses': ['OCT', 26, 'w'],
  bank: ['BK', 1, 'b'], savings: ['SV', 2, 'g'], card: ['CC', 3, 'r'],
};
const code = (key, big = false) => {
  const [c, n, col] = CODE[key];
  return `<span class="cd ${col}${big ? ' big' : ''}" aria-label="Code ${c} ${n}">${c}<i>${n}</i></span>`;
};

const rimStripe = (pct, label, warn = false) => `<div class="rim${warn ? ' warn' : ''}" role="img" aria-label="${label}, ${pct}% used; today is day 15 of 31">
  <div class="track"><i class="paint" style="width:${pct}%"></i><b class="tick" style="left:${D.dayPct}%"></b></div>
</div>`;

const tabs = (active = 'Home') =>
  `<nav class="tabs">${D.nav.map(([n, i]) => `<span${n === active ? ' class="on"' : ''}>${ic(i, 21, n === active ? 2 : 1.6)}<em>${n}</em></span>`).join('')}</nav>`;
const fab = `<span class="fab" aria-label="Add transaction"><span class="knob">${ic('plus', 22, 2.6)}</span></span>`;
const ib = (i) => `<span class="ib">${ic(i, 20, 1.75)}</span>`;
const hd = (title, l = '', r = '') => `<header class="hd">${l}<div class="ti"><h1>${title}</h1></div><div class="rt">${r}</div></header>`;

const row = (r) => `<div class="rw">${code(r.cat)}<div class="nm"><b>${r.name}${r.rec ? ' ' + ic('repeat', 13, 2) : ''}</b><small>${r.cat} · ${r.acct}${r.tag ? ` · <span class="tg ${r.tag === 'Essential' ? 'e' : 'd'}">${r.tag}</span>` : ''}</small></div><span class="a${r.inc ? ' inc' : ''}">${r.inc ? '+' : '−'}₹${r.amt}</span></div>`;
const acc = (a) => `<div class="rw">${code(a.kind)}<div class="nm"><b>${a.name}</b><small>${a.type}</small></div><span class="a${a.owed ? ' neg' : ''}">${a.owed ? '−' : ''}₹${a.bal}</span></div>`;
const due = `<div class="due">${ic('alert', 17, 2)}<span>${D.due.name} bill <b>₹${D.due.amt}</b> due in ${D.due.days} days</span><a>Pay</a></div>`;

const heroInner = `
  <div class="lid"><span class="lab">Safe to spend today</span><span class="route"><span class="rt-l">Day 15 of 31</span>${code('Overall expenses', true)}</span></div>
  <div class="fig">₹${D.safe}</div>
  <p class="sub">₹${D.left} left this month · ${D.days} days to go</p>
  ${rimStripe(D.pct, `Spent ₹${D.spent} of ₹${D.budget}`)}
  <div class="rl"><span>Spent <b>₹${D.spent}</b> of ₹${D.budget}</span><span class="ok">Under pace</span></div>`;

const home = `
<div class="pg">
  <header class="hd"><div class="ti"><h1 class="nm0">${D.user}</h1><p>${ic('shield', 12, 2)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  <section class="tier hero">${heroInner}</section>
  ${due}
  <section class="tier"><div class="sh"><h2>Where it sits</h2><a>See all</a></div>
    ${D.accounts.map(acc).join('')}
    <div class="tot"><span>Total balance</span><b>₹${D.total}</b></div>
  </section>
  <section class="tier"><div class="sh"><h2>Latest</h2><a>See all</a></div>
    ${row(D.groups[0].rows[1])}
  </section>
</div>
${fab}${tabs('Home')}`;

const txns = `
<div class="pg">
  ${hd('Transactions', '', ib('search') + ib('eye'))}
  <div class="seg2"><span class="on">All</span><span>Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="mo"><span>${ic('chevl', 18, 2)}</span><b>October 2026</b><span>${ic('chevr', 18, 2)}</span></div>
  <section class="tier list">
  ${D.groups.map((g) => `<div class="dl">${g.date}</div>${g.rows.map(row).join('')}`).join('')}
  </section>
</div>
${fab}${tabs('Transactions')}`;

const add = `
<div class="pg">
  ${hd('Add transaction', ib('back'), '')}
  <div class="seg2"><span class="on">Expense</span><span>Income</span><span>Transfer</span></div>
  <section class="tier amtb"><small>Amount</small><div class="fig"><sup>₹</sup>2,450<i class="caret"></i></div>
    <div class="fl">${code('bank')}<div><small>Account</small><b>HDFC Checking</b></div>${ic('chevd', 18, 2)}</div>
  </section>
  <div class="np">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', ic('backspace', 22, 1.75)].map((k) => `<span>${k}</span>`).join('')}</div>
  <div class="sh out"><h2>Category</h2><a>Split</a></div>
  <div class="cg">${D.cats.map(([n], k) => `<span${k === 0 ? ' class="on"' : ''}>${code(n)}<em>${n}</em></span>`).join('')}</div>
</div>
<div class="cta"><button>Add transaction</button></div>`;

const budgets = `
<div class="pg">
  ${hd('Budgets', ib('back'), ib('eye') + ib('plus'))}
  ${D.budgets
    .map((b) => {
      const warn = b.pct > 85;
      return `<section class="tier bu">
    <div class="bh">${code(b.name)}<div class="bt"><h3>${b.name}</h3><small>Monthly · October 2026</small></div><span class="pc${warn ? ' wn' : ''}">${b.pct}%</span></div>
    ${rimStripe(b.pct, `₹${b.spent} of ₹${b.limit}`, warn)}
    <div class="rl"><span>₹${b.spent} of ₹${b.limit} · <b>₹${b.left} left</b></span><span class="${warn ? 'wn' : 'ok'}">${b.state}</span></div>
  </section>`;
    })
    .join('')}
</div>
${tabs('Settings')}`;

const desk = `
<aside class="sd">
  <div class="logo"><span class="lk"></span>Finio</div>
  <span class="addb">${ic('plus', 16, 2.4)} Add transaction</span>
  ${D.nav.map(([n, i]) => `<span class="ni${n === 'Home' ? ' on' : ''}">${ic(i, 18, 1.75)}${n}</span>`).join('')}
  <div class="gl">Tools</div>
  ${D.tools.map((t) => `<span class="ni t">${t}</span>`).join('')}
</aside>
<main class="mn">
  <header class="hd"><div class="ti"><h1 class="nm0">${D.user}</h1><p>${ic('shield', 13, 2)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  <section class="tier hero w">${heroInner}</section>
  ${due}
  <div class="cols">
    <div>
      <section class="tier"><div class="sh"><h2>Where it sits</h2><a>See all</a></div>
        ${D.accounts.map(acc).join('')}
        <div class="tot"><span>Total balance</span><b>₹${D.total}</b></div>
      </section>
      <section class="tier"><div class="sh"><h2>Savings goals</h2><a>See all</a></div>
        ${D.goals.map((g) => `<div class="rw g"><div class="nm"><b>${g.name}</b><small>₹${g.have} of ₹${g.target}</small></div><div class="gb"><i style="width:${g.pct}%"></i></div></div>`).join('')}
      </section>
    </div>
    <section class="tier"><div class="sh"><h2>Latest</h2><a>See all</a></div>
      ${D.groups.flatMap((g) => g.rows).map(row).join('')}
    </section>
  </div>
</main>`;

export const css = `
.app{--bg:#e6e8e9;--tier:#f3f4f5;--rim:#c3c8cc;--rimhi:#ffffff;--ink:#15191c;--mut:#59626a;--line:#d7dbde;
  --r:#c62a22;--y:#b97a00;--yb:#e9a21b;--g:#137a46;--gb:#1f9a5a;--b:#1d64b3;--w:#f7f7f2;
  --pos:#137a46;--neg:#c62a22;--warn:#9a6400;--acc:#1d64b3;--sh:0 10px 22px -16px rgb(30 40 50 / .45);
  --grain:repeating-linear-gradient(0deg,rgb(255 255 255 / .35) 0 1px,transparent 1px 3px),repeating-linear-gradient(0deg,rgb(0 20 40 / .025) 0 1px,transparent 1px 5px);
  background:var(--grain),var(--bg);color:var(--ink);font-family:'Archivo',system-ui,sans-serif;font-variation-settings:'wdth' 100;font-size:14px;font-variant-numeric:tabular-nums}
html[data-mode=dark] .app{--bg:#111416;--tier:#1a1e21;--rim:#0a0c0d;--rimhi:#2b3135;--ink:#eef0f1;--mut:#a3acb3;--line:#2a3035;
  --r:#ff6a5c;--y:#f2b63c;--yb:#f2b63c;--g:#5fd08f;--gb:#3fb874;--b:#6aa8ee;--w:#eef0f1;
  --pos:#5fd08f;--neg:#ff7a6c;--warn:#f2b63c;--acc:#7cb4f2;--sh:0 12px 24px -16px rgb(0 0 0 / .7);
  --grain:repeating-linear-gradient(0deg,rgb(255 255 255 / .025) 0 1px,transparent 1px 3px)}
.app ::selection{background:var(--yb);color:#15191c}
.app .pg{position:absolute;inset:44px 0 78px;padding:6px 16px;overflow:hidden}
.hd{display:flex;align-items:center;gap:6px;padding:8px 4px 12px}
.hd .ti{flex:1;min-width:0}
.hd h1{font-size:25px;font-weight:700;font-variation-settings:'wdth' 122;letter-spacing:-.02em}
.hd h1.nm0{font-size:18px;font-weight:700}
.hd p{font-size:12.5px;color:var(--mut);display:flex;gap:5px;align-items:center;margin-top:1px}
.hd .rt{display:flex;gap:2px}
.ib{width:40px;height:40px;display:grid;place-items:center;border-radius:50%;color:var(--ink)}
/* tiers */
.tier{position:relative;background:var(--tier);border-radius:14px;padding:12px 14px;margin-bottom:12px;box-shadow:var(--sh),inset 0 1px 0 var(--rimhi)}
.tier::after{content:'';position:absolute;left:10px;right:10px;bottom:-7px;height:3px;border-radius:0 0 6px 6px;background:var(--rim)}
/* painted codes */
.cd{flex:none;display:inline-flex;align-items:baseline;gap:1px;font-family:'Saira Stencil One',sans-serif;font-size:14px;line-height:1;letter-spacing:.02em;padding:6px 6px 5px;border-radius:5px;min-width:42px;justify-content:center;color:#fff;transform:rotate(-1.5deg)}
.cd i{font-style:normal;font-size:11px;opacity:.9}
.cd.r{background:var(--r)}.cd.b{background:var(--b)}.cd.g{background:var(--gb)}.cd.y{background:var(--yb);color:#15191c}
.cd.w{background:var(--w);color:#15191c;box-shadow:inset 0 0 0 1.5px var(--ink)}
html[data-mode=dark] .cd.r,html[data-mode=dark] .cd.b,html[data-mode=dark] .cd.g{color:#15191c}
.cd.big{font-size:17px;padding:7px 8px 6px}
.rw:nth-child(odd) .cd{transform:rotate(1deg)}
/* hero */
.hero{padding:12px 16px 16px}
.lid{display:flex;align-items:center;justify-content:space-between;margin-bottom:2px;color:var(--mut)}
.route{display:flex;align-items:center;gap:10px}
.rt-l{font-size:12.5px;color:var(--mut)}
.lab{font-size:14px;color:var(--mut);font-weight:500}
.fig{font-size:50px;font-weight:800;font-variation-settings:'wdth' 122;letter-spacing:-.03em;line-height:1.05;margin:2px 0 2px}
.sub{font-size:14px;margin-bottom:14px}
.rim{position:relative;padding:6px 0 4px}
.track{position:relative;height:12px;border-radius:7px;background:var(--bg);box-shadow:inset 0 1px 2px rgb(0 0 0 / .18),0 1px 0 var(--rimhi)}
.paint{position:absolute;left:0;top:2px;bottom:2px;border-radius:5px;background:var(--gb);transform-origin:left;animation:brush 1.2s cubic-bezier(.16,1,.3,1) backwards;
  -webkit-mask:linear-gradient(90deg,#000 calc(100% - 10px),rgb(0 0 0 / .55))}
.rim.warn .paint{background:var(--yb)}
@keyframes brush{from{transform:scaleX(0)}}
.tick{position:absolute;top:-5px;width:3px;height:22px;margin-left:-1.5px;border-radius:2px;background:var(--r);transform:rotate(4deg)}
.rl{display:flex;justify-content:space-between;font-size:12.5px;color:var(--mut);margin-top:8px}
.rl b{color:var(--ink);font-weight:600}
.ok{color:var(--pos);font-weight:600}.wn{color:var(--warn);font-weight:600}
.due{display:flex;align-items:center;gap:10px;margin:0 0 14px;padding:10px 14px;border-radius:12px;background:color-mix(in srgb,var(--r) 12%,var(--tier));font-size:13.5px;color:var(--ink)}
.due .ic{color:var(--neg)}.due span{flex:1}.due a{font-weight:700;color:var(--neg)}
.sh{display:flex;justify-content:space-between;align-items:baseline;margin:0 0 4px}
.sh h2{font-size:15px;font-weight:700;font-variation-settings:'wdth' 118}
.sh a{font-size:13px;color:var(--acc);font-weight:600}
.sh.out{margin:6px 4px 8px}
.rw{display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid var(--line)}
.sh+.rw,.dl+.rw{border-top:0}
.rw .nm{flex:1;min-width:0}
.rw .nm b{display:flex;align-items:center;gap:5px;font-weight:600;font-size:15px;white-space:nowrap}
.rw small{display:block;font-size:12.5px;color:var(--mut);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rw .a{font-size:15.5px;font-weight:700;white-space:nowrap}
.a.inc{color:var(--pos)}.a.neg{color:var(--neg)}
.tg.e{color:var(--pos)}.tg.d{color:var(--warn)}
.tot{display:flex;justify-content:space-between;align-items:baseline;border-top:2px solid var(--line);padding-top:10px;margin-top:2px;color:var(--mut)}
.tot b{font-size:18px;font-weight:800;font-variation-settings:'wdth' 118;color:var(--ink)}
/* shell */
.tabs{position:absolute;left:0;right:0;bottom:0;height:78px;background:var(--tier);box-shadow:0 -1px 0 var(--line),inset 0 1px 0 var(--rimhi);display:flex;justify-content:space-around;padding:10px 4px 0}
.tabs>span{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11.5px;color:var(--mut);min-width:60px}
.tabs em{font-style:normal}
.tabs span.on{color:var(--ink);font-weight:700}
.tabs span.on .ic{color:var(--acc)}
.fab{position:absolute;right:18px;bottom:92px;width:60px;height:60px;border-radius:50%;z-index:5;display:grid;place-items:center;
  background:radial-gradient(circle at 35% 30%,#ffffff 0,#d9dde0 35%,#9aa3aa 100%);box-shadow:0 12px 22px -10px rgb(20 30 40 / .6),inset 0 -2px 3px rgb(0 0 0 / .2)}
html[data-mode=dark] .fab{background:radial-gradient(circle at 35% 30%,#8a949c 0,#5a636a 40%,#353c42 100%)}
.knob{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--r);color:#fff}
html[data-mode=dark] .knob{color:#15191c}
.seg2{display:flex;background:var(--tier);border-radius:12px;padding:4px;box-shadow:inset 0 1px 2px rgb(0 0 0 / .12);margin-bottom:8px}
.seg2 span{flex:1;text-align:center;font-size:13.5px;font-weight:600;color:var(--mut);padding:8px 0;border-radius:9px}
.seg2 span.on{background:var(--ink);color:var(--bg)}
.mo{display:flex;justify-content:space-between;align-items:center;padding:6px 4px 10px;font-size:15px}
.mo b{font-variation-settings:'wdth' 118}
.mo span{color:var(--mut);width:32px;height:32px;display:grid;place-items:center}
.list{padding-top:4px}
.dl{font-size:12.5px;font-weight:600;color:var(--mut);padding:10px 0 2px;border-top:1px dashed var(--line);margin-top:4px}
.list .dl:first-child{border-top:0;margin-top:0;padding-top:4px}
/* add */
.amtb{text-align:center;padding:12px 14px 6px}.amtb small{font-size:12.5px;color:var(--mut)}
.amtb .fig{font-size:56px;display:flex;justify-content:center;align-items:flex-start;margin:0}
.amtb sup{font-size:24px;font-weight:600;color:var(--mut);margin:8px 4px 0 0}
.caret{width:2px;height:48px;background:var(--r);margin:7px 0 0 5px;animation:bl 1s steps(1) infinite}
@keyframes bl{50%{opacity:0}}
.fl{display:flex;align-items:center;gap:12px;text-align:left;border-top:1px dashed var(--line);margin-top:10px;padding:10px 0 4px;color:var(--mut)}
.fl div{flex:1}.fl small{display:block;font-size:12px}.fl b{color:var(--ink);font-weight:600;font-size:15px}
.np{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:16px 0 8px}
.np span{height:48px;display:grid;place-items:center;font-size:24px;font-weight:600;font-variation-settings:'wdth' 115;border-radius:12px;background:var(--tier);box-shadow:inset 0 1px 0 var(--rimhi),0 2px 4px -2px rgb(0 0 0 / .25)}
.cg{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.cg>span{display:flex;flex-direction:column;align-items:center;gap:6px;padding:9px 2px 8px;border-radius:12px;font-size:11.5px;color:var(--mut)}
.cg>span.on{background:var(--tier);color:var(--ink);font-weight:700;box-shadow:inset 0 0 0 2px var(--ink)}
.cg em{font-style:normal}
.cta{position:absolute;left:0;right:0;bottom:0;padding:12px 16px 30px;background:var(--tier);box-shadow:0 -1px 0 var(--line)}
.cta button{width:100%;height:54px;border:0;border-radius:14px;background:var(--ink);color:var(--bg);font-size:16px;font-weight:700;font-variation-settings:'wdth' 118}
/* budgets */
.bu{padding:14px 14px 12px}
.bh{display:flex;align-items:center;gap:12px;margin-bottom:8px}
.bt{flex:1}.bt h3{font-size:16px;font-weight:700}.bt small{font-size:12px;color:var(--mut)}
.pc{font-size:26px;font-weight:800;font-variation-settings:'wdth' 122}
.pc.wn{color:var(--warn)}
/* desktop */
.sd{position:absolute;left:0;top:0;bottom:0;width:224px;background:var(--tier);box-shadow:1px 0 0 var(--line),inset -1px 0 0 var(--rimhi);padding:26px 18px;display:flex;flex-direction:column;gap:2px}
.logo{font-size:20px;font-weight:800;font-variation-settings:'wdth' 122;display:flex;align-items:center;gap:10px;margin-bottom:22px}
.lk{width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#9aa3aa);box-shadow:inset 0 0 0 5px transparent,0 0 0 2px var(--ink)}
.addb{display:flex;align-items:center;justify-content:center;gap:8px;height:42px;border-radius:12px;background:var(--r);color:#fff;font-weight:700;margin-bottom:18px}
html[data-mode=dark] .addb{color:#15191c}
.ni{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;color:var(--mut);font-size:14px;font-weight:500}
.ni.on{background:var(--bg);color:var(--ink);font-weight:700}.ni.on .ic{color:var(--acc)}
.ni.t{padding:6px 10px}
.gl{font-size:12.5px;font-weight:600;color:var(--mut);margin:18px 10px 4px}
.mn{position:absolute;left:224px;right:0;top:0;bottom:0;padding:22px 40px;overflow:hidden}
.mn .hd{padding-top:0}
.hero.w{display:grid;grid-template-columns:auto 1fr;gap:0 48px;align-items:end}
.hero.w .lid{grid-column:1/-1}
.hero.w .fig,.hero.w .sub{grid-column:1}
.hero.w .fig{font-size:64px}
.hero.w .rim{grid-column:2;grid-row:2/4;align-self:end;margin-bottom:22px}
.hero.w .rl{grid-column:2;grid-row:3;align-self:end;margin-bottom:-2px}
.hero.w .sub{margin-bottom:0}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}
.rw.g .gb{width:130px;height:10px;border-radius:6px;background:var(--bg);box-shadow:inset 0 1px 2px rgb(0 0 0 / .18);position:relative;overflow:hidden}
.rw.g .gb i{position:absolute;left:0;top:2px;bottom:2px;border-radius:4px;background:var(--b)}
`;

export const screens = { home, txns, add, budgets, desk };
