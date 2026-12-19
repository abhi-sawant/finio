import { D } from './data.mjs';
import { ic } from './icons.mjs';

export const meta = {
  num: 5,
  slug: 'khilona',
  name: 'Khilona',
  blurb: 'Channapatna lacquer toys. Glossy turned-wood beads in vermilion, turmeric, leaf and indigo on pale maple; your month’s budget is a stacking toy on a spindle.',
  tagline: 'Channapatna lacquered toys — turned maple, glossy lac colour, beads on a spindle. Warm and tactile without being childish: the month’s budget stacks up like a toy, one bead at a time.',
  fonts: 'https://fonts.googleapis.com/css2?family=Baloo+Bhai+2:wght@500;600;700;800&family=Hanken+Grotesk:wght@400;500;600&display=swap',
  swatch: ['#f6efe2', '#2b1d3a', '#d8401f', '#e9a91a', '#2f8a4a', '#33459c'],
  swatchDark: ['#170d09', '#f5e9d8', '#ff6a45', '#f4bd3a', '#5ec27a', '#8495ff'],
  notes: [
    ['Shape', 'Turned profiles. Controls are beads and capsules with one glossy highlight; cards are 16px maple panels with a soft lacquer shadow. Accounts carry a concentric turned-ring disc in their type’s lac colour.'],
    ['Type', 'Baloo Bhai 2 (Ek Type) at 700–800 for the hero figure and titles — round, warm, Indian-made. Hanken Grotesk for rows and labels, tabular figures throughout.'],
    ['Density', 'Medium. Panels group the dashboard; lists stay as plain rows inside one panel, never a card per row.'],
    ['Motion', 'One authored moment: the add top does a single slow spin when Home opens, and the spent beads slide onto the spindle. Everything else is instant.'],
    ['Voice', 'Friendly and plain — the product’s own labels. Nothing cute in the copy; the warmth lives in the material.'],
    ['Signature', 'The stacking spindle: the month’s budget as ten turned beads. Lacquered beads are what you’ve spent, bare maple beads are what’s left, and a small peg marks today.'],
  ],
};

const LAC = ['var(--ver)', 'var(--tur)', 'var(--leaf)', 'var(--ind)'];
// Ten beads; filled = spent share. `hot` paints every filled bead vermilion (near limit).
const spindle = (pct, label, cls = '', hot = false) => {
  const n = 10;
  const filled = Math.round((pct / 100) * n);
  let b = '';
  for (let i = 0; i < n; i++) {
    const on = i < filled;
    b += `<i class="bd${on ? ' on' : ''}" style="${on ? `--c:${hot ? 'var(--ver)' : LAC[i % 4]};animation-delay:${120 + i * 70}ms` : ''}"></i>`;
  }
  return `<div class="sp ${cls}" role="img" aria-label="${label}, ${pct}% of budget used">
  <span class="rod"></span><span class="cap l"></span>${b}<span class="cap r"></span>
  ${cls.includes('nt') ? '' : `<span class="peg" style="left:calc(14px + (100% - 28px) * ${D.dayPct / 100})"><u>Today</u></span>`}
</div>`;
};
const ring = (kind) => `<span class="rg ${kind}" aria-hidden="true"><i></i></span>`;
const tabs = (active = 'Home') =>
  `<nav class="tabs">${D.nav.map(([n, i]) => `<span${n === active ? ' class="on"' : ''}>${ic(i, 21, n === active ? 2 : 1.6)}<b>${n}</b></span>`).join('')}</nav>`;
const fab = `<span class="fab" aria-label="Add transaction"><span class="top">${ic('plus', 24, 2.4)}</span></span>`;
const ib = (i) => `<span class="ib">${ic(i, 19, 1.8)}</span>`;
const hd = (title, l = '', r = '') => `<header class="hd">${l}<div class="ti"><h1>${title}</h1></div><div class="rt">${r}</div></header>`;

const row = (r) => `<div class="rw"><span class="ci${r.inc ? ' inc' : ''}">${ic(r.icon, 18, 1.8)}</span><div class="nm"><b>${r.name}${r.rec ? ' ' + ic('repeat', 13, 2) : ''}</b><small>${r.cat} · ${r.acct}${r.tag ? ` · <span class="tg${r.tag === 'Essential' ? ' e' : ' d'}">${r.tag}</span>` : ''}</small></div><span class="a${r.inc ? ' inc' : ''}">${r.inc ? '+' : '−'}₹${r.amt}</span></div>`;
const acc = (a) => `<div class="rw ac">${ring(a.kind)}<div class="nm"><b>${a.name}</b><small>${a.type}</small></div><span class="a${a.owed ? ' neg' : ''}">${a.owed ? '−' : ''}₹${a.bal}</span></div>`;
const due = `<div class="due">${ic('clock', 18, 2)}<span>${D.due.name} payment of <b>₹${D.due.amt}</b> is due in ${D.due.days} days</span><a>Pay</a></div>`;

const heroInner = `<div class="lab">Safe to spend today</div>
  <div class="fig">₹${D.safe}</div>
  <p class="sub">₹${D.left} left this month · ${D.days} days to go</p>`;
const heroFoot = `<div class="hf"><span>Spent <b>₹${D.spent}</b> of ₹${D.budget}</span><span class="ok"><i></i>Under pace</span></div>`;
const hero = `<section class="hero">${heroInner}${spindle(D.pct, `Spent ₹${D.spent} of ₹${D.budget}`)}${heroFoot}</section>`;

const home = `
<div class="pg">
  <header class="hd"><div class="ti"><h1 class="nm0">Hi, ${D.user}</h1><p>${ic('shield', 13, 2)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  ${hero}
  ${due}
  <div class="sh"><h2>Where it sits</h2><a>See all</a></div>
  <section class="pn">${D.accounts.map(acc).join('')}<div class="tot"><span>Total balance</span><b>₹${D.total}</b></div></section>
  <div class="sh"><h2>Latest</h2><a>See all</a></div>
  <section class="pn">${row(D.groups[0].rows[0])}</section>
</div>
${fab}${tabs('Home')}`;

const txns = `
<div class="pg">
  ${hd('Transactions', '', ib('search') + ib('eye'))}
  <div class="seg"><span class="on">All</span><span>Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="mo"><span class="bb">${ic('chevl', 16, 2)}</span><b>October 2026</b><span class="bb">${ic('chevr', 16, 2)}</span></div>
  ${D.groups.map((g) => `<div class="dl">${g.date}</div><section class="pn">${g.rows.map(row).join('')}</section>`).join('')}
</div>
${fab}${tabs('Transactions')}`;

const add = `
<div class="pg">
  ${hd('Add transaction', ib('back'), '')}
  <div class="seg"><span class="on ex">Expense</span><span>Income</span><span>Transfer</span></div>
  <div class="amtb"><small>Amount</small><div class="fig"><sup>₹</sup>2,450<i class="caret"></i></div></div>
  <div class="np">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', ic('backspace', 22, 1.8)].map((k) => `<span>${k}</span>`).join('')}</div>
  <div class="fl">${ring('bank')}<div><small>Account</small><b>HDFC Checking</b></div>${ic('chevd', 18, 2)}</div>
  <div class="sh"><h2>Category</h2><a>Split</a></div>
  <div class="cg">${D.cats.map(([n, i], k) => `<span${k === 0 ? ' class="on"' : ''}><i>${ic(i, 20, 1.8)}</i>${n}</span>`).join('')}</div>
</div>
<div class="cta"><button>Add transaction</button></div>`;

const budgets = `
<div class="pg">
  ${hd('Budgets', ib('back'), ib('eye') + ib('plus'))}
  ${D.budgets
    .map(
      (b) => `<section class="pn bu">
    <div class="bh"><div><h3>${b.name}</h3><small>Monthly · October 2026</small></div><span class="pc${b.pct > 85 ? ' wn' : ''}">${b.pct}%</span></div>
    ${spindle(b.pct, `₹${b.spent} of ₹${b.limit}`, 'sm nt', b.pct > 85)}
    <div class="bf"><span>₹${b.spent} of ₹${b.limit}</span><span class="${b.pct > 85 ? 'wn' : 'ok'}"><i></i>${b.state}</span></div>
  </section>`,
    )
    .join('')}
</div>
${tabs('Settings')}`;

const desk = `
<aside class="sd">
  <div class="logo"><span class="lg">${ring('bank')}</span>Finio</div>
  <span class="addb">${ic('plus', 17, 2.4)} Add transaction</span>
  ${D.nav.map(([n, i]) => `<span class="ni${n === 'Home' ? ' on' : ''}">${ic(i, 18, 1.8)}${n}</span>`).join('')}
  <div class="gl">Tools</div>
  ${D.tools.map((t) => `<span class="ni t">${t}</span>`).join('')}
</aside>
<main class="mn">
  <header class="hd"><div class="ti"><h1 class="nm0">Hi, ${D.user}</h1><p>${ic('shield', 13, 2)} Kept only on this device</p></div><div class="rt">${ib('eye')}${ib('sliders')}</div></header>
  <section class="hero w">
    <div>${heroInner}</div>
    <div class="spw">${spindle(D.pct, `Spent ₹${D.spent} of ₹${D.budget}`)}${heroFoot}</div>
  </section>
  ${due}
  <div class="cols">
    <div>
      <div class="sh"><h2>Where it sits</h2><a>See all</a></div>
      <section class="pn">${D.accounts.map(acc).join('')}<div class="tot"><span>Total balance</span><b>₹${D.total}</b></div></section>
      <div class="sh"><h2>Savings goals</h2><a>See all</a></div>
      <section class="pn">${D.goals.map((g) => `<div class="rw g"><div class="nm"><b>${g.name}</b><small>₹${g.have} of ₹${g.target}</small></div>${spindle(g.pct, g.name, 'xs nt')}</div>`).join('')}</section>
    </div>
    <div>
      <div class="sh"><h2>Latest</h2><a>See all</a></div>
      <section class="pn">${D.groups.flatMap((g) => g.rows).map(row).join('')}</section>
    </div>
  </div>
</main>`;

export const css = `
.app{--bg:#f6efe2;--wood:#ead9bd;--wood2:#dcc29b;--pnl:#fffaf1;--ink:#2b1d3a;--mut:#6e5b52;--line:#e6d7bf;
  --ver:#d8401f;--tur:#e9a91a;--leaf:#2f8a4a;--ind:#33459c;
  --pos:#1f7a3e;--neg:#b9321a;--warn:#8a5a00;--acc:#33459c;
  --sh:0 14px 26px -18px rgb(110 60 20 / .45);--gloss:inset 0 2px 0 rgb(255 255 255 / .55),inset 0 -3px 6px rgb(60 20 0 / .18);
  background:var(--bg);color:var(--ink);font-family:'Hanken Grotesk',system-ui,sans-serif;font-size:14px;font-variant-numeric:tabular-nums}
html[data-mode=dark] .app{--bg:#170d09;--wood:#3f281b;--wood2:#4c3021;--pnl:#22140e;--ink:#f5e9d8;--mut:#bfa38d;--line:#36231a;
  --ver:#ff6a45;--tur:#f4bd3a;--leaf:#5ec27a;--ind:#8495ff;
  --pos:#7fd697;--neg:#ff8a6b;--warn:#f6c65a;--acc:#9aa8ff;
  --sh:0 16px 28px -16px rgb(0 0 0 / .6);--gloss:inset 0 2px 0 rgb(255 255 255 / .35),inset 0 -3px 6px rgb(0 0 0 / .3)}
.app ::selection{background:var(--tur);color:#2b1d3a}
.app .pg{position:absolute;inset:44px 0 82px;padding:6px 18px;overflow:hidden}
.hd{display:flex;align-items:center;gap:8px;padding:8px 0 12px}
.hd .ti{flex:1;min-width:0}
.hd h1{font-family:'Baloo Bhai 2',sans-serif;font-size:28px;font-weight:700;letter-spacing:-.01em;line-height:1.1}
.hd h1.nm0{font-size:22px}
.hd p{font-size:13px;color:var(--mut);display:flex;gap:5px;align-items:center;margin-top:1px}
.hd .rt{display:flex;gap:8px}
.ib{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;color:var(--ink);background:var(--pnl);box-shadow:var(--sh)}
.hero{background:var(--pnl);border-radius:16px;padding:14px 16px 12px;box-shadow:var(--sh)}
.lab{font-size:14px;color:var(--mut);font-weight:500}
.fig{font-family:'Baloo Bhai 2',sans-serif;font-size:54px;font-weight:800;letter-spacing:-.02em;line-height:1;margin:6px 0 2px}
.sub{font-size:14.5px;color:var(--ink);margin-bottom:10px}
/* the spindle */
.sp{position:relative;height:50px;display:flex;align-items:center;gap:3px;padding:0 14px;margin-top:6px}
.sp .rod{position:absolute;left:4px;right:4px;top:50%;height:6px;margin-top:-3px;border-radius:3px;background:var(--wood2)}
.sp .cap{position:absolute;top:50%;width:12px;height:22px;margin-top:-11px;border-radius:6px;background:var(--ind);box-shadow:var(--gloss)}
.sp .cap.l{left:0}.sp .cap.r{right:0}
.bd{position:relative;flex:1;height:38px;border-radius:50%/50%;background:var(--wood);box-shadow:inset 0 2px 0 rgb(255 255 255 / .35),inset 0 -4px 6px rgb(120 70 20 / .18)}
.bd::after{content:'';position:absolute;left:22%;top:12%;width:30%;height:22%;border-radius:50%;background:rgb(255 255 255 / .35)}
.bd.on{background:var(--c);box-shadow:var(--gloss),0 6px 10px -6px rgb(80 30 0 / .5);animation:slide .7s cubic-bezier(.16,1,.3,1) backwards}
.bd.on::after{background:rgb(255 255 255 / .55)}
@keyframes slide{from{transform:translateX(-60px);opacity:0}}
.hero .sp:not(.nt){margin-top:16px}
.peg{position:absolute;top:-8px;bottom:-6px;width:2px;margin-left:-1px;background:var(--ink);border-radius:2px;z-index:3}
.peg::before{content:'';position:absolute;top:-2px;left:-4px;width:10px;height:10px;border-radius:50%;background:var(--ink)}
.peg u{position:absolute;left:9px;top:-7px;text-decoration:none;font-size:11.5px;font-weight:600;color:var(--ink);white-space:nowrap}
.hf{display:flex;justify-content:space-between;font-size:13px;color:var(--mut);margin-top:8px}
.hf b{color:var(--ink);font-weight:600}
.ok,.wn{display:inline-flex;align-items:center;gap:6px;font-weight:600}
.ok{color:var(--pos)}.wn{color:var(--warn)}
.ok i,.wn i{width:8px;height:8px;border-radius:50%;background:currentColor}
.due{display:flex;align-items:center;gap:10px;margin-top:12px;padding:11px 12px 11px 14px;border-radius:16px;background:color-mix(in srgb,var(--ver) 12%,var(--pnl));color:var(--ink);font-size:13.5px;line-height:1.35}
.due .ic{color:var(--neg)}.due span{flex:1}
.due a{background:var(--ver);color:#fff;font-weight:600;padding:6px 14px;border-radius:99px;box-shadow:var(--gloss)}
.sh{display:flex;justify-content:space-between;align-items:baseline;margin:14px 4px 6px}
.sh h2{font-family:'Baloo Bhai 2',sans-serif;font-size:18px;font-weight:700}
.sh a{font-size:13px;color:var(--acc);font-weight:600}
.pn{background:var(--pnl);border-radius:16px;padding:4px 14px;box-shadow:var(--sh)}
.rw{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}
.pn .rw:last-child{border-bottom:0}
.rw .nm{flex:1;min-width:0}
.rw .nm b{display:flex;align-items:center;gap:5px;font-weight:600;font-size:15.5px;line-height:1.25}
.rw small{display:block;font-size:12.5px;color:var(--mut);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rw .a{font-size:15.5px;font-weight:600;white-space:nowrap}
.a.inc{color:var(--pos)}.a.neg{color:var(--neg)}
.ci{width:36px;height:36px;border-radius:50%;flex:none;display:grid;place-items:center;background:var(--wood);color:var(--ink)}
.ci.inc{background:color-mix(in srgb,var(--leaf) 22%,var(--pnl));color:var(--pos)}
.tg.e{color:var(--pos)}.tg.d{color:var(--warn)}
/* turned-ring disc: account type decides the lac */
.rg{--c:var(--ind);display:inline-block;width:36px;height:36px;border-radius:50%;flex:none;position:relative;background:radial-gradient(circle,var(--pnl) 0 18%,var(--c) 19% 38%,var(--tur) 39% 46%,var(--c) 47% 100%);box-shadow:var(--gloss),0 5px 9px -5px rgb(80 30 0 / .5)}
.rg i{position:absolute;left:24%;top:12%;width:30%;height:18%;border-radius:50%;background:rgb(255 255 255 / .45)}
.rg.savings{--c:var(--leaf)}.rg.card{--c:var(--ver)}
.tot{display:flex;justify-content:space-between;align-items:baseline;padding:10px 0 8px;border-top:1px dashed var(--wood2);color:var(--mut);font-weight:500}
.tot{padding-right:0}.pg .tot b{margin-right:0}.tot b{font-family:'Baloo Bhai 2',sans-serif;font-size:22px;font-weight:700;color:var(--ink)}
.tabs{position:absolute;left:0;right:0;bottom:0;height:82px;background:var(--pnl);border-radius:22px 22px 0 0;box-shadow:0 -10px 24px -18px rgb(80 40 10 / .45);display:flex;justify-content:space-around;padding:10px 4px 0}
.tabs span{display:flex;flex-direction:column;align-items:center;gap:4px;color:var(--mut);font-size:11.5px;min-width:60px}
.tabs b{font-weight:500}
.tabs span.on{color:var(--ink)}.tabs span.on b{font-weight:700}
.tabs span.on .ic{background:var(--tur);color:#2b1d3a;border-radius:99px;width:52px;padding:3px 0;height:27px;box-shadow:var(--gloss)}
.fab{position:absolute;right:18px;bottom:94px;width:60px;height:60px;border-radius:50%;background:var(--ver);color:#fff;display:grid;place-items:center;z-index:5;
  box-shadow:inset 0 3px 0 rgb(255 255 255 / .45),inset 0 -6px 10px rgb(90 10 0 / .35),0 14px 22px -10px rgb(150 40 10 / .7)}
.fab::before{content:'';position:absolute;inset:9px;border-radius:50%;border:3px solid var(--tur)}
.fab .top{display:grid;place-items:center;animation:spin 1.6s cubic-bezier(.16,1,.3,1) .2s backwards}
@keyframes spin{from{transform:rotate(-540deg)}}
.seg{display:flex;background:var(--wood);border-radius:99px;padding:4px;gap:2px}
.seg span{flex:1;text-align:center;font-size:13.5px;font-weight:500;color:var(--mut);padding:8px 0;border-radius:99px}
.seg span.on{background:var(--pnl);color:var(--ink);font-weight:700;box-shadow:0 4px 8px -4px rgb(80 40 10 / .35)}
.seg span.on.ex{background:var(--ver);color:#fff;box-shadow:var(--gloss)}
.mo{display:flex;justify-content:space-between;align-items:center;padding:14px 0 2px}
.mo b{font-family:'Baloo Bhai 2',sans-serif;font-size:18px;font-weight:700}
.bb{width:34px;height:34px;border-radius:50%;background:var(--pnl);display:grid;place-items:center;box-shadow:var(--sh)}
.dl{font-size:13px;color:var(--mut);font-weight:600;margin:14px 4px 6px}
.amtb{text-align:center;padding:4px 0 2px}.amtb small{font-size:13px;color:var(--mut);font-weight:500}
.amtb .fig{margin:0;font-size:68px;display:flex;justify-content:center;align-items:flex-start}
.amtb sup{font-size:30px;color:var(--mut);margin:10px 4px 0 0}
.caret{width:3px;height:54px;border-radius:2px;background:var(--ver);margin:8px 0 0 5px;animation:bl 1s steps(1) infinite}
@keyframes bl{50%{opacity:0}}
.np{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:6px 0 10px}
.np span{height:48px;display:grid;place-items:center;font-family:'Baloo Bhai 2',sans-serif;font-size:25px;font-weight:600;color:var(--ink);background:var(--pnl);border-radius:99px;box-shadow:inset 0 2px 0 rgb(255 255 255 / .5),0 6px 10px -8px rgb(80 40 10 / .5)}
html[data-mode=dark] .np span{box-shadow:inset 0 1px 0 rgb(255 255 255 / .1),0 6px 10px -8px rgb(0 0 0 / .6)}
.fl{display:flex;align-items:center;gap:12px;background:var(--pnl);border-radius:16px;padding:9px 14px;box-shadow:var(--sh)}
.fl div{flex:1}.fl small{display:block;font-size:12px;color:var(--mut)}.fl b{font-weight:600;font-size:15.5px}
.fl .rg{width:30px;height:30px}
.add .sh,.pg .sh{margin-top:14px}
.cg{display:grid;grid-template-columns:repeat(4,1fr);gap:10px 4px}
.cg span{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:12px;color:var(--mut);font-weight:500}
.cg i{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:var(--wood);color:var(--ink)}
.cg span.on{color:var(--ink);font-weight:700}.cg span.on i{background:var(--tur);color:#2b1d3a;box-shadow:var(--gloss)}
.cta{position:absolute;left:0;right:0;bottom:0;padding:12px 18px 30px;background:var(--bg)}
.cta button{width:100%;height:54px;border:0;border-radius:99px;background:var(--ind);color:#fff;font-size:16px;font-weight:700;box-shadow:var(--gloss),0 12px 20px -12px rgb(30 40 120 / .7)}
html[data-mode=dark] .cta button{background:#4a5bd0}
.bu{padding:14px 14px 12px;margin-bottom:12px}
.bh{display:flex;justify-content:space-between;align-items:flex-start}
.bh h3{font-family:'Baloo Bhai 2',sans-serif;font-size:18px;font-weight:700;line-height:1.2}
.bh small{font-size:12.5px;color:var(--mut)}
.pc{font-family:'Baloo Bhai 2',sans-serif;font-size:26px;font-weight:800;line-height:1}
.pc.wn{color:var(--neg);font-weight:800}
.sp.sm{height:40px;margin-top:4px}.sp.sm .bd{height:26px}.sp.sm .cap{height:16px;margin-top:-8px;width:10px}
.bf{display:flex;justify-content:space-between;font-size:13px;color:var(--mut);margin-top:6px}
/* desktop */
.sd{position:absolute;left:0;top:0;bottom:0;width:228px;background:var(--pnl);padding:26px 18px;display:flex;flex-direction:column;gap:2px;box-shadow:10px 0 30px -26px rgb(80 40 10 / .5)}
.logo{font-family:'Baloo Bhai 2',sans-serif;font-size:24px;font-weight:800;display:flex;align-items:center;gap:10px;margin:0 6px 22px}
.lg .rg{width:30px;height:30px}
.addb{display:flex;align-items:center;justify-content:center;gap:8px;background:var(--ver);color:#fff;font-weight:700;border-radius:99px;padding:11px 0;margin-bottom:18px;box-shadow:var(--gloss),0 10px 18px -10px rgb(150 40 10 / .7)}
.ni{display:flex;align-items:center;gap:11px;padding:8px 12px;color:var(--mut);font-size:14.5px;font-weight:500;border-radius:99px}
.ni.on{background:var(--tur);color:#2b1d3a;font-weight:700;box-shadow:var(--gloss)}
.ni.t{padding:6px 12px}
.gl{font-size:12.5px;font-weight:600;color:var(--mut);margin:20px 12px 4px}
.mn{position:absolute;left:228px;right:0;top:0;bottom:0;padding:18px 44px;overflow:hidden}
.mn .hd{padding-top:0}
.hero.w{display:grid;grid-template-columns:auto 1fr;gap:0 56px;align-items:center;padding:16px 26px}
.mn .rw{padding:8px 0}
.hero.w .fig{font-size:72px}.hero.w .sub{margin-bottom:0}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 28px}
.rw.g .sp.xs{width:170px;height:30px;padding:0 10px;margin:0}.sp.xs .bd{height:18px}.sp.xs .cap{width:8px;height:12px;margin-top:-6px}.sp.xs .rod{height:4px;margin-top:-2px}
`;

export const screens = { home, txns, add, budgets, desk };
