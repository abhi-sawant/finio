// Theme 8 — Sphatik (स्फटिक, rock crystal). Frosted panels in ink and paper, and no colour except
// what money needs.
import { D } from './data.mjs';
import { ic } from './icons.mjs';

export const meta = {
  num: 8,
  slug: 'sphatik',
  name: 'Sphatik',
  blurb: 'Frosted panels in ink and paper; colour only where money needs it.',
  tagline: 'स्फटिक, rock crystal. Frosted panels in ink and paper.',
  fonts: 'https://fonts.googleapis.com/css2?family=Grenze+Gotisch:wght@500;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,400..700&display=swap',
  swatch: ['#edecf2', '#16151a', '#ffffff', '#146c43'],
  swatchDark: ['#0e0d12', '#edecf2', '#22202c', '#6fd6a2'],
  notes: [
    ['Panels', 'Frosted, with a white rim and a soft violet-grey shadow, as on slowatcoding.'],
    ['Type', 'Grenze Gotisch only for the Finio wordmark and the big figure: its capital L reads as £. Bricolage Grotesque everywhere else.'],
    ['Colour', 'None in the chrome: ink buttons on paper, paper buttons on ink. Green is money in, rose is owed, amber is a warning.'],
    ['Cost', 'CSS only, so no three.js.'],
  ],
};


const tabs = (active) =>
  `<nav class="tabs gl">${D.nav.map(([n, i]) => `<span${n === active ? ' class="on"' : ''}>${ic(i, 20, n === active ? 2 : 1.6)}${n}</span>`).join('')}</nav>`;
const fab = `<span class="fab" aria-label="Add transaction">${ic('plus', 24, 2.25)}</span>`;
const ib = (i, label) => `<span class="ib" aria-label="${label}">${ic(i, 20, 1.75)}</span>`;
const hd = (title, l = '', r = '') => `<header class="hd gl">${l}<h1>${title}</h1><div class="rt">${r}</div></header>`;
const brand = `<header class="hd gl home"><div class="who"><h1>${D.user}</h1><p>${ic('shield', 12, 1.75)} Kept only on this device</p></div><div class="rt">${ib('eye', 'Hide amounts')}${ib('sliders', 'Settings')}</div></header>`;

const row = (r) => `<div class="rw"><i class="md">${ic(r.icon, 17, 1.75)}</i><div class="nm"><b>${r.name}${r.rec ? ' ' + ic('repeat', 13, 1.75) : ''}</b><small>${r.cat} · ${r.acct}${r.tag ? ` · ${r.tag}` : ''}</small></div><span class="a${r.inc ? ' inc' : ''}">${r.inc ? '+' : '−'}₹${r.amt}</span></div>`;
const KIND = { bank: 'wallet', savings: 'target', card: 'banknote' };
const acc = (a) => `<div class="rw"><i class="md">${ic(KIND[a.kind], 17, 1.75)}</i><div class="nm"><b>${a.name}</b><small>${a.type}</small></div><span class="a${a.owed ? ' neg' : ''}">${a.owed ? '−' : ''}₹${a.bal}</span></div>`;
const head = (t) => `<div class="sh"><h2>${t}</h2><a>See all</a></div>`;
const accounts = `<div class="pn gl">${head('Where it sits')}${D.accounts.map(acc).join('')}<div class="tot"><span>Total balance</span><b>₹${D.total}</b></div></div>`;
const latest = `<div class="pn gl">${head('Latest')}${D.groups.flatMap((g) => g.rows).map(row).join('')}</div>`;
const due = `<p class="due gl">${ic('clock', 18, 1.75)}<span>${D.due.name} payment of <b>₹${D.due.amt}</b> is due in ${D.due.days} days</span><a>Pay</a></p>`;
const meter = (pct, warn, label) =>
  `<div class="mt${warn ? ' w' : ''}" role="img" aria-label="${label}"><i style="width:${pct}%"></i></div>`;

const hero = `<section class="hero gl">
  <div class="lab">Safe to spend today</div>
  <div class="fig">₹${D.safe}</div>
  <div class="hx">
    <p>₹${D.left} left this month</p>
    ${meter(D.pct, false, `${D.pct}% of the budget spent`)}
    <div class="hf"><span>Spent ₹${D.spent} of ₹${D.budget}</span><span>${D.days} days to go</span></div>
  </div>
</section>`;

const home = `
<div class="pg">
  ${hero}
  ${due}
  ${accounts}
  ${latest}
</div>
${brand}${fab}${tabs('Home')}`;

const txns = `
<div class="pg">
  <div class="seg2 gl"><span class="on">All</span><span>Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="mo gl"><span>${ic('chevl', 18, 1.75)}</span><b>October 2026</b><span>${ic('chevr', 18, 1.75)}</span></div>
  ${D.groups.map((g) => `<div class="dl">${g.date}</div><div class="pn gl">${g.rows.map(row).join('')}</div>`).join('')}
</div>
${hd('Transactions', '', ib('search', 'Search') + ib('eye', 'Hide amounts'))}${fab}${tabs('Transactions')}`;

const add = `
<div class="pg">
  <div class="seg2 gl"><span class="on">Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="amtb gl"><small>Amount</small><div class="fig"><sup>₹</sup>2,450<i class="caret"></i></div></div>
  <div class="np">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', ic('backspace', 22, 1.75)].map((k) => `<span class="gl">${k}</span>`).join('')}</div>
  <div class="fl gl"><i class="md">${ic('wallet', 17, 1.75)}</i><div><small>Account</small><b>HDFC Checking</b></div>${ic('chevd', 18, 1.75)}</div>
  <div class="sh"><h2>Category</h2><a>Split</a></div>
  <div class="cg">${D.cats.map(([n, i], k) => `<span${k === 0 ? ' class="on"' : ''}><em class="gl">${ic(i, 20, 1.75)}</em>${n}</span>`).join('')}</div>
</div>
${hd('Add transaction', ib('back', 'Back'))}
<div class="cta"><button>Add transaction</button></div>`;

const budgets = `
<div class="pg">
  ${D.budgets
    .map((b) => {
      const warn = b.pct > 85;
      return `<section class="bu gl">
    <div class="bh"><h3>${b.name}</h3><span class="st${warn ? ' w' : ''}">${warn ? ic('alert', 13, 2) : ''}${b.state}</span></div>
    <small class="per">Monthly · October 2026</small>
    ${meter(b.pct, warn, `${b.pct}% spent`)}
    <div class="bf"><span>₹${b.spent} of ₹${b.limit}</span><b>₹${b.left} left</b></div>
  </section>`;
    })
    .join('')}
</div>
${hd('Budgets', ib('back', 'Back'), ib('eye', 'Hide amounts') + ib('plus', 'Add budget'))}${tabs('Settings')}`;

const desk = `
<aside class="sd gl">
  <div class="logo">Finio</div>
  <span class="addb">${ic('plus', 17, 2.25)} Add transaction</span>
  ${D.nav.map(([n, i]) => `<span class="ni${n === 'Home' ? ' on' : ''}">${ic(i, 18, 1.75)}${n}</span>`).join('')}
  <div class="tl">Tools</div>
  ${D.tools.map((t) => `<span class="ni">${t}</span>`).join('')}
</aside>
<main class="mn">
  <div class="left">
    ${brand}
    ${hero}${due}
    <div class="pn gl"><div class="sh"><h2>Budgets</h2><a>See all</a></div>${D.budgets.slice(0, 3).map((b) => `<div class="rw"><div class="nm"><b>${b.name}</b><small>₹${b.spent} of ₹${b.limit}</small>${meter(b.pct, b.pct > 85, `${b.pct}% spent`)}</div><span class="a">₹${b.left} left</span></div>`).join('')}</div>
  </div>
  <div class="right">
    ${accounts}
    ${latest}
  </div>
</main>`;

export const css = `
.app{--ground:#edecf2;--ink:#16151a;--mut:#45424f;--glass:rgb(255 255 255 / .56);--strong:rgb(255 255 255 / .8);--rim:rgb(255 255 255 / .95);
  --hair:rgb(22 21 26 / .13);--drop:rgb(40 32 70 / .34);--pos:#126a41;--neg:#a81650;--warn:#8a5000;
  background:var(--ground);color:var(--ink);font-family:'Bricolage Grotesque',system-ui,sans-serif;font-size:14px;font-variant-numeric:tabular-nums}
html[data-mode=dark] .app{--ground:#0e0d12;--ink:#edecf2;--mut:#c0bdcb;--glass:rgb(34 32 44 / .58);--strong:rgb(34 32 44 / .84);--rim:rgb(255 255 255 / .19);
  --hair:rgb(237 236 242 / .15);--drop:rgb(0 0 0 / .75);--pos:#72d8a5;--neg:#ff8db4;--warn:#f4bc62}
.app ::selection{background:var(--ink);color:var(--ground)}
.gl{background:var(--glass);border:1px solid var(--rim);box-shadow:0 18px 38px -24px var(--drop);
  -webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5)}
.app .pg{position:absolute;inset:0;padding:122px 14px 112px;overflow:auto;scrollbar-width:none;z-index:1}
.hd{position:absolute;left:12px;right:12px;top:48px;height:60px;border-radius:999px;display:flex;align-items:center;gap:6px;padding:0 10px 0 16px;z-index:3}
.hd h1{font-weight:700;font-size:19px;letter-spacing:-.01em;line-height:1.2;flex:1}
.hd .ib:first-child{margin-left:-8px}
.hd .who{flex:1;min-width:0}
.hd .who h1{font-size:18px}
.hd p{font-size:12px;color:var(--mut);display:flex;gap:4px;align-items:center}
.hd .rt{display:flex;gap:2px}
.ib{width:40px;height:40px;display:grid;place-items:center;border-radius:999px}
.hero{border-radius:24px;padding:16px 20px 16px}
.lab{font-size:14px;color:var(--mut);font-weight:500}
.fig{font-family:'Grenze Gotisch',serif;font-weight:600;font-size:66px;line-height:1.02;margin:2px 0 4px}
.hero p{font-size:15px;font-weight:600}
.mt{height:8px;border-radius:99px;background:var(--hair);margin:10px 0 8px;overflow:hidden}
.mt i{display:block;height:100%;border-radius:99px;background:var(--ink)}
.mt.w i{background:var(--warn)}
.hf{display:flex;justify-content:space-between;font-size:12.5px;color:var(--mut)}
.due{display:flex;align-items:center;gap:10px;margin-top:12px;padding:11px 14px;border-radius:18px;font-size:13px}
.due .ic{color:var(--warn)}.due span{flex:1}.due a{font-weight:700;text-decoration:underline;text-underline-offset:3px}
.sh{display:flex;justify-content:space-between;align-items:baseline;margin:18px 6px 8px}
.pn>.sh{margin:0;padding:11px 0 5px}
.pn>.sh+.rw{border-top:0}
.sh h2{font-size:15px;font-weight:700}
.sh a{font-size:13px;font-weight:600;text-decoration:underline;text-underline-offset:3px}
.pn{border-radius:22px;padding:4px 14px;margin-top:12px}
.rw{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--hair)}
.pn>.rw:first-child{border-top:0}
.md{width:34px;height:34px;flex:none;border-radius:11px;display:grid;place-items:center;background:var(--strong);border:1px solid var(--hair);font-style:normal}
.rw .nm{flex:1;min-width:0}
.rw .nm b{display:flex;align-items:center;gap:5px;font-weight:600;font-size:15px}
.rw small{display:block;font-size:12px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rw .a{font-size:15px;font-weight:600;white-space:nowrap}
.a.inc{color:var(--pos)}.a.neg{color:var(--neg)}
.tot{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid var(--hair);padding:12px 0;color:var(--mut)}
.tot b{font-size:19px;font-weight:700;color:var(--ink)}
.tabs{position:absolute;left:12px;right:12px;bottom:14px;height:68px;border-radius:999px;display:flex;justify-content:space-around;align-items:center;padding:0 6px;z-index:3}
.tabs span{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:10px;color:var(--mut);width:70px;height:54px;border-radius:999px}
.tabs span.on{color:var(--ground);background:var(--ink);font-weight:600}
.fab{position:absolute;right:20px;bottom:94px;width:58px;height:58px;border-radius:999px;display:grid;place-items:center;background:var(--ink);color:var(--ground);box-shadow:0 14px 26px -10px var(--drop);z-index:4}
.seg2{display:flex;border-radius:999px;padding:4px}
.seg2 span{flex:1;text-align:center;font-size:13.5px;padding:8px 0;border-radius:999px;color:var(--mut);font-weight:500}
.seg2 span.on{background:var(--ink);color:var(--ground);font-weight:600}
.mo{display:flex;justify-content:space-between;align-items:center;padding:9px 14px;margin-top:10px;border-radius:999px}
.dl{font-size:12.5px;color:var(--mut);font-weight:600;margin:14px 8px 6px}
.amtb{text-align:center;padding:10px 0 6px;margin-top:10px;border-radius:24px}
.amtb small{font-size:13px;color:var(--mut)}
.amtb .fig{font-size:70px;display:flex;justify-content:center;align-items:flex-start;margin:0}
.amtb sup{font-family:'Bricolage Grotesque';font-size:28px;margin:12px 5px 0 0}
.caret{width:2px;height:50px;background:var(--ink);margin:12px 0 0 5px;animation:bl 1s steps(1) infinite}
@keyframes bl{50%{opacity:0}}
.np{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:10px 0}
.np span{height:46px;display:grid;place-items:center;font-size:23px;font-weight:500;border-radius:16px}
.fl{display:flex;align-items:center;gap:10px;border-radius:18px;padding:9px 14px}
.fl div{flex:1}.fl small{display:block;font-size:12px;color:var(--mut)}.fl b{font-weight:600;font-size:15px}
.cg{display:grid;grid-template-columns:repeat(4,1fr);gap:8px 6px}
.cg span{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11.5px;color:var(--mut)}
.cg em{width:42px;height:42px;border-radius:14px;display:grid;place-items:center;color:var(--ink);font-style:normal}
.cg span.on{color:var(--ink);font-weight:700}
.cg span.on em{background:var(--ink);color:var(--ground)}
.cta{position:absolute;left:0;right:0;bottom:0;padding:10px 14px 24px;z-index:3}
.cta button{width:100%;height:54px;border:0;border-radius:999px;background:var(--ink);color:var(--ground);font-size:16px;font-weight:600}
.bu{border-radius:22px;padding:13px 16px 12px;margin-bottom:10px}
.bh{display:flex;justify-content:space-between;align-items:baseline}
.bh h3{font-size:16px;font-weight:700}
.st{display:flex;align-items:center;gap:4px;font-size:12.5px;font-weight:600;color:var(--pos)}.st.w{color:var(--warn)}
.per{display:block;font-size:12px;color:var(--mut)}
.bu .mt{margin:9px 0 7px}
.bf{display:flex;justify-content:space-between;font-size:13px;color:var(--mut)}.bf b{color:var(--ink);font-weight:700}
/* desktop */
.sd{position:absolute;left:14px;top:14px;bottom:14px;width:214px;border-radius:26px;padding:20px 14px;display:flex;flex-direction:column;gap:2px;z-index:2}
.logo{font-family:'Grenze Gotisch',serif;font-weight:700;font-size:34px;line-height:1;margin:0 8px 18px}
.addb{display:flex;align-items:center;justify-content:center;gap:8px;height:42px;border-radius:999px;background:var(--ink);color:var(--ground);font-weight:600;margin-bottom:16px}
.ni{display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:999px;color:var(--mut);font-weight:500}
.ni.on{background:var(--strong);color:var(--ink);font-weight:700}
.tl{font-size:12.5px;color:var(--mut);margin:18px 12px 4px}
.mn{position:absolute;left:242px;right:14px;top:14px;bottom:14px;display:grid;grid-template-columns:minmax(0,1fr) 440px;gap:22px;z-index:1}
.left{position:relative;min-width:0;display:flex;flex-direction:column;gap:12px}
.left .pn,.left .due{margin:0}
.left .rw .mt{margin:6px 0 0}
.left .hd{position:relative;left:0;right:0;top:0;flex:none}
.left .hero{display:grid;grid-template-columns:auto 1fr;column-gap:34px;align-items:end;padding:18px 24px}
.left .hero .lab{grid-column:1}.left .hero .fig{grid-column:1;margin:0}.left .hero .hx{grid-column:2;grid-row:1/3}
.right{overflow:auto;scrollbar-width:none;min-height:0;padding:0 2px 12px}
.right .pn:first-child{margin-top:0}
`;

export const screens = { home, txns, add, budgets, desk };
