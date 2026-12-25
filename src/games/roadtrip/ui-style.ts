// The interface's look: cream paper washes with a soft hand-drawn edge (ref/roadtrip/7.webp),
// a warm rounded font from the system, everything sized from the game frame's width (--u is
// the frame's width / 1344, the reference width).

const FONT = `"Avenir Next Rounded", "Nunito", "SF Pro Rounded", ui-rounded, "Avenir Next", "Avenir", "Segoe UI", "Trebuchet MS", system-ui, sans-serif`;

export const CSS = `
#rtui { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 20; --u: 1;
  font-family: ${FONT}; color: #4b3a2a; font-size: calc(19px * var(--u)); line-height: 1.25; -webkit-font-smoothing: antialiased; }
#rtui * { box-sizing: border-box; }
#rtui .rtui-ico { image-rendering: pixelated; width: calc(26px * var(--u)); height: calc(26px * var(--u)); flex: none; }
#rtui .rtui-pop { transition: opacity .7s ease, transform .9s cubic-bezier(.2,.8,.25,1), filter .7s; }
#rtui.hush .rtui-pop { opacity: 0 !important; }

/* A cream wash: pale paper, barely-there pencil edge, soft shadow, slightly uneven corners. */
#rtui .rtui-card { position: absolute; display: flex; align-items: center; gap: calc(10px * var(--u));
  padding: calc(9px * var(--u)) calc(16px * var(--u)) calc(10px * var(--u)) calc(12px * var(--u));
  background:
    radial-gradient(120% 90% at 20% 10%, rgba(255,251,240,.86), rgba(250,242,222,.74) 60%, rgba(244,232,206,.66));
  border-radius: calc(14px * var(--u)) calc(19px * var(--u)) calc(16px * var(--u)) calc(21px * var(--u)) / calc(18px * var(--u)) calc(14px * var(--u)) calc(20px * var(--u)) calc(15px * var(--u));
  box-shadow: 0 calc(3px * var(--u)) calc(14px * var(--u)) rgba(70,46,22,.16), inset 0 0 0 calc(1px * var(--u)) rgba(150,118,78,.2), inset 0 calc(-2px * var(--u)) calc(6px * var(--u)) rgba(190,160,110,.12);
  opacity: 0; transform: translateY(calc(8px * var(--u))); }
#rtui .rtui-card.on { opacity: 1; transform: none; }
#rtui .rtui-card::after { content: ""; position: absolute; inset: calc(-1.5px * var(--u)) calc(-1px * var(--u)) calc(-1px * var(--u)) calc(-2px * var(--u)); pointer-events: none;
  border: calc(1.2px * var(--u)) solid rgba(122,92,58,.22); border-radius: calc(17px * var(--u)) calc(15px * var(--u)) calc(21px * var(--u)) calc(14px * var(--u)) / calc(14px * var(--u)) calc(19px * var(--u)) calc(15px * var(--u)) calc(20px * var(--u)); transform: rotate(-.35deg); }
#rtui .rtui-card .t { font-weight: 600; letter-spacing: .01em; white-space: nowrap; }
#rtui .rtui-card .v { font-size: .82em; color: #7a6450; white-space: nowrap; }

/* Objective: top right. */
#rtui .rtui-obj { right: 2.6%; top: 4.2%; max-width: 94.8%; box-sizing: border-box; transform: translateX(calc(14px * var(--u))); padding-right: calc(10px * var(--u)); }
#rtui .rtui-obj.on { transform: none; }
#rtui .rtui-obj > div { min-width: 0; }
#rtui .rtui-obj .t { white-space: normal; }
#rtui .rtui-obj .rtui-ico.big { width: calc(44px * var(--u)); height: calc(44px * var(--u)); margin-left: calc(4px * var(--u)); }
#rtui .rtui-bar { height: calc(5px * var(--u)); margin-top: calc(5px * var(--u)); border-radius: 9px; background: rgba(150,118,78,.18); overflow: hidden; }
#rtui .rtui-bar i { display: block; height: 100%; width: 0; border-radius: 9px; background: linear-gradient(90deg, #e9a24a, #d9783a); transition: width .5s ease; }
#rtui .rtui-obj.done .rtui-bar i { background: linear-gradient(90deg, #9bc274, #6e9e4c); }
#rtui .rtui-obj .chk { position: absolute; left: calc(-12px * var(--u)); top: calc(-10px * var(--u)); width: calc(30px * var(--u)); height: calc(30px * var(--u));
  opacity: 0; transform: scale(.4) rotate(-20deg); transition: opacity .3s, transform .5s cubic-bezier(.3,1.6,.5,1); }
#rtui .rtui-obj.done .chk { opacity: 1; transform: none; }

/* The place card: top left, on coming into a new landscape. */
#rtui .rtui-place { left: 2.6%; top: 11%; transform: translateX(calc(-14px * var(--u))); padding-right: calc(20px * var(--u)); }
#rtui .rtui-place.on { transform: none; }
#rtui .rtui-place .rtui-ico { width: calc(38px * var(--u)); height: calc(38px * var(--u)); }
#rtui .rtui-place .k { font-size: .62em; text-transform: uppercase; letter-spacing: .16em; color: #b8642e; font-weight: 700; }
#rtui .rtui-place .t { font-size: 1.12em; }

/* Combo: bottom left, beside the notebook-and-compass. */
#rtui .rtui-combo { position: absolute; left: 2.6%; bottom: max(6.5%, 44px); display: flex; align-items: center; gap: calc(8px * var(--u)); opacity: 0; transform: translateY(calc(10px * var(--u))); }
#rtui .rtui-combo.on { opacity: 1; transform: none; }
#rtui .rtui-combo .book { width: calc(74px * var(--u)); height: calc(74px * var(--u)); image-rendering: pixelated; transform: rotate(-6deg); filter: drop-shadow(0 calc(3px * var(--u)) calc(4px * var(--u)) rgba(40,26,12,.35)); }
#rtui .rtui-combo .rtui-card { position: relative; opacity: 1; transform: none; padding-right: calc(34px * var(--u)); }
#rtui .rtui-combo .rtui-card::before { content: ""; position: absolute; left: calc(-9px * var(--u)); top: 50%; margin-top: calc(-8px * var(--u));
  border: calc(8px * var(--u)) solid transparent; border-right-color: rgba(251,244,226,.86); border-left: 0; }
#rtui .rtui-combo .lines { display: flex; flex-direction: column; }
#rtui .rtui-combo .plane { position: absolute; right: calc(-8px * var(--u)); top: calc(-12px * var(--u)); width: calc(30px * var(--u)); height: calc(30px * var(--u)); transform: rotate(-8deg); }
#rtui .rtui-combo .n { display: inline-block; font-weight: 700; color: #b8642e; }
#rtui .rtui-combo .n.bump { animation: rtui-bump .45s cubic-bezier(.3,1.7,.5,1); }
@keyframes rtui-bump { 0% { transform: scale(1) } 35% { transform: scale(1.32) translateY(-12%) } 100% { transform: scale(1) } }

/* Key prompt: near the hand, a round key glyph, a label and the curved glass meter. */
#rtui .rtui-prompt { position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: calc(8px * var(--u)); opacity: 0;
  transition: opacity .5s ease; will-change: transform; }
#rtui .rtui-prompt.on { opacity: 1; }
#rtui .rtui-key { display: inline-flex; align-items: center; justify-content: center; min-width: calc(28px * var(--u)); height: calc(28px * var(--u));
  padding: 0 calc(7px * var(--u)); border-radius: 99px; border: calc(1.6px * var(--u)) solid #5a4330; background: rgba(255,251,240,.9);
  font-weight: 700; font-size: .82em; color: #4b3a2a; box-shadow: 0 calc(2px * var(--u)) 0 rgba(90,67,48,.35); }
#rtui .rtui-prompt .lab { padding: calc(4px * var(--u)) calc(12px * var(--u)) calc(5px * var(--u)) calc(10px * var(--u)); border-radius: 14px 18px 15px 17px;
  background: rgba(252,246,230,.72); box-shadow: 0 calc(2px * var(--u)) calc(8px * var(--u)) rgba(60,40,20,.14); font-weight: 600; }
#rtui .rtui-prompt svg { position: absolute; right: 100%; top: 50%; width: calc(58px * var(--u)); height: calc(92px * var(--u)); margin-top: calc(-30px * var(--u)); margin-right: calc(4px * var(--u)); overflow: visible; }

/* Toasts: "+12" floating up from where it happened, or a small note. */
#rtui .rtui-toast { position: absolute; transform: translate(-50%, 0); font-weight: 800; font-size: calc(24px * var(--u)); color: #fff2cf; white-space: nowrap;
  text-shadow: 0 0 calc(2px * var(--u)) #6a4426, 0 calc(1px * var(--u)) 0 #6a4426, 0 calc(2px * var(--u)) calc(6px * var(--u)) rgba(40,20,8,.45);
  animation: rtui-float 2.3s cubic-bezier(.2,.7,.3,1) forwards; }
body.outside #rtui .rtui-toast:not(.note) { display: none; }
#rtui .rtui-toast small { display: block; text-align: center; font-size: .55em; font-weight: 600; }
#rtui .rtui-toast.note { font-size: calc(16px * var(--u)); font-weight: 600; color: #4b3a2a; text-shadow: none; display: flex; align-items: center; gap: calc(8px * var(--u));
  padding: calc(6px * var(--u)) calc(13px * var(--u)) calc(7px * var(--u)) calc(9px * var(--u)); border-radius: 13px 17px 14px 16px; background: rgba(252,246,230,.84);
  box-shadow: 0 calc(3px * var(--u)) calc(10px * var(--u)) rgba(60,40,20,.16); animation-duration: 3.6s; }
#rtui .rtui-toast.note small { display: inline; font-size: .82em; color: #7a6450; font-weight: 500; }
@keyframes rtui-float { 0% { opacity: 0; transform: translate(-50%, calc(8px * var(--u))) scale(.8) } 12% { opacity: 1; transform: translate(-50%, 0) scale(1.06) }
  22% { transform: translate(-50%, calc(-6px * var(--u))) scale(1) } 70% { opacity: 1 } 100% { opacity: 0; transform: translate(-50%, calc(-44px * var(--u))) } }

/* Achievement: a banner that slides down from the top, holds, and goes. */
#rtui .rtui-ach { left: 50%; top: 3.2%; transform: translate(-50%, calc(-40px * var(--u))); padding: calc(10px * var(--u)) calc(22px * var(--u)) calc(11px * var(--u)) calc(12px * var(--u)); gap: calc(14px * var(--u)); }
#rtui .rtui-ach.on { transform: translate(-50%, 0); }
#rtui .rtui-ach .rtui-ico { width: calc(54px * var(--u)); height: calc(54px * var(--u)); animation: rtui-spin 1.2s cubic-bezier(.3,1.4,.5,1); }
#rtui .rtui-ach .k { font-size: .62em; text-transform: uppercase; letter-spacing: .16em; color: #b8642e; font-weight: 700; }
@keyframes rtui-spin { 0% { transform: scale(.3) rotate(-40deg) } 100% { transform: none } }

/* The little corner affordance: appears when the mouse moves. */
#rtui .rtui-corner { position: absolute; left: 1.6%; top: 2.6%; pointer-events: none; cursor: pointer; opacity: 0; transition: opacity .6s;
  display: flex; align-items: center; gap: calc(6px * var(--u)); padding: calc(5px * var(--u)) calc(10px * var(--u)) calc(5px * var(--u)) calc(6px * var(--u));
  border-radius: 99px; background: rgba(252,246,230,.78); border: 0; font: inherit; font-size: .8em; color: #5a4330; box-shadow: 0 2px 8px rgba(60,40,20,.16); }
#rtui .rtui-corner.on { opacity: .92; pointer-events: auto; }
#rtui .rtui-corner:hover, #rtui .rtui-corner:focus-visible { opacity: 1; background: rgba(255,250,236,.9); }

/* ---- The tablet ---- */
#rtui .rtui-tab { position: absolute; inset: 0; pointer-events: none; background: rgba(24,16,30,0); transition: background .6s; cursor: default; }
#rtui .rtui-tab.open { pointer-events: auto; background: rgba(24,16,30,.22); }
#rtui .rtui-tab { font-size: max(15px, calc(19px * var(--u))); }
#rtui .rtui-dev { position: absolute; left: 50%; bottom: calc(-26px * var(--u)); width: min(calc(800px * var(--u)), 96%); height: min(calc(600px * var(--u)), 94%);
  padding: calc(26px * var(--u));
  border-radius: calc(46px * var(--u)) calc(50px * var(--u)) calc(44px * var(--u)) calc(48px * var(--u));
  --in: 26px; background: radial-gradient(120% 100% at 30% 0%, #6cc8bc, #43a59a 55%, #2f857c);
  box-shadow: 0 calc(18px * var(--u)) calc(44px * var(--u)) rgba(20,10,20,.45), inset 0 calc(3px * var(--u)) calc(4px * var(--u)) rgba(255,255,255,.35), inset 0 calc(-6px * var(--u)) calc(10px * var(--u)) rgba(0,40,40,.35);
  transform: translate(-50%, 115%) rotate(4deg); transition: transform .75s cubic-bezier(.22,.9,.25,1); }
#rtui .rtui-tab.open .rtui-dev { transform: translate(-50%, 0) rotate(-1.2deg); }
#rtui .rtui-bezel { position: absolute; inset: calc(26px * var(--u)); border-radius: calc(24px * var(--u)); background: #262a3c; padding: calc(14px * var(--u));
  box-shadow: inset 0 0 0 calc(2px * var(--u)) #1a1d2a; }
#rtui .rtui-bezel::after { content: ""; position: absolute; left: 50%; top: calc(5px * var(--u)); width: calc(5px * var(--u)); height: calc(5px * var(--u)); border-radius: 50%; background: #3e4560; }
#rtui .rtui-screen { position: relative; width: 100%; height: 100%; border-radius: calc(12px * var(--u)); overflow: hidden; display: flex; flex-direction: column;
  background: linear-gradient(180deg, #bfe3f3 0%, #dff0f2 30%, #fbf3dc 70%, #f6e7c4 100%); }
#rtui .rtui-screen::after { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(125deg, rgba(255,255,255,.22) 0%, rgba(255,255,255,0) 32%, rgba(255,255,255,0) 70%, rgba(255,255,255,.08) 100%); }
#rtui .rtui-sticker { position: absolute; width: calc(46px * var(--u)); height: calc(46px * var(--u)); image-rendering: pixelated; filter: drop-shadow(0 1px 1px rgba(0,0,0,.3)); }
#rtui .rtui-thumb { position: absolute; bottom: calc(40px * var(--u)); width: calc(70px * var(--u)); height: calc(120px * var(--u));
  border-radius: 45% 45% 40% 40% / 30% 30% 60% 60%; background: radial-gradient(70% 50% at 45% 25%, #f6cfac, #e6aa82 70%, #c98a64);
  box-shadow: inset calc(-4px * var(--u)) calc(-6px * var(--u)) calc(10px * var(--u)) rgba(120,60,40,.35), 0 calc(4px * var(--u)) calc(8px * var(--u)) rgba(40,20,20,.3); }
#rtui .rtui-thumb::before { content: ""; position: absolute; left: 22%; top: 6%; width: 56%; height: 24%; border-radius: 45%; background: rgba(255,232,220,.75); box-shadow: inset 0 -1px 2px rgba(160,100,80,.3); }
#rtui .rtui-thumb.l { left: calc(-22px * var(--u)); transform: rotate(18deg); }
#rtui .rtui-thumb.r { right: calc(-22px * var(--u)); transform: rotate(-18deg); }

#rtui .rtui-tabs { display: flex; gap: calc(8px * var(--u)); padding: calc(10px * var(--u)) calc(12px * var(--u)) calc(6px * var(--u)); }
#rtui .rtui-tabs button { flex: 1 1 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(2px * var(--u)); font: inherit; font-weight: 700; font-size: max(11.5px, .64em); line-height: 1.1;
  color: #4b3a2a; border: 0; cursor: pointer; padding: calc(5px * var(--u)) 0 calc(6px * var(--u)); border-radius: calc(16px * var(--u)) calc(18px * var(--u)) calc(15px * var(--u)) calc(17px * var(--u));
  background: rgba(255,255,255,.55); box-shadow: 0 calc(3px * var(--u)) 0 rgba(90,67,48,.18); transition: transform .2s, background .2s; }
#rtui .rtui-tabs button .rtui-ico { width: calc(28px * var(--u)); height: calc(28px * var(--u)); }
#rtui .rtui-tabs button.on { background: #fff7e2; transform: translateY(calc(-2px * var(--u))); box-shadow: 0 calc(4px * var(--u)) 0 #e3a24f, 0 0 0 calc(2px * var(--u)) #e3a24f inset; }
#rtui .rtui-tabs button:focus-visible { outline: calc(3px * var(--u)) solid #4fa3d8; }
#rtui .rtui-page { position: relative; flex: 1; min-height: 0; overscroll-behavior: contain; touch-action: pan-y; overflow: auto; padding: calc(8px * var(--u)) calc(22px * var(--u)) calc(16px * var(--u)); scrollbar-width: thin; }
#rtui .rtui-page h3 { margin: calc(10px * var(--u)) 0 calc(6px * var(--u)); font-size: .8em; text-transform: uppercase; letter-spacing: .14em; color: #8a6a4a; display: flex; justify-content: space-between; }
#rtui .rtui-big { display: flex; align-items: center; gap: calc(18px * var(--u)); margin-top: calc(10px * var(--u)); }
#rtui .rtui-big .rtui-ico { width: calc(84px * var(--u)); height: calc(84px * var(--u)); animation: rtui-wob 3.2s ease-in-out infinite; }
@keyframes rtui-wob { 0%,100% { transform: rotate(-4deg) } 50% { transform: rotate(5deg) scale(1.04) } }
#rtui .rtui-big .num { font-size: calc(64px * var(--u)); font-weight: 800; color: #d0703a; line-height: 1; text-shadow: 0 calc(3px * var(--u)) 0 rgba(150,80,30,.2); }
#rtui .rtui-big .lbl { font-size: .8em; color: #7a6450; font-weight: 600; }
#rtui .rtui-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(10px * var(--u)); margin-top: calc(18px * var(--u)); }
#rtui .rtui-stat { background: rgba(255,255,255,.6); border-radius: 14px 18px 15px 17px; padding: calc(9px * var(--u)) calc(12px * var(--u)); box-shadow: 0 calc(2px * var(--u)) 0 rgba(90,67,48,.12); }
#rtui .rtui-stat b { display: block; font-size: 1.35em; color: #4b3a2a; }
#rtui .rtui-stat span { font-size: .72em; color: #8a6a4a; font-weight: 600; }
#rtui .rtui-hint { margin-top: calc(14px * var(--u)); font-size: .74em; color: #8a6a4a; }
#rtui .rtui-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: calc(10px * var(--u)); }
#rtui .rtui-badge { position: relative; text-align: center; padding: calc(10px * var(--u)) calc(4px * var(--u)) calc(8px * var(--u)); border-radius: 16px 20px 17px 19px;
  background: rgba(255,255,255,.62); box-shadow: 0 calc(2px * var(--u)) 0 rgba(90,67,48,.12); }
#rtui .rtui-badge .rtui-ico { width: calc(56px * var(--u)); height: calc(56px * var(--u)); }
#rtui .rtui-badge b { display: block; font-size: .68em; margin-top: calc(4px * var(--u)); line-height: 1.15; }
#rtui .rtui-badge span { display: block; font-size: .56em; color: #8a6a4a; margin-top: calc(2px * var(--u)); line-height: 1.2; }
#rtui .rtui-badge.locked { background: rgba(255,255,255,.32); }
#rtui .rtui-badge.locked b { color: #8a7a6a; }
#rtui .rtui-badge .lock { position: absolute; left: 50%; top: calc(30px * var(--u)); margin-left: calc(-11px * var(--u)); width: calc(22px * var(--u)); height: calc(22px * var(--u)); }
#rtui .rtui-badge .mini { height: calc(4px * var(--u)); margin: calc(5px * var(--u)) calc(10px * var(--u)) 0; border-radius: 9px; background: rgba(150,118,78,.18); overflow: hidden; }
#rtui .rtui-badge .mini i { display: block; height: 100%; background: #e3a24f; }
#rtui .rtui-chips { display: flex; flex-wrap: wrap; gap: calc(6px * var(--u)); }
#rtui .rtui-chip { font-size: .7em; font-weight: 600; padding: calc(4px * var(--u)) calc(10px * var(--u)); border-radius: 12px 15px 12px 14px; background: #fff7e2; box-shadow: 0 calc(2px * var(--u)) 0 rgba(90,67,48,.15); }
#rtui .rtui-chip i { font-style: normal; color: #b8642e; margin-left: calc(4px * var(--u)); }
#rtui .rtui-chip.no { background: transparent; color: #a89478; box-shadow: none; border: calc(1.4px * var(--u)) dashed rgba(150,118,78,.45); }
#rtui .rtui-row { display: grid; grid-template-columns: calc(150px * var(--u)) 1fr calc(48px * var(--u)); align-items: center; gap: calc(14px * var(--u)); margin: calc(14px * var(--u)) 0;
  padding: calc(8px * var(--u)) calc(12px * var(--u)); border-radius: 14px; font-weight: 600; }
#rtui .rtui-row input { width: 100%; accent-color: #e3a24f; height: calc(20px * var(--u)); cursor: pointer; }
#rtui .rtui-row output { text-align: right; color: #8a6a4a; font-size: .8em; }
#rtui .rtui-keys { margin-top: calc(18px * var(--u)); font-size: .72em; color: #7a6450; line-height: 1.9; }
#rtui .rtui-keys .rtui-key { min-width: calc(22px * var(--u)); height: calc(22px * var(--u)); font-size: .9em; margin: 0 calc(3px * var(--u)); }
#rtui .rtui-page.map { display: flex; flex-direction: column; overflow: hidden; padding-bottom: calc(10px * var(--u)); }
#rtui .rtui-mapbar { display: flex; gap: calc(14px * var(--u)); align-items: baseline; flex-wrap: wrap; font-size: .8em; padding: calc(4px * var(--u)) 0 calc(6px * var(--u)); color: #7a6450; }
#rtui .rtui-mapbar b { color: #b8642e; font-size: 1.1em; margin-right: auto; }
#rtui .rtui-map { flex: 1; min-height: 0; width: 100%; border-radius: calc(14px * var(--u)) calc(17px * var(--u)) calc(13px * var(--u)) calc(16px * var(--u));
  background: radial-gradient(110% 90% at 30% 10%, #fffaf0, #f6e9c8 70%, #ecd9ae); box-shadow: inset 0 0 0 calc(1.5px * var(--u)) rgba(122,92,58,.3), inset 0 0 calc(24px * var(--u)) rgba(190,150,90,.25); }
#rtui .rtui-reset { display: flex; flex-wrap: wrap; align-items: center; gap: calc(12px * var(--u)); font-size: .78em; color: #7a6450; }
#rtui .rtui-reset .warn { font-weight: 700; color: #b8442e; }
#rtui .rtui-btn { font: inherit; font-weight: 700; font-size: .95em; color: #4b3a2a; border: 0; cursor: pointer; padding: calc(7px * var(--u)) calc(16px * var(--u)); border-radius: calc(14px * var(--u)) calc(16px * var(--u)) calc(13px * var(--u)) calc(15px * var(--u));
  background: #fff7e2; box-shadow: 0 calc(3px * var(--u)) 0 rgba(90,67,48,.25); }
#rtui .rtui-btn.danger { background: #e8745a; color: #fff; box-shadow: 0 calc(3px * var(--u)) 0 #a8432e; }
/* Touch: big enough to tap (at least 40 px), nothing only on hover. */
#rtui .rtui-tabs button { min-height: 40px; }
#rtui .rtui-tabs .rtui-x { flex: none; width: max(40px, calc(44px * var(--u))); padding: 0; font-size: .95em; color: #8a5a3a; background: rgba(255,255,255,.7); }
#rtui .rtui-radio { flex: none; padding: calc(8px * var(--u)) calc(14px * var(--u)) calc(10px * var(--u)); border-top: calc(2px * var(--u)) solid rgba(122,92,58,.2); background: rgba(255,248,228,.7); }
#rtui .rtui-radio .rt-strip { font-size: max(12px, calc(15px * var(--u))); }
#rtui .rtui-row input { min-height: 40px; touch-action: none; }
#rtui .rtui-btn { min-height: 40px; }
#rtui .rtui-corner { min-height: 40px; min-width: 40px; }
#rtui .rtui-prefs-row { display: grid; grid-template-columns: calc(190px * var(--u)) 1fr; gap: calc(10px * var(--u)); align-items: center; margin: calc(8px * var(--u)) 0; }
#rtui .rtui-prefs-row > span { font-weight: 600; font-size: .9em; }
#rtui .rtui-prefs-chips { display: flex; flex-wrap: wrap; gap: 6px; }
#rtui .rtui-prefs-chips button { font: inherit; font-weight: 700; font-size: .85em; color: #4b3a2a; background: #fff7e2; border: 0; border-radius: 12px; min-height: 40px; min-width: 40px; padding: 0 14px; cursor: pointer; box-shadow: 0 2px 0 rgba(90,67,48,.25); touch-action: manipulation; }
#rtui .rtui-prefs-chips button.on { background: #e3a24f; color: #2a1c10; box-shadow: 0 2px 0 #b07a30; }
body.rt-nowords #rtui .rtui-pop, body.rt-nowords #rtui .rtui-toast { display: none !important; }
#rtui .rtui-name { display: none; }
/* No room for names on the tabs (an upright phone): the case is thinner, and the page's name and the ✕ go under the icons. */
#rtui .slim .rtui-dev { width: 100%; padding: 0; }
#rtui .slim .rtui-bezel { inset: 13px; padding: 5px; border-radius: 22px; }
#rtui .slim .rtui-screen { border-radius: 16px; }
#rtui .slim .rtui-tabs { flex-wrap: wrap; gap: 5px 4px; padding: 8px 6px 2px; }
#rtui .slim .rtui-tabs button { min-width: 40px; border-radius: 13px; padding: 0; }
#rtui .slim .rtui-tabs button .lab { display: none; }
#rtui .slim .rtui-tabs button .rtui-ico { width: 28px; height: 28px; }
#rtui .slim .rtui-name { display: block; flex: 1 1 calc(100% - 60px); align-self: center; padding-left: 8px; font-size: 1.05em; color: #b8642e; }
#rtui .slim .rtui-tabs .rtui-x { flex: none; width: 44px; }
#rtui .slim .rtui-prefs-row { grid-template-columns: 1fr; }
#rtui .slim .rtui-grid { grid-template-columns: repeat(3, 1fr); font-size: 1.15em; }
#rtui .slim .rtui-page { padding-left: 12px; padding-right: 12px; }
#rtui .slim .rtui-row { grid-template-columns: 70px 1fr 40px; gap: 8px; margin: 4px 0; }
/* (The car sticker on the case's left edge would sit on the first tab: lower it onto the case beside the page.) */
#rtui .slim .rtui-sticker.car { top: auto !important; bottom: 34%; }
#rtui .slim .rtui-thumb { width: 44px; height: 76px; bottom: 26px; }
#rtui .slim .rtui-thumb.l { left: -22px; } #rtui .slim .rtui-thumb.r { right: -22px; }
#rtui .tall .rtui-dev { height: min(84%, max(700px, calc(900px * var(--u)))); }
/* The radio's strip in a small place: what works now, in one or two lines. */
#rtui .slim .rt-strip .ic:disabled, #rtui .low .rt-strip .ic:disabled, #rtui .slim .rt-strip:not([data-c="stories"]) .t, #rtui .low .rt-strip:not([data-c="stories"]) .t { display: none; }
#rtui .slim .rt-strip .m { flex: 1 1 60%; } #rtui .slim .rt-strip .m button { flex: 1; padding: 0 6px; }
#rtui .slim .rt-strip .t { order: 6; flex: 1 1 100%; } #rtui .slim .rt-strip .h { order: 7; }
#rtui .slim .rtui-radio { padding: 6px 26px 8px; }
/* A phone on its side: as wide and high as it goes, the tabs in one line, the chosen one with its name. */
#rtui .low .rtui-dev { width: 98%; height: 98%; bottom: -8px; border-radius: 26px; }
#rtui .low.open .rtui-dev { transform: translate(-50%, 0) rotate(-.4deg); }
#rtui .low .rtui-bezel { inset: 10px 14px 12px; padding: 5px; border-radius: 18px; }
#rtui .low .rtui-tabs { padding: 5px 8px 3px; gap: 5px; }
#rtui .low .rtui-tabs button { flex-direction: row; gap: 6px; font-size: 14px; padding: 0 6px; flex: 1 1 40px; }
#rtui .low .rtui-tabs button .rtui-ico { width: 26px; height: 26px; }
#rtui .low .rtui-tabs button.on { flex: 0 0 auto; padding: 0 14px 0 10px; }
#rtui .low .rtui-tabs button:not(.on) .lab { display: none; }
#rtui .low .rtui-radio { padding: 3px 44px 5px; }
#rtui .low .rtui-thumb { width: 40px; height: 70px; bottom: 16px; }
#rtui .low .rtui-sticker.car { display: none; }
#rtui .low .rtui-page { padding: 4px 16px 10px; }

/* ---- The pages of choices (ui-pages.ts, ui-looks.ts) ---- */
body.touch #rtui .kb { display: none; }
#rtui .n .rtui-key { margin-left: 6px; font-size: .85em; }
#rtui .rtui-page [hidden] { display: none !important; }
#rtui .rtui-page h3 span { text-transform: none; letter-spacing: 0; font-weight: 600; }
#rtui .rtui-lead { margin: 4px 0 8px; font-size: .8em; line-height: 1.35; color: #6a4e34; }
#rtui .rtui-pick, #rtui .rt-looks .srow { display: grid; grid-template-columns: 7.2em 1fr; gap: 4px 12px; align-items: start; margin: 0 0 11px; }
#rtui .rtui-pick > .n, #rtui .rt-looks .srow > span { font-weight: 600; font-size: .88em; padding-top: 9px; line-height: 1.2; }
#rtui .slim .rtui-pick, #rtui .slim .rt-looks .srow { grid-template-columns: 1fr; }
#rtui .slim .rtui-pick > .n, #rtui .slim .rt-looks .srow > span { padding-top: 0; }
#rtui .rtui-page .chips { display: flex; flex-wrap: wrap; gap: 7px; min-width: 0; }
#rtui .rtui-page .chips button:not(.swatch) { font: inherit; font-weight: 700; font-size: max(13px, .78em); color: #4b3a2a; background: #fff7e2; border: 0; border-radius: 12px; min-height: 40px; min-width: 40px; padding: 0 13px; cursor: pointer;
  box-shadow: 0 2px 0 rgba(90,67,48,.25); touch-action: manipulation; }
#rtui .rtui-page .chips button.on:not(.swatch) { background: #e3a24f; color: #2a1c10; box-shadow: 0 2px 0 #b07a30; }
#rtui .rtui-page .chips button.on:not(.swatch)::before, #rtui .rtui-prefs-chips button.on::before { content: '\\2713\\00a0'; }
#rtui .rtui-page .chips .swatch { border: 2px solid rgba(90,67,48,.4); cursor: pointer; touch-action: manipulation; }
#rtui .rtui-page .chips .swatch.on { border-color: #fffaf0; box-shadow: 0 0 0 3px #e3a24f, 0 0 0 4.5px #8a5a24; }
#rtui .rt-looks i { border-color: rgba(90,67,48,.5); }
#rtui .rtui-page .chips input, #rtui .rtui-link input { font: inherit; font-weight: 600; font-size: max(16px, .8em); color: #4b3a2a; width: 8.4em; min-height: 40px; padding: 0 12px; border: 2px dashed rgba(122,92,58,.5); border-radius: 12px; background: rgba(255,255,255,.7); user-select: text; -webkit-user-select: text; }
#rtui .rtui-link input { flex: 1 1 100%; width: auto; min-width: 0; }
#rtui .rtui-page button:focus-visible, #rtui .rtui-page input:focus-visible, #rtui .rt-strip button:focus-visible, #rtui .rt-strip input:focus-visible { outline: 3px solid #1f6fa8; outline-offset: 2px; }
#rtui .rtui-row:focus-within { background: rgba(255,255,255,.6); }
#rtui .rtui-note { flex: 1 1 100%; font-size: .76em; line-height: 1.35; font-weight: 600; color: #a04a22; } #rtui .rtui-note:not(:empty) { margin: 2px 0 10px; }
#rtui .rt-looks .pics, #rtui .rtui-view { position: sticky; top: calc(-8px * var(--u)); z-index: 2; }
#rtui .rt-looks .pics { width: min(100%, 430px); margin: 0 auto 10px; padding: 6px; border-radius: 14px; background: #cfe6ec; box-shadow: 0 3px 8px rgba(70,46,22,.18); }
#rtui .rtui-view { display: block; width: min(100%, 520px); aspect-ratio: 5 / 2; margin: 2px auto 10px; border-radius: 14px; border: 5px solid #cfe6ec; box-shadow: 0 3px 8px rgba(70,46,22,.18); }
#rtui .rtui-next { margin-top: 18px; padding: 4px 14px 14px; border-radius: 18px 21px 17px 20px; background: rgba(255,255,255,.5); box-shadow: inset 0 0 0 2px rgba(122,92,58,.16); }
#rtui .slim .rtui-next { margin-left: -6px; margin-right: -6px; padding: 2px 8px 12px; }
#rtui .rtui-link, #rtui .rtui-go { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; font-size: .78em; line-height: 1.35; color: #6a4e34; margin-bottom: 14px; }
#rtui .rtui-link > span:first-child, #rtui .rtui-go > span { flex: 1 1 12em; }
#rtui .rtui-go { margin: 0; }
#rtui .rtui-btn.go { font-size: 1.35em; padding: 6px 30px; min-height: 48px; color: #fff; background: #35897e; box-shadow: 0 3px 0 #1f5a53; }
/* Where the tablet is wider than high the pictures stand beside the rows, not over them. */
#rtui .wide .rt-looks { display: grid; grid-template-columns: 10.5em minmax(0, 1fr); column-gap: 18px; align-items: start; }
#rtui .wide .rt-looks > .srow, #rtui .wide .rt-looks > .rtui-pick { grid-column: 2; }
#rtui .wide .rt-looks .pics { grid-row: 1 / span 8; grid-template-columns: 1fr; gap: 6px; width: auto; margin: 0; padding: 5px; }
#rtui .wide .rtui-now { display: grid; grid-template-columns: 11.5em minmax(0, 1fr); column-gap: 18px; align-items: start; }
#rtui .wide .rtui-now > h3, #rtui .wide .rtui-now > .rtui-lead { grid-column: 1 / -1; }
#rtui .wide .rtui-now .rtui-view { width: 100%; box-sizing: border-box; aspect-ratio: 1; margin: 0; }
#rtui .wide .rtui-pick, #rtui .wide .rt-looks .srow { grid-template-columns: 5.4em minmax(0, 1fr); }
#rtui .low .rt-looks { grid-template-columns: 128px minmax(0, 1fr); }
#rtui .low .rtui-now { grid-template-columns: 170px minmax(0, 1fr); }
#rtui .low .rtui-row { margin: 0; }
#rtui .low .rtui-lead { margin: 0 0 3px; }
/* Under a finger: the corner clear of the notch and rounded corners, no key glyph; the quick menu below it. */
#rtui .rtui-corner { left: max(1.6%, env(safe-area-inset-left)); top: max(2.6%, env(safe-area-inset-top)); }
body.touch #rtui .rtui-corner .rtui-key { display: none; }
body:has(.rtui-tab.open) #rt-hold { display: none !important; }
body.touch #rtui .rtui-corner { min-width: 44px; min-height: 44px; justify-content: center; }
body.touch #rtui .rtui-corner .rtui-ico { width: 26px; height: 26px; }
#rtui .rtui-quick { position: absolute; z-index: 30; left: max(1.6%, env(safe-area-inset-left)); top: calc(max(2.6%, env(safe-area-inset-top)) + 52px); display: none;
  grid-template-columns: 1fr; gap: 5px; padding: 7px; pointer-events: auto; max-height: calc(100% - max(2.6%, env(safe-area-inset-top)) - 60px - env(safe-area-inset-bottom)); overflow: auto;
  background: rgba(252,246,230,.9); border-radius: 16px 19px 15px 18px; box-shadow: 0 3px 14px rgba(70,46,22,.25); }
#rtui .rtui-quick.open { display: grid; }
#rtui .rtui-quick button { font: inherit; font-size: 15px; font-weight: 600; color: #4b3a2a; text-align: left; min-height: 40px; padding: 0 14px; border: 0; border-radius: 11px;
  background: #fff7e2; box-shadow: 0 2px 0 rgba(90,67,48,.22); cursor: pointer; white-space: nowrap; touch-action: manipulation; }
#rtui .rtui-quick button:active { background: #e3a24f; }
#rtui .rtui-quick button:first-child { background: #e8745a; color: #fff8e8; text-align: center; }
/* Opened by a fist on camera (cam-input.ts): in the middle, two across, the pointed-at one lit. */
#rtui .rtui-quick.hand { left: 50%; top: 50%; transform: translate(-50%, -50%); grid-template-columns: 1fr 1fr; gap: 9px; padding: 13px; max-height: 96%; width: min(640px, 94%); box-sizing: border-box; }
#rtui .rtui-quick.hand button { min-height: min(62px, 11vh); font-size: 17px; white-space: normal; }
#rtui .rtui-quick.hand button:first-child { grid-column: 1 / -1; }
#rtui .rtui-quick button.lit { outline: 4px solid #e3a24f; outline-offset: 1px; background: #ffe6ae; color: #4b3a2a; }
#rtui .rtui-quick button.lit:first-child { background: #c9523a; color: #fff8e8; }
#rtui .rtui-how { display: none; align-self: center; padding: 0 10px; font-size: 14px; font-weight: 600; line-height: 1.35; color: #6b563f; }
#rtui .rtui-quick.hand .rtui-how { display: block; }
#rtui:has(.rtui-quick.hand.open) .rtui-cam[data-s="follow"] { display: none; }
#rtui .rtui-fist { position: absolute; left: -42px; top: -42px; width: 84px; height: 84px; border-radius: 50%; display: none; pointer-events: none; z-index: 29;
  background: conic-gradient(#e3a24f var(--p, 0deg), rgba(252,246,230,.55) 0); mask: radial-gradient(closest-side, transparent 78%, #000 80%); -webkit-mask: radial-gradient(closest-side, transparent 78%, #000 80%); }
#rtui .rtui-fist.on { display: block; z-index: 32; }
#rtui .rtui-point { position: absolute; left: -13px; top: -13px; width: 26px; height: 26px; box-sizing: border-box; border-radius: 50%; display: none; pointer-events: none; z-index: 33;
  background: rgba(227,162,79,.92); border: 3px solid #fffaf0; box-shadow: 0 1px 7px rgba(50,32,14,.6); }
#rtui .rtui-point.on { display: block; }
#rtui .rtui-point.shut { background: #4b3a2a; border-width: 7px; }
@media (max-height: 520px) { #rtui .rtui-quick.hand { gap: 5px; padding: 8px; } #rtui .rtui-quick.hand button { font-size: 14px; min-height: 40px; } }
@media (max-height: 520px) { #rtui .rtui-quick { grid-template-columns: repeat(3, auto); } #rtui .rtui-quick button { font-size: 14px; padding: 0 11px; } #rtui .rtui-quick.hand { grid-template-columns: 1fr 1fr 1fr; width: 96%; } }
/* From the left seat (side.ts) the picture is turned over, so what lies in its corners changes sides with it. */
body.rt-left #rtui .rtui-obj { right: auto; left: 2.6%; }
body.rt-left #rtui .rtui-obj:not(.on) { transform: translateX(calc(-14px * var(--u))); }
body.rt-left #rtui .rtui-place { left: auto; right: 2.6%; }
body.rt-left #rtui .rtui-place:not(.on) { transform: translateX(calc(14px * var(--u))); }
body.rt-left #rtui .rtui-combo { left: auto; right: 2.6%; flex-direction: row-reverse; }
body.rt-left #rtui .rtui-combo .rtui-card::before { left: auto; right: calc(-9px * var(--u)); transform: scaleX(-1); }
body.rt-left #rtui .rtui-combo .plane { right: auto; left: calc(-8px * var(--u)); transform: scaleX(-1) rotate(-8deg); }
body.rt-left #rtui .rtui-combo .rtui-card { padding-right: calc(12px * var(--u)); padding-left: calc(34px * var(--u)); }
body.rt-left #rtui .rtui-prompt { --from: -100%; }
body.rt-left #rtui .rtui-prompt svg { right: auto; left: 100%; margin: calc(-30px * var(--u)) 0 0 calc(4px * var(--u)); transform: scaleX(-1); }
body.rt-left #rtui .rtui-corner, body.rt-left #rtui .rtui-quick:not(.hand), body.rt-left #rtui .rtui-cam { left: auto; right: max(1.6%, env(safe-area-inset-right)); }
@media (prefers-reduced-motion: reduce) {
  #rtui *, #rtui *::before { animation-duration: .01s !important; transition-duration: .2s !important; }
}

/* Camera control (ui-cam.ts): a small word in the bottom corner while it's on, a dot once it follows. */
#rtui .rtui-cam { position: absolute; left: max(1.6%, env(safe-area-inset-left)); bottom: max(7%, env(safe-area-inset-bottom)); display: none; align-items: center; gap: 8px; max-width: min(460px, 70%);
  padding: 6px 12px 6px 10px; border-radius: 13px 15px 12px 16px; font-size: 13px; font-weight: 600; background: rgba(250,242,222,.86); box-shadow: 0 2px 10px rgba(70,46,22,.16); transition: background .6s, box-shadow .6s; z-index: 40; }
#rtui .rtui-cam.on { display: flex; }
#rtui .rtui-cam i { flex: none; width: 9px; height: 9px; border-radius: 50%; background: #e3a24f; }
#rtui .rtui-cam[data-s="follow"] i { background: #6aa07a; }
#rtui .rtui-cam[data-s="error"] i { background: #e8745a; }
#rtui .rtui-cam.small { background: none; box-shadow: none; }
#rtui .rtui-cam.small span { display: none; }
.rt-camnote { font-size: 11px; line-height: 1.45; opacity: .75; }
.rt-camnote b { display: block; font-weight: 600; }
#rtui .rt-cam .rtui-prefs-row { align-items: start; }
#rtui .rt-cam .rtui-prefs-row > span { padding-top: 9px; }
#rtui .rt-camnote { font-size: .74em; color: #6a4e34; opacity: 1; margin: 6px 0 0; }
`;
