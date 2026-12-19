import { D } from './data.mjs';
import { ic } from './icons.mjs';

export const meta = {
  num: 3,
  slug: 'bidri',
  name: 'Bidri',
  black: true,
  blurb: 'Bidar metalware. Oxidised near-black with polished silver wire inlay; your budget is a wire laid into an engraved channel.',
  tagline: 'Bidar’s blackened metalware, inlaid with fine silver wire. Dark is the true piece — near-black, lit only by silver lines; light is the reversed casting, pewter with oxidised ink.',
  fonts: 'https://fonts.googleapis.com/css2?family=Marcellus&family=Albert+Sans:wght@400;500;600&display=swap',
  swatch: ['#ecebe7', '#161615', '#2a2c2e', '#2f6b55'],
  swatchDark: ['#0a0a09', '#171716', '#dfe1e3', '#8fb5a2'],
  notes: [
    ['Shape', 'Surfaces are outlined, not shadowed: an engraved hairline, and on the hero an inlaid double frame. 14px radii; rows are a list cut by engraved rules.'],
    ['Type', 'Marcellus — flared, engraved capitals — for the hero figure and page titles only. Albert Sans with tabular numerals for every row and label.'],
    ['Density', 'Medium. Rows carry a ringed icon and two lines; the hero takes about a third of the phone.'],
    ['Motion', 'One moment: the silver wire is laid into the hero’s channel from the left on open. Nothing else moves.'],
    ['Voice', 'Measured and plain. The product’s own words; warnings in brass, never red alarms.'],
    ['Signature', 'The inlay wire: progress is a polished silver wire pressed into a black engraved groove, with day-of-month notches cut beneath and today marked by an inlaid diamond.'],
  ],
};

const motif = `<svg class="vine" viewBox="0 0 120 120" fill="none" aria-hidden="true">
  <circle cx="92" cy="28" r="18"/><circle cx="92" cy="28" r="11"/><circle cx="92" cy="28" r="3"/>
  ${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M92 10 Q97 19 92 28 Q87 19 92 10Z" transform="rotate(${a} 92 28)"/>`).join('')}
  <path d="M74 28 C60 28 56 40 56 52 C56 66 44 72 32 72 C20 72 12 82 12 96"/>
  <path d="M56 52 Q46 44 48 34 Q58 40 56 52Z"/>
  <path d="M42 70 Q40 58 30 56 Q30 68 42 70Z"/>
  <path d="M14 88 Q4 82 6 72 Q16 78 14 88Z"/>
  <circle cx="56" cy="52" r="2"/><circle cx="32" cy="72" r="2"/>
</svg>`;

const rosette = `<svg class="ros" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>${[0, 60, 120].map((a) => `<path d="M12 2 Q15 7 12 12 Q9 7 12 2Z" transform="rotate(${a} 12 12)"/><path d="M12 22 Q15 17 12 12 Q9 17 12 22Z" transform="rotate(${a} 12 12)"/>`).join('')}</svg>`;

const wire = (pct, { notches = true, today = true, warn = false } = {}) => {
  let t = '';
  if (notches) for (let i = 1; i <= 31; i++) t += `<i class="${i === 1 || i % 5 === 0 || i === 31 ? 'k' : ''}"></i>`;
  return `<div class="wr${warn ? ' warn' : ''}">
    ${today ? `<span class="td" style="left:${D.dayPct}%"><b></b><em>Today</em></span>` : ''}
    <div class="gv"><i style="width:${pct}%"></i></div>
    ${notches ? `<div class="nt">${t}</div>` : ''}
  </div>`;
};

const tabs = (active = 'Home') =>
  `<nav class="tabs">${D.nav.map(([n, i]) => `<span${n === active ? ' class="on"' : ''}>${ic(i, 21, 1.5)}${n}</span>`).join('')}</nav>`;
const fab = `<span class="fab" aria-label="Add transaction">${ic('plus', 24, 2)}</span>`;
const ib = (i) => `<span class="ib">${ic(i, 20, 1.5)}</span>`;
const hd = (title, l = '', r = '') => `<header class="hd">${l}<h1 class="pt">${title}</h1><div class="rt">${r}</div></header>`;

const ring = (i) => `<span class="rg">${ic(i, 17, 1.5)}</span>`;
const kindIcon = { bank: 'banknote', savings: 'target', card: 'wallet' };
const row = (r) => `<div class="rw">${ring(r.icon)}<div class="nm"><b>${r.name}${r.rec ? ' ' + ic('repeat', 12, 1.75) : ''}</b><small>${r.cat} · ${r.acct}${r.tag ? ` · <span class="tg ${r.tag === 'Essential' ? 'e' : 'd'}">${r.tag}</span>` : ''}</small></div><span class="a${r.inc ? ' inc' : ''}">${r.inc ? '+' : '−'}₹${r.amt}</span></div>`;
const acc = (a) => `<div class="rw">${ring(kindIcon[a.kind])}<div class="nm"><b>${a.name}</b><small>${a.type}</small></div><span class="a${a.owed ? ' neg' : ''}">${a.owed ? '−' : ''}₹${a.bal}</span></div>`;
const due = `<div class="due">${ic('clock', 17, 1.5)}<span>${D.due.name} payment of <b>₹${D.due.amt}</b> is due in ${D.due.days} days</span>${ic('chevr', 16, 1.5)}</div>`;

const heroInner = `
  <div class="lab">Safe to spend today</div>
  <div class="fig">₹${D.safe}</div>
  <p class="sub">₹${D.left} left this month · ${D.days} days to go</p>`;
const heroFoot = `<div class="hf"><span>Spent <b>₹${D.spent}</b> of ₹${D.budget}</span><span class="ok">Under pace</span></div>`;
const hero = `<section class="hero">${motif}${heroInner}${wire(D.pct)}${heroFoot}</section>`;

const home = `
<div class="pg home-pg">
  <header class="hd"><div class="who"><h1>${D.user}</h1><p>${ic('shield', 12, 1.75)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  ${hero}
  ${due}
  <div class="sh"><h2>Where it sits</h2><a>See all</a></div>
  <div class="ls">${D.accounts.map(acc).join('')}</div>
  <div class="tot"><span>Total balance</span><b>₹${D.total}</b></div>
  <div class="sh"><h2>Latest</h2><a>See all</a></div>
  <div class="ls">${row(D.groups[0].rows[0])}</div>
</div>
${fab}${tabs('Home')}`;

const txns = `
<div class="pg">
  ${hd('Transactions', '', ib('search') + ib('eye'))}
  <div class="seg2"><span class="on">All</span><span>Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="mo"><span class="ib s">${ic('chevl', 16, 1.75)}</span><b>October 2026</b><span class="ib s">${ic('chevr', 16, 1.75)}</span></div>
  ${D.groups.map((g) => `<div class="dl">${g.date}</div><div class="ls">${g.rows.map(row).join('')}</div>`).join('')}
</div>
${fab}${tabs('Transactions')}`;

const add = `
<div class="pg">
  ${hd('Add transaction', ib('back'), '')}
  <div class="seg2"><span class="on">Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="amtb"><small>Amount</small><div class="fig"><sup>₹</sup>2,450<i class="caret"></i></div></div>
  <div class="np">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', ic('backspace', 22, 1.5)].map((k) => `<span>${k}</span>`).join('')}</div>
  <div class="fl">${ring('banknote')}<div><small>Account</small><b>HDFC Checking</b></div>${ic('chevd', 16, 1.75)}</div>
  <div class="sh"><h2>Category</h2><a>Split</a></div>
  <div class="cg">${D.cats.map(([n, i], k) => `<span${k === 0 ? ' class="on"' : ''}>${ring(i)}${n}</span>`).join('')}</div>
</div>
<div class="cta"><button>Add transaction</button></div>`;

const budgets = `
<div class="pg">
  ${hd('Budgets', ib('back'), ib('eye') + ib('plus'))}
  <div class="mo bm"><span class="ib s">${ic('chevl', 16, 1.75)}</span><b>October 2026</b><span class="ib s">${ic('chevr', 16, 1.75)}</span></div>
  ${D.budgets
    .map(
      (b, k) => `<section class="bu${k === 0 ? ' first' : ''}">
    <div class="bh"><h3>${b.name}</h3><span class="pc">${b.pct}%</span></div>
    ${wire(b.pct, { notches: k === 0, today: k === 0, warn: b.pct > 85 })}
    <div class="bf"><span>₹${b.spent} of ₹${b.limit}</span><span class="${b.pct > 85 ? 'wn' : 'ok'}">${b.state}</span></div>
  </section>`,
    )
    .join('')}
</div>
${tabs('Settings')}`;

const desk = `
<aside class="sd">
  <div class="logo">${rosette}Finio</div>
  <span class="addb">${ic('plus', 16, 2)} Add transaction</span>
  ${D.nav.map(([n, i]) => `<span class="ni${n === 'Home' ? ' on' : ''}">${ic(i, 18, 1.5)}${n}</span>`).join('')}
  <div class="gl">Tools</div>
  ${D.tools.map((t) => `<span class="ni t">${t}</span>`).join('')}
</aside>
<main class="mn">
  <header class="hd"><div class="who"><h1>${D.user}</h1><p>${ic('shield', 12, 1.75)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  <section class="hero w">${motif}<div>${heroInner}</div><div class="hw">${wire(D.pct)}${heroFoot}</div></section>
  ${due}
  <div class="cols">
    <div>
      <div class="sh"><h2>Where it sits</h2><a>See all</a></div>
      <div class="ls">${D.accounts.map(acc).join('')}</div>
      <div class="tot"><span>Total balance</span><b>₹${D.total}</b></div>
      <div class="sh"><h2>Savings goals</h2><a>See all</a></div>
      ${D.goals.map((g) => `<div class="gr"><div class="gt"><b>${g.name}</b><small>₹${g.have} of ₹${g.target}</small></div>${wire(g.pct, { notches: false, today: false })}</div>`).join('')}
    </div>
    <div>
      <div class="sh"><h2>Latest</h2><a>See all</a></div>
      <div class="ls">${D.groups.flatMap((g) => g.rows).map(row).join('')}</div>
    </div>
  </div>
</main>`;

export const css = `
.app{--bg:#ecebe7;--sf:#f6f5f2;--ink:#161615;--fig:#0e0e0d;--mut:#5d5c57;--in:#a3a49f;--in2:#77786f;--wire:#2a2c2e;--wire-hi:#5b5e61;--gv:#d9d8d2;--gvsh:inset 0 1px 1.5px rgb(0 0 0 / .22);
  --pos:#2c6a53;--neg:#9a4128;--warn:#86600d;--fabbg:#1f2123;--fabfg:#ecebe7;
  background:var(--bg);color:var(--ink);font-family:'Albert Sans',system-ui,sans-serif;font-size:14px;font-variant-numeric:tabular-nums lining-nums}
html[data-mode=dark] .app{--bg:#0a0a09;--sf:#121211;--ink:#e6e5e0;--fig:#f3efe6;--mut:#9c9b95;--in:#33332f;--in2:#5c5d59;--wire:#d9dbdd;--wire-hi:#ffffff;--gv:#030303;--gvsh:inset 0 1px 2px rgb(0 0 0 / .9),0 1px 0 rgb(255 255 255 / .06);
  --pos:#8fb8a4;--neg:#d68b70;--warn:#d1ad66;--fabbg:#d9dbdd;--fabfg:#0a0a09}
.app ::selection{background:var(--wire);color:var(--bg)}
.app .pg{position:absolute;inset:44px 0 80px;padding:6px 20px;overflow:hidden}
.hd{display:flex;align-items:center;gap:6px;padding:8px 0 14px;min-height:60px}
.hd .rt{margin-left:auto;display:flex;gap:2px}
.who h1{font-size:17px;font-weight:600;letter-spacing:-.01em}
.who p{font-size:12.5px;color:var(--mut);display:flex;align-items:center;gap:5px;margin-top:2px}
.pt{font-family:'Marcellus',serif;font-weight:400;font-size:27px;letter-spacing:.005em;line-height:1.1}
.ib{width:40px;height:40px;display:grid;place-items:center;border-radius:50%;color:var(--ink)}
.ib.s{width:32px;height:32px;border:1px solid var(--in)}
/* hero: an inlaid double frame */
.hero{position:relative;background:var(--sf);border:1px solid var(--in2);border-radius:14px;padding:18px 20px 16px;
  box-shadow:inset 0 0 0 4px var(--sf),inset 0 0 0 5px var(--in);overflow:hidden}
.vine{position:absolute;top:-2px;right:-4px;width:128px;height:128px;stroke:var(--in2);stroke-width:1;opacity:.95}
.lab{font-size:13.5px;color:var(--mut);position:relative}
.fig{font-family:'Marcellus',serif;font-size:58px;line-height:1.05;color:var(--fig);letter-spacing:.005em;margin:6px 0 4px;position:relative}
.sub{font-size:14px;color:var(--ink);position:relative;margin-bottom:16px}
.hf{display:flex;justify-content:space-between;font-size:13px;color:var(--mut);margin-top:10px}
.hf b{color:var(--ink);font-weight:600}
.ok,.wn{display:inline-flex;align-items:center;gap:6px}
.ok{color:var(--pos)}.wn{color:var(--warn)}
.ok::before,.wn::before{content:'';width:6px;height:6px;transform:rotate(45deg);background:currentColor}
/* the inlay wire */
.wr{position:relative;padding-top:18px}
.gv{height:7px;border-radius:4px;background:var(--gv);box-shadow:var(--gvsh);position:relative;overflow:hidden}
.gv i{position:absolute;left:1px;top:1.5px;bottom:1.5px;border-radius:3px;max-width:calc(100% - 2px);
  background:linear-gradient(180deg,var(--wire-hi) 0%,var(--wire) 55%,var(--wire) 100%);transform-origin:left;animation:lay 1.3s cubic-bezier(.16,1,.3,1) .15s backwards}
.wr.warn .gv i{background:linear-gradient(180deg,var(--warn),var(--warn))}
@keyframes lay{from{transform:scaleX(0)}}
.nt{display:flex;justify-content:space-between;margin-top:5px;height:6px;padding:0 1px}
.nt i{width:1px;height:3px;background:var(--in2)}.nt i.k{height:6px}
.td{position:absolute;top:0;height:30px;width:0;z-index:2}
.td b{position:absolute;top:13px;left:-4px;width:8px;height:8px;transform:rotate(45deg);background:var(--sf);border:1.5px solid var(--wire)}
.td em{position:absolute;top:-1px;left:-15px;font-style:normal;font-size:11px;color:var(--mut);white-space:nowrap}
/* alert */
.due{display:flex;align-items:center;gap:10px;margin-top:12px;padding:10px 12px;white-space:nowrap;letter-spacing:-.005em;border:1px solid var(--in);border-radius:12px;font-size:13px;color:var(--ink)}
.due>.ic:first-child{color:var(--warn)}.due span{flex:1}.due>.ic:last-child{color:var(--mut)}
/* lists */
.sh{display:flex;justify-content:space-between;align-items:baseline;margin:18px 0 2px}
.home-pg .rw{padding:8px 0}
.home-pg .sh.lt{margin-right:72px}
.sh h2{font-size:14px;font-weight:600}
.sh a{font-size:13px;color:var(--mut);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--in2)}
.rw{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--in)}
.ls .rw:last-child{border-bottom:0}
.rg{width:36px;height:36px;flex:none;border-radius:50%;border:1px solid var(--in2);display:grid;place-items:center;color:var(--ink);box-shadow:inset 0 0 0 3px var(--bg),inset 0 0 0 4px var(--in)}
.nm{flex:1;min-width:0}
.nm b{display:flex;align-items:center;gap:6px;font-weight:500;font-size:15.5px;line-height:1.25}
.nm small{display:block;font-size:12.5px;color:var(--mut);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tg.e{color:var(--pos)}.tg.d{color:var(--warn)}
.a{font-size:15.5px;font-weight:500;white-space:nowrap}
.a.inc{color:var(--pos)}.a.neg{color:var(--neg)}
.tot{display:flex;justify-content:space-between;align-items:baseline;padding:11px 0 0;border-top:1px solid var(--in2);color:var(--mut);font-size:13.5px}
.tot b{font-size:17px;color:var(--ink);font-weight:600}
/* nav */
.tabs{position:absolute;left:0;right:0;bottom:0;height:80px;background:var(--bg);border-top:1px solid var(--in);display:flex;justify-content:space-around;padding:10px 6px 0}
.tabs span{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11.5px;color:var(--mut);position:relative;width:64px}
.tabs span.on{color:var(--ink);font-weight:600}
.tabs span.on::before{content:'';position:absolute;top:-14px;width:7px;height:7px;transform:rotate(45deg);background:var(--wire)}
.fab{position:absolute;right:20px;bottom:98px;width:58px;height:58px;border-radius:50%;background:var(--fabbg);color:var(--fabfg);display:grid;place-items:center;z-index:5;
  box-shadow:inset 0 0 0 3px var(--fabbg),inset 0 0 0 4px var(--fabfg),0 10px 22px -10px rgb(0 0 0 / .55)}
/* txns */
.seg2{display:flex;border:1px solid var(--in2);border-radius:12px;padding:3px;margin-bottom:4px}
.seg2 span{flex:1;text-align:center;font-size:13.5px;color:var(--mut);padding:7px 0;border-radius:9px}
.seg2 span.on{background:var(--ink);color:var(--bg);font-weight:600}
.mo{display:flex;justify-content:space-between;align-items:center;padding:12px 0 0;font-size:15px}
.mo b{font-weight:600}
.dl{font-size:12.5px;color:var(--mut);margin:16px 0 0;padding-bottom:2px}
/* add */
.amtb{text-align:center;padding:14px 0 6px}.amtb small{font-size:13px;color:var(--mut)}
.amtb .fig{font-size:64px;margin:4px 0 0;display:flex;justify-content:center;align-items:flex-start}
.amtb sup{font-size:26px;color:var(--mut);margin:10px 6px 0 0}
.caret{width:2px;height:56px;background:var(--wire);margin:8px 0 0 6px;animation:bl 1s steps(1) infinite}
@keyframes bl{50%{opacity:0}}
.np{display:grid;grid-template-columns:repeat(3,1fr);margin:8px 0 12px;border-top:1px solid var(--in)}
.np span{height:50px;display:grid;place-items:center;font-size:24px;font-weight:500;border-bottom:1px solid var(--in)}
.np span:nth-child(3n+2){border-left:1px solid var(--in);border-right:1px solid var(--in)}
.fl{display:flex;align-items:center;gap:12px;padding:8px 12px;border:1px solid var(--in2);border-radius:12px}
.fl div{flex:1}.fl small{display:block;font-size:12px;color:var(--mut)}.fl b{font-weight:500;font-size:15.5px}
.cg{display:grid;grid-template-columns:repeat(4,1fr);gap:10px 4px;padding-top:6px}
.cg span{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:11.5px;color:var(--mut)}
.cg span.on{color:var(--ink);font-weight:600}
.cg span.on .rg{background:var(--wire);color:var(--bg);border-color:var(--wire);box-shadow:inset 0 0 0 3px var(--wire),inset 0 0 0 4px var(--bg)}
.cta{position:absolute;left:0;right:0;bottom:0;padding:12px 20px 30px;background:var(--bg);border-top:1px solid var(--in)}
.cta button{width:100%;height:54px;border:0;border-radius:14px;background:var(--fabbg);color:var(--fabfg);font-size:16px;font-weight:600;box-shadow:inset 0 0 0 3px var(--fabbg),inset 0 0 0 4px var(--fabfg)}
/* budgets */
.mo.bm{padding:0 0 6px}
.bu{padding:16px 0 14px;border-bottom:1px solid var(--in)}
.bu:last-child{border-bottom:0}
.bh{display:flex;justify-content:space-between;align-items:baseline}
.bh h3{font-size:16px;font-weight:600}
.pc{font-family:'Marcellus',serif;font-size:26px;color:var(--fig)}
.bu .wr{padding-top:10px}
.bu.first .wr{padding-top:18px}
.bf{display:flex;justify-content:space-between;font-size:13px;color:var(--mut);margin-top:9px}
/* desktop */
.sd{position:absolute;left:0;top:0;bottom:0;width:232px;background:var(--sf);border-right:1px solid var(--in);padding:28px 18px;display:flex;flex-direction:column;gap:2px}
.logo{display:flex;align-items:center;gap:10px;font-family:'Marcellus',serif;font-size:22px;margin:0 8px 26px}
.ros{width:26px;height:26px;stroke:var(--ink);stroke-width:1}
.addb{display:flex;align-items:center;justify-content:center;gap:8px;height:42px;border-radius:12px;background:var(--fabbg);color:var(--fabfg);font-weight:600;margin-bottom:18px;box-shadow:inset 0 0 0 3px var(--fabbg),inset 0 0 0 4px var(--fabfg)}
.ni{display:flex;align-items:center;gap:11px;padding:8px 10px;border-radius:10px;color:var(--mut);font-size:14px}
.ni.on{color:var(--ink);font-weight:600;background:var(--bg);box-shadow:inset 0 0 0 1px var(--in)}
.ni.t{padding:6px 10px}
.gl{font-size:12.5px;color:var(--mut);margin:20px 10px 4px}
.mn{position:absolute;left:232px;right:0;top:0;bottom:0;padding:22px 48px;overflow:hidden}
.mn .hd{padding-top:0}
.hero.w{display:grid;grid-template-columns:auto 1fr;gap:0 64px;align-items:end;padding:24px 140px 20px 28px}
.hero.w .fig{font-size:64px}.hero.w .sub{margin-bottom:2px}
.hero.w .vine{width:150px;height:150px;right:-2px;top:-4px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 56px}
.gr{padding:10px 0 12px;border-bottom:1px solid var(--in)}.gr:last-child{border-bottom:0}
.gt{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:-6px}
.gt b{font-weight:500;font-size:15px}.gt small{font-size:12.5px;color:var(--mut)}
.gr .wr{padding-top:12px}
`;

export const screens = { home, txns, add, budgets, desk };
