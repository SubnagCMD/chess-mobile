import { Maia3 } from './maia/lib/index.web.js';
import { Chess } from './vendor/chess-1.4.0.js';
import { Engine } from './engine.js?v=2.6.0';
import { sound, unlockSound } from './sound.js?v=2.6.0';
const $ = (id) => document.getElementById(id),
  files = 'abcdefgh',
  names = {
    p: 'Пешка',
    n: 'Конь',
    b: 'Слон',
    r: 'Ладья',
    q: 'Ферзь',
    k: 'Король',
  },
  values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
let game = new Chess(),
  flipped = false,
  selected = null,
  arrows = [],
  last = null,
  editing = false,
  draft = {},
  turn = 'w',
  generation = 0,
  reviewGen = 0,
  records = [], trail = [], reportGen = 0;
try {
  let s = JSON.parse(localStorage.getItem('chess-mobile'));
  if (s) {
    game.load(s.fen);
    if (s.pgn) { const restored = new Chess(); restored.loadPgn(s.pgn); if (restored.fen() === s.fen) game = restored; }
    trail = game.history({verbose:true});
    last = trail.at(-1) || null;
    records = Array.isArray(s.records) ? s.records : [];
  }
} catch {}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer=setTimeout(saveNow, 350);
}
function saveNow() {
  try {
    localStorage.setItem(
      'chess-mobile',
      JSON.stringify({ fen: game.fen(), pgn: game.pgn(), records }),
    );
  } catch {
    // A storage restriction must not prevent a move.
  }
}
window.addEventListener('pagehide', saveNow);
for (let i = 600; i <= 2600; i += 100) $('elo').add(new Option(i, i));
$('elo').value = 2200;
for (let i = 1; i <= 3; i++)
  for (let id of ['wa', 'ba']) $(id).add(new Option(i, i));
$('wa').value = $('ba').value = 3;
$('palette').add(new Option('Ластик', 'erase'));
for (const color of ['w', 'b']) {
  for (const [type, name] of Object.entries(names)) {
    $('palette').add(
      new Option(
        name + (color === 'w' ? ' · белые' : ' · чёрные'),
        color === 'w' ? type.toUpperCase() : type,
      ),
    );
  }
}
function square(i) {
  let x = i % 8,
    y = i >> 3;
  return files[flipped ? 7 - x : x] + (flipped ? y + 1 : 8 - y);
}
function xy(s) {
  let x = files.indexOf(s[0]),
    y = 8 - Number(s[1]);
  return flipped ? [7 - x, 7 - y] : [x, y];
}
function material(b, c = 'w') {
  return b
    .board()
    .flat()
    .reduce(
      (a, p) => a + (p ? values[p.type] * (p.color === c ? 1 : -1) : 0),
      0,
    );
}
const board = $('board');
const cells = Array.from({ length: 64 }, (_, index) => {
  const cell = document.createElement('button');
  cell.type = 'button';
  cell.className = 'sq';
  cell.classList.toggle('dark', ((index % 8) + (index >> 3)) % 2 !== 0);
  cell.innerHTML =
    '<img class="piece" alt="" draggable="false" hidden><span class="dot"></span>' +
    (index % 8 === 0
      ? '<span class="coord rank" aria-hidden="true"></span>'
      : '') +
    (index >= 56 ? '<span class="coord file" aria-hidden="true"></span>' : '');
  cell.onclick = () => tap(square(index));
  board.append(cell);
  return cell;
});
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.setAttribute('class', 'arrows');
svg.setAttribute('viewBox', '0 0 800 800');
svg.setAttribute('aria-hidden', 'true');
board.append(svg);
let ownPreview=null, ownRequest=0;
let arrowKey;
let activeAnimations = [];

function render(move) {
  if (move || editing) {
    activeAnimations.forEach((animation) => animation.cancel());
    activeAnimations = [];
  }
  const shown = ownPreview ? ownPreview.board : game;
  const side = shown.turn();
  const check = !editing && shown.isCheck();
  const mate = check && shown.isCheckmate();
  const legal = new Set(
    !editing && !ownPreview && selected
      ? game.moves({ square: selected, verbose: true }).map((move) => move.to)
      : [],
  );
  cells.forEach((cell, index) => {
    const s = square(index);
    const piece = editing ? draft[s] : shown.get(s);
    const image = cell.firstElementChild;
    cell.dataset.square = s;
    cell.classList.toggle(
      'last',
      !editing && !ownPreview && (s === last?.from || s === last?.to),
    );
    cell.classList.toggle('selected', !editing && s === selected);
    cell.classList.toggle(
      'check',
      check && piece?.type === 'k' && piece.color === side,
    );
    cell.classList.toggle(
      'winner',
      mate && piece?.type === 'k' && piece.color !== side,
    );
    cell.classList.toggle('legal', legal.has(s));
    cell.classList.toggle('occupied', Boolean(piece));
    cell.setAttribute(
      'aria-label',
      piece
        ? s +
            ', ' +
            names[piece.type] +
            (piece.color === 'w' ? ', белые' : ', чёрные')
        : s,
    );
    cell.setAttribute('aria-pressed', String(!editing && s === selected));
    image.hidden = !piece;
    if (piece) {
      const src = './assets/' + piece.color + piece.type + '.svg';
      if (image.getAttribute('src') !== src) image.src = src;
    }
    const rank = cell.querySelector('.rank');
    const file = cell.querySelector('.file');
    if (rank) rank.textContent = s[1];
    if (file) file.textContent = s[0];
  });
  if (move && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    animatePiece(move.from, move.to);
    if (move.flags.includes('k'))
      animatePiece('h' + move.to[1], 'f' + move.to[1]);
    if (move.flags.includes('q'))
      animatePiece('a' + move.to[1], 'd' + move.to[1]);
  }
  drawArrows();
  const n = material(shown);
  $('turn-label').textContent = ownPreview ? 'Разбор вашего хода: '+ownPreview.move.san : editing
    ? 'Редактор позиции'
    : mate
      ? 'Мат'
      : side === 'w'
        ? 'Ход белых'
        : 'Ход чёрных';
  $('material').textContent = editing
    ? ''
    : n
      ? (n > 0 ? 'Белые +' : 'Чёрные +') + Math.abs(n)
      : 'Материал равен';
  $('undo').disabled = !last || editing;
  $('reset').disabled = editing;
  $('analyse').disabled = editing;
  $('find').disabled = editing;
  renderStats();
}

function animatePiece(from, to) {
  const [x, y] = xy(from);
  const [a, b] = xy(to);
  const image = cells[b * 8 + a].firstElementChild;
  const cell = image.parentElement;
  if (!image.animate) return;
  cell.classList.add('moving');
  const animation = image.animate(
    [
      {
        transform:
          'translate(' +
          ((x - a) * 100) / 0.9 +
          '%, ' +
          ((y - b) * 100) / 0.9 +
          '%)',
      },
      { transform: 'none' },
    ],
    { duration: 175, easing: 'cubic-bezier(.2,.7,.3,1)' },
  );
  activeAnimations.push(animation);
  function cleanup() {
    cell.classList.remove('moving');
    activeAnimations = activeAnimations.filter((item) => item !== animation);
  }
  animation.onfinish = animation.oncancel = cleanup;
}

function drawArrows() {
  const style = $('style').value;
  const key = [flipped, style, JSON.stringify(ownPreview?.colors || arrowColors), ...(ownPreview ? ownPreview.arrows : arrows)].join(',');
  if (arrowKey === key) return;
  arrowKey = key;
  const markup = [];
  (ownPreview ? ownPreview.arrows : arrows).forEach((m, i) => {
    let [x, y] = xy(m.slice(0, 2)),
      [a, b] = xy(m.slice(2, 4));
    x = x * 100 + 50;
    y = y * 100 + 50;
    a = a * 100 + 50;
    b = b * 100 + 50;
    let angle = Math.atan2(b - y, a - x),
      c =
        $('style').value === 'Engine'
          ? i
            ? '#ffaf00'
            : '#aa46ff'
          : i
            ? '#5aa5dc'
            : '#2dcd96';
    if (ownPreview) c = ownPreview.colors?.[m] || "#a3a3a3"; else if(arrowColors[m]) c=arrowColors[m];
    markup.push(
      `<g><path d="M${x} ${y} L${a - 22 * Math.cos(angle)} ${b - 22 * Math.sin(angle)}" stroke="${c}" stroke-width="15" opacity=".8"/><path d="M${a} ${b} L${a - 35 * Math.cos(angle - 0.5)} ${b - 35 * Math.sin(angle - 0.5)} L${a - 35 * Math.cos(angle + 0.5)} ${b - 35 * Math.sin(angle + 0.5)} Z" fill="${c}"/></g>`,
    );
  });
  svg.innerHTML = markup.join('');
}

const categories = ['Brilliant','Great','Best','Excellent','Good','Inaccuracy','Mistake','Miss','Blunder'];
const iconColors = ['#20d5ef','#4285ed','#81b64c','#4ade80','#a3a3a3','#eab308','#f97316','#e85b35','#ef4444'];
const symbols = ['!!','!','★','✓','✓','?!','?','×','??'];
function badge(category) {
  const i = categories.indexOf(category), el = document.createElement('span');
  el.className = 'move-badge'; el.style.background = iconColors[i] || '#777';
  el.textContent = symbols[i] || '…'; el.title = category; return el;
}
const mySide = () => flipped ? "b" : "w";
const sideLabel = c => (c === mySide() ? "Вы" : "Соперник") + (c === "w" ? " (белые)" : " (чёрные)");
// Uncalibrated training estimate, not a measured rating.
function metrics(best, played, lines, legal) {
  const cp = best.mate === null && played.mate === null ? Math.min(600, Math.max(0,best.cp-played.cp)) : best.mate > 0 && !(played.mate > 0) || played.mate < 0 && !(best.mate < 0) ? 600 : 0;
  const loss = Math.max(0,ep(best)-ep(played));
  return {cp,loss,legal,quality: Math.max(0,1-Math.max(loss*2.5,Math.sqrt(cp/600)))};
}
function estimateElo(rows) {
  const a=rows.filter(r=>r.legal>1 && Number.isFinite(r.quality));
  if(a.length<5) return null;
  const mean=k=>a.reduce((n,r)=>n+r[k],0)/a.length;
  const severe=a.filter(r=>r.cp>=200 || r.loss>=.2).length/a.length;
  return Math.round(Math.max(100,Math.min(2800,2800-2200*(1-mean('quality'))-1200*severe-5*mean('cp')))/50)*50;
}
let statsKey = "";
function renderStats() {
  const mine=records.filter(r=>r.color===mySide() && Number.isFinite(r.quality));
  const total=trail.filter(m=>m.color===mySide()).length;
  const accuracy=mine.length ? (100*mine.reduce((sum,r)=>sum+r.quality,0)/mine.length).toFixed(1)+"%" : "—";
  const elo=estimateElo(mine), acpl=mine.length?Math.round(mine.reduce((n,r)=>n+r.cp,0)/mine.length):'—';
  $("live-accuracy").textContent="Точность: "+accuracy+" · ACPL*: "+acpl+" · проверено "+mine.length+" / "+total;
  $("live-elo").textContent=elo===null?'Недостаточно данных':"≈ "+elo+(mine.length<20||mine.length<total?' · предварительно':'');
  $("my-side").textContent = $("play-mode").value === "free" ? "Свободная доска · обе стороны" : "Вы играете за " + (flipped ? "чёрных" : "белых");
  for (const block of document.querySelectorAll(".report-side[data-color]")) block.firstChild.textContent = sideLabel(block.dataset.color);
  const key=JSON.stringify([flipped,editing,last?.to,game.fen(),records]);
  if(key===statsKey) return; statsKey=key;
  const box = $('stats'); box.replaceChildren();
  for (const label of ['Класс',sideLabel(mySide()),sideLabel(flipped?'w':'b')]) { const el=document.createElement('strong'); el.textContent=label; box.append(el); }
  for (const k of categories) {
    const label=document.createElement('span'); label.append(badge(k),document.createTextNode(' '+k)); box.append(label);
    for(const c of [mySide(),flipped?'w':'b']) { const n=document.createElement('span'); n.textContent=records.filter(r=>r.color===c&&r.category===k).length; box.append(n); }
  }
  for(const cell of cells) cell.querySelector('.board-badge')?.remove();
  const r=records.find(r=>r.ply===game.history().length && r.fen===game.fen());
  if(!editing && last && r) { const cell=cells.find(c=>c.dataset.square===last.to); const el=badge(r.category); el.classList.add('board-badge'); cell?.append(el); }
}
function tap(s) {
  if(ownPreview)return;
  if (!editing && $('play-mode').value === 'opponent' && $('style').value === 'Human' && game.turn() !== mySide()) return;
  if (editing) {
    let p = $('palette').value;
    if (p === 'erase') delete draft[s];
    else
      draft[s] = {
        type: p.toLowerCase(),
        color: p === p.toUpperCase() ? 'w' : 'b',
      };
    syncFen();
    render();
    return;
  }
  let m =
    selected &&
    game.moves({ square: selected, verbose: true }).filter((m) => m.to === s);
  if (m?.length) {
    unlockSound();
    if (m.length > 1) {
      promote(m);
      return;
    }
    play(m[0]);
    return;
  }
  selected = game.get(s)?.color === game.turn() ? s : null;
  render();
}

function promote(moves) {
  const dialog = $('promotion');
  const choices = $('promotion-choices');
  choices.replaceChildren();
  for (const move of moves) {
    const button = document.createElement('button');
    const img = document.createElement('img');
    img.src = './assets/' + move.color + move.promotion + '.svg';
    img.alt = names[move.promotion];
    button.type = 'button';
    button.append(img);
    button.onclick = () => {
      dialog.close();
      unlockSound();
      play(move);
    };
    choices.append(button);
  }
  dialog.showModal();
}

function play(choice) {
  let before = game.fen();
  last = game.move(choice);
  trail.push(last);
  selected = null;
  sound(
    game.isCheckmate()
      ? 'mate'
      : game.isCheck()
        ? 'check'
        : last.captured
          ? 'capture'
          : 'move',
  );
  if (last.captured && game.isCheck()) sound('capture');
  changed(last);
  scheduleReview();
}
const reportEngine = new Engine();
const persistentKey='chess-evaluations-v215-sf18';
const moveCache = new Map();
try {const saved=JSON.parse(localStorage.getItem(persistentKey)||'[]');for(const [k,v] of saved.slice(-1500))if(typeof k==='string'&&v&&typeof v.category==='string')moveCache.set(k,v);}catch(e){}
let cacheTimer;
function flushCache(){try{localStorage.setItem(persistentKey,JSON.stringify([...moveCache]));}catch(e){}}
addEventListener('pagehide',flushCache);
let arrowColors={};
const cacheKey = (fen,depth,u) => `${fen}|${depth}|${u}`;
function remember(k,v){moveCache.delete(k);moveCache.set(k,v);if(moveCache.size>1500)moveCache.delete(moveCache.keys().next().value);clearTimeout(cacheTimer);cacheTimer=setTimeout(flushCache,500);}
function scored(fen,u,lines,p,depth){const b=new Chess(fen), best=lines[0];let category=classify(best,p,offered(new Chess(fen),u));if(category==='Best'&&lines[1]&&ep(best)-ep(lines[1])>=.15&&best.depth>=18)category='Great';const v={category,...metrics(best,p,lines,b.moves().length),rawCp:best.mate===null&&p.mate===null?Math.max(0,best.cp-p.cp):null,top:best.pv[0]===u,eval:p.cp};remember(cacheKey(fen,depth,u),v);return v;}
const previewEngine=new Engine();
const analysis = new Engine(),
  reviewer = new Engine();
const uci = (m) => m.from + m.to + (m.promotion || '');
const moveU = (b, u) =>
  b.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
function changed(move) {
  closeOwnPreview();
  reportGen++; reportEngine.cancel(); $('game-report').textContent = ''; $('report-button').disabled=false;
  generation++; maiaChoices=[]; $('maia-play').hidden=true; $('maia-info').textContent='';
  analysis.cancel();
  arrows = []; arrowColors={};
  $('review').textContent = '';
  $('fill').style.width = '50%';
  $('status').textContent = game.isGameOver() ? 'Партия завершена' : 'Готово';
  if(move){const v=moveCache.get(cacheKey(move.before,numberSetting('depth'),uci(move)));if(v){const ply=trail.length;records=records.filter(r=>r.ply!==ply);records.push({color:move.color,...v,fen:move.after,ply});$('review').textContent=move.san+' — '+v.category;}}
  save();
  render(move);
  activeAnalysis=0;clearProgress();queueAuto();scheduleReview();
}
function numberSetting(id) {
  const input = $(id);
  const value = Number(input.value || input.defaultValue);
  return Math.min(
    Number(input.max),
    Math.max(Number(input.min), Math.trunc(value)),
  );
}

function humanScore(b, u, style) {
  let c = b.turn(),
    m = moveU(b, u),
    center = ['d4', 'e4', 'd5', 'e5'];
  let v = center.reduce((n, s) => n + b.attackers(s, c).length, 0) * 3;
  let attack = (b.isCheck() ? 8 : 0) + (m.captured ? 3 : 0);
  return style === 'Aggressive'
    ? v * 0.3 + attack * 1.6
    : style === 'Positional'
      ? v * 1.3 + attack * 0.15
      : v * 0.7 + attack * 0.5;
}
let maiaModel, maiaLoad, maiaChoices=[], maiaFen='';
async function predictMaia(fen, elo, priorFens=trail.slice(-8).map(m=>m.before)) {
  if (!maiaLoad) maiaLoad=(async()=>{ const m=new Maia3({variant:'5m',url:new URL('./maia/maia3_5m.onnx',import.meta.url).href,wasmPaths:new URL('./maia/',import.meta.url).href,numThreads:1,topK:0}); await m.load(); return m; })().catch(e=>{maiaLoad=null;throw e;});
  maiaModel=await maiaLoad;
  return maiaModel.predict({fen,priorFens,selfElo:elo,oppoElo:elo,topK:0});
}
function closeOwnPreview(){
  ownRequest++; previewEngine.cancel(); ownPreview=null; $('own-review-info').textContent=''; $('own-review').textContent='Разобрать последний ход';
}
$('own-review').onclick=async()=>{
  if(ownPreview){closeOwnPreview();render();return;}
  if(editing)return;
  const i=$('play-mode').value==='free' ? trail.length-1 : trail.findLastIndex(m=>m.color===mySide());
  if(i<0){$('own-review-info').textContent='Сначала сделайте свой ход.';return;}
  const m=trail[i], g=++ownRequest, elo=+$('elo').value;
  $('own-review-info').textContent='Maia анализирует сыгранный ход…';
  try{
    const b=new Chess(m.before), legal=new Set(b.moves({verbose:true}).map(uci));
    const result=await predictMaia(m.before,elo,trail.slice(Math.max(0,i-8),i).map(x=>x.before));
    if(g!==ownRequest||trail[i]!==m||editing)return;
    const ranked=[...result.moves].filter(([u])=>legal.has(u)).sort((a,b)=>b[1]-a[1]);
    const top=ranked.slice(0,+$(m.color==='w'?'wa':'ba').value), p=ranked.find(([u])=>u===uci(m))?.[1];
    const depth=numberSetting('depth'), colors={};
    let lines;
    for(const [u] of top){
      let v=moveCache.get(cacheKey(m.before,depth,u));
      if(!v){
        if(!lines){lines=await previewEngine.search(m.before,Math.min(3,legal.size),1200,depth);if(g!==ownRequest)return;if(!lines.length)throw Error('Нет оценки');for(const line of lines)scored(m.before,line.pv[0],lines,line,depth);}
        v=moveCache.get(cacheKey(m.before,depth,u));
        if(!v){const p=(await previewEngine.search(m.before,1,1200,depth,u))[0];if(g!==ownRequest)return;if(p)v=scored(m.before,u,lines,p,depth);}
      }
      colors[u]=iconColors[categories.indexOf(v?.category)]||'#a3a3a3';
    }
    ownPreview={board:b,move:m,arrows:top.map(([u])=>u),colors};
    const rec=records.find(r=>r.ply===i+1&&r.fen===m.after);
    $('own-review-info').textContent='Сыгранный ход '+m.san+': '+(p==null?'нет вероятности':(100*p).toFixed(1)+'%')+' · Maia Elo '+elo+' · Stockfish: '+(rec?.category||'оценка ожидается')+' · '+top.map(([u,p])=>u+' '+(100*p).toFixed(1)+'%').join(' · ');
    $('own-review').textContent='Вернуться к партии';render();
  }catch(e){if(g===ownRequest)$('own-review-info').textContent='Ошибка Maia: '+e.message;}
};
$('maia-play').onclick=()=>{if($('play-mode').value==='opponent' && $('style').value==='Human' && !editing && game.turn()!==mySide() && maiaFen===game.fen() && maiaChoices.length){const u=maiaChoices[0][0];play({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});}};
let activeAnalysis=0, autoTimer, autoTimerPending=false, progressRows={};
function paintProgress(){
  for(const [id,v] of Object.entries(progressRows)){
    const elapsed=(v.end||performance.now())-v.start;
    const percent=v.done?100:v.total?Math.min(95,Math.floor(elapsed/v.total*100)):null;
    const pct=v.steps?Math.round(v.count/v.steps*100):percent;
    $(id+'-bar').style.width=(pct??35)+'%';
    $(id+'-time').textContent=(v.error?'Ошибка':v.done?'100%':pct===null?'…':'≈'+pct+'%')+' · '+(elapsed/1000).toFixed(2)+'с'+(!v.end&&v.total?' / ≈'+(v.total/1000).toFixed(1)+'с':'')+(v.note?' · '+v.note:'');
  }
  $('auto-indicator').textContent=$('auto').checked?'● AUTO':'○ MANUAL';
  $('cache-count').textContent='Кеш: '+moveCache.size+'/1500';
}
function clearProgress(){progressRows={};for(const id of ['sf-progress','maia-progress','class-progress','arrow-progress']){$(id+'-row').hidden=true;$(id+'-bar').style.width='0%';}paintProgress();}
function startProgress(id,total=0,steps=0){$(id+'-row').hidden=false;progressRows[id]={start:performance.now(),total,steps,count:0};paintProgress();}
function finishProgress(id,note=''){const v=progressRows[id];if(v){v.end=performance.now();v.done=true;v.note=note;paintProgress();}}
function failProgress(){for(const v of Object.values(progressRows))if(!v.end){v.end=performance.now();v.error=true;}paintProgress();}
function queueAuto(){clearTimeout(autoTimer);autoTimerPending=false;if($('auto').checked&&!editing&&!game.isGameOver()){autoTimerPending=true;autoTimer=setTimeout(()=>{autoTimerPending=false;if($('auto').checked&&!editing&&!game.isGameOver())$('analyse').click();},100);}}
setInterval(()=>{if(activeAnalysis)paintProgress();},100);
async function analyse() {
  if($('report-button').disabled) return;
  clearTimeout(autoTimer);autoTimerPending=false;
  analysis.cancel();
  let g = ++generation;
  clearProgress();
  if (editing || game.isGameOver()) {activeAnalysis=0;return;}
  activeAnalysis=g;
  arrows = []; arrowColors={}; maiaChoices=[]; $('maia-play').hidden=true; $('maia-info').textContent='';
  drawArrows();
  let fen = game.fen(),
    style = $('style').value,
    count = +$(game.turn() === 'w' ? 'wa' : 'ba').value;
  $('status').textContent = 'Анализ…';
  try {
    startProgress('sf-progress',4000);
    let r = await analysis.search(
      fen,
      Math.min(game.moves().length, style === 'Human' ? Math.max(2,count) : style === 'Engine' ? Math.max(2,count) : 10),
      style === 'Engine' || style === 'Human' ? 4000 : 500 + (3500 * (+$('elo').value - 600)) / 2400,
      numberSetting('depth'),
    );
    if (g !== generation) return;
    if (!r.length) throw new Error('Stockfish returned no lines');
    finishProgress('sf-progress');
    let top = r[0],
      cp = top.cp * (game.turn() === 'w' ? 1 : -1);
    $('fill').style.width = 100 / (1 + Math.exp(-cp / 350)) + '%';
    $('status').textContent =
      top.mate !== null
        ? 'Mate ' + top.mate
        : (cp / 100).toFixed(2) + ' · depth ' + top.depth;
    const depth=numberSetting('depth');
    const baseline=r.slice();
    for(const line of baseline){const u=line.pv[0];if(!moveCache.has(cacheKey(fen,depth,u)))scored(fen,u,baseline,line,depth);}
    if(style==='Human'){
      if($('play-mode').value==='opponent' && game.turn()===mySide()){ $('maia-info').textContent='Ваш ход. Maia играет за другую сторону.'; render(); return; }
      $('maia-info').textContent='Maia 3 загружается…';
      startProgress('maia-progress');
      try {const result=await predictMaia(fen,+$('elo').value); if(g!==generation||game.fen()!==fen||$('style').value!=='Human')return;
        finishProgress('maia-progress');
        const legal=new Set(game.moves({verbose:true}).map(uci));
        maiaChoices=[...result.moves].filter(([u])=>legal.has(u)).sort((a,b)=>b[1]-a[1]).slice(0,count); maiaFen=fen;
        const colors={};
        startProgress('class-progress',0,maiaChoices.length);
        for(const [u] of maiaChoices){
          let v=moveCache.get(cacheKey(fen,depth,u));
          if(!v){const p=(await analysis.search(fen,1,1200,depth,u))[0];if(g!==generation||game.fen()!==fen)return;if(p)v=scored(fen,u,baseline,p,depth);}
          progressRows['class-progress'].count++;paintProgress();
          colors[u]=iconColors[categories.indexOf(v?.category)]||'#a3a3a3';
        }
        finishProgress('class-progress');
        startProgress('arrow-progress'); arrowColors=colors; arrows=maiaChoices.map(([u])=>u); $('maia-info').textContent=maiaChoices.map(([u,p])=>u+' '+(p*100).toFixed(1)+'%').join(' · '); $('maia-play').hidden=$('play-mode').value!=='opponent'||!maiaChoices.length; render(); finishProgress('arrow-progress');
      }catch(e){if(g===generation){failProgress();$('maia-info').textContent='Ошибка Maia: '+e.message;}}
      return;
    }
    if (style !== 'Engine' && top.mate === null) {
      let near = r.filter((x) => x.mate === null && top.cp - x.cp <= 18);
      near.sort(
        (a, b) =>
          humanScore(new Chess(fen), b.pv[0], style) +
          b.cp -
          (humanScore(new Chess(fen), a.pv[0], style) + a.cp),
      );
      r = [...near, ...r.filter((x) => !near.includes(x))];
    }
    startProgress('class-progress');
    arrows = r.slice(0, count).map((x) => x.pv[0]);
    arrowColors=Object.fromEntries(arrows.map(u=>[u,iconColors[categories.indexOf(moveCache.get(cacheKey(fen,depth,u))?.category)]||'#a3a3a3']));
    finishProgress('class-progress');startProgress('arrow-progress');render();finishProgress('arrow-progress');
  } catch (e) {
    if (g === generation){failProgress();$('status').textContent = 'Stockfish не ответил. Запусти анализ ещё раз.';}
  } finally {if(activeAnalysis===g){activeAnalysis=0;scheduleReview();}}
}
function offered(b, u) {
  let c = b.turn(),
    p = b.get(u.slice(0, 2));
  if (!p || 'pk'.includes(p.type)) return false;
  let initial = material(b, c),
    dest = u.slice(2, 4);
  moveU(b, u);
  return b
    .moves({ verbose: true })
    .filter((m) => m.to === dest && m.captured)
    .some((m) => {
      let t = new Chess(b.fen());
      t.move(m);
      if (initial - material(t, c) < 2) return false;
      return !t
        .moves({ verbose: true })
        .filter((x) => x.to === dest && x.captured)
        .some((x) => {
          let z = new Chess(t.fen());
          z.move(x);
          return initial - material(z, c) < 1.8;
        });
    });
}
const ep = (x) => 1 / (1 + Math.exp(-x.cp / 350));
function classify(best, played, sac) {
  let loss = Math.max(0, ep(best) - ep(played));
  if (
    sac &&
    loss <= 0.02 &&
    (played.mate > 0 || (played.depth >= 18 && ep(played) >= 0.48))
  )
    return 'Brilliant';
  if (best.pv[0] === played.pv[0]) return 'Best';
  if (ep(best) >= 0.75 && ep(played) < 0.6 && loss >= 0.15) return 'Miss';
  return loss < 0.02
    ? 'Excellent'
    : loss < 0.05
      ? 'Good'
      : loss < 0.1
        ? 'Inaccuracy'
        : loss < 0.2
          ? 'Mistake'
          : 'Blunder';
}
let reviewBusy=false, reviewTimer, reviewFailed=new Set();
function scheduleReview(){
  clearTimeout(reviewTimer);
  reviewTimer=setTimeout(drainReview,180);
}
async function drainReview(){
  if(reviewBusy||editing||$('report-button').disabled) return;
  const i=trail.findLastIndex((m,i)=>!records.some(r=>r.ply===i+1&&r.fen===m.after&&Number.isFinite(r.quality))&&!reviewFailed.has(m.before+uci(m)));
  if(i<0)return;
  const m=trail[i], fen=m.before, u=uci(m), g=reviewGen;
  if((activeAnalysis||autoTimerPending)&&!moveCache.has(cacheKey(fen,numberSetting('depth'),u))){scheduleReview();return;}
  reviewBusy=true;
  $('review').textContent='Проверка хода '+(i+1)+' / '+trail.length+'…';
  try{
    const b=new Chess(fen), depth=numberSetting('depth');
    let v=moveCache.get(cacheKey(fen,depth,u));
    if(!v){const r=await reviewer.search(fen,Math.min(3,b.moves().length),1200,depth);if(!r.length)throw Error('Нет оценки');for(const p of r)scored(fen,p.pv[0],r,p,depth);v=moveCache.get(cacheKey(fen,depth,u));if(!v){const p=(await reviewer.search(fen,1,1200,depth,u))[0];if(!p)throw Error('Нет оценки хода');v=scored(fen,u,r,p,depth);}}
    if(g!==reviewGen||trail[i]!==m)return;
    records=records.filter(r=>r.ply!==i+1);
    records.push({color:m.color,...v,fen:m.after,ply:i+1});
    $('review').textContent=m.san+' — '+v.category;
    save();renderStats();
  }catch(e){if(g===reviewGen&&trail[i]===m){reviewFailed.add(fen+u);$('review').textContent='Не удалось оценить '+m.san+'; доступен полный анализ.';}}
  finally{reviewBusy=false;scheduleReview();}
}
$('report-button').onclick = async () => {
  const history = game.history({verbose:true}), moves = $('report-scope').value==='last' ? history.slice(-1) : history, g=++reportGen, out=$('game-report');
  if(editing || !moves.length) { out.textContent='Сначала сыграй хотя бы один ход.'; return; }
  $('report-button').disabled=true;activeAnalysis=0;clearProgress(); reviewer.cancel(); reviewGen++; analysis.cancel(); generation++;
  const totals={w:[],b:[]}, updated=[], evaluation=[];
  try {
    for(let i=0;i<moves.length;i++) {
      if(g!==reportGen) return;
      const m=moves[i], b=new Chess(m.before), u=uci(m);
      out.textContent=`Анализ ${i+1} / ${moves.length}…`;
      const depth=numberSetting('depth');
      let v=moveCache.get(cacheKey(m.before,depth,u));
      if(!v){
        const lines=await reportEngine.search(m.before,Math.min(3,b.moves().length),1200,depth);
        if(g!==reportGen)return;if(!lines.length)throw Error('Нет оценки');
        for(const line of lines)scored(m.before,line.pv[0],lines,line,depth);
        v=moveCache.get(cacheKey(m.before,depth,u));
        if(!v){const played=(await reportEngine.search(m.before,1,1200,depth,u))[0];if(g!==reportGen)return;if(!played)throw Error('Нет оценки хода');v=scored(m.before,u,lines,played,depth);}
      }
      totals[m.color].push({loss:v.loss,cp:v.rawCp,top:v.top,near:v.loss<=.05});
      evaluation.push(Math.max(-1000,Math.min(1000,v.eval*(m.color==='w'?1:-1))));
      updated.push({color:m.color,...v,fen:m.after,ply:history.length-moves.length+i+1});
    }
    records= moves.length===history.length ? updated : [...records.filter(r=>r.ply!==history.length),...updated]; save(); renderStats(); out.replaceChildren();
    for(const c of [mySide(),flipped?'w':'b']) {
      const a=totals[c]; if(!a.length) continue;
      const mean=k=>a.reduce((sum,x)=>sum+Number(x[k]),0)/a.length;
      const cp=a.filter(x=>x.cp!==null); const acpl=cp.length?(cp.reduce((sum,x)=>sum+x.cp,0)/cp.length).toFixed(1):'—';
      const block=document.createElement('div'); block.className='report-side';
      block.dataset.color=c; block.append(document.createTextNode(sideLabel(c))); block.append(document.createTextNode(` · ${a.length} ходов\nТочность (оценка): ${(100*(1-mean('loss'))).toFixed(1)}%\nСовпадение с первым ходом движка: ${(100*mean('top')).toFixed(0)}%\nБлизкие к лучшему: ${(100*mean('near')).toFixed(0)}%\nACPL (без матовых оценок): ${acpl} cp\nСредняя потеря ожидаемого результата: ${(100*mean('loss')).toFixed(1)} п.п.`)); out.append(block);
    }
    const chart=document.createElement('div'); chart.innerHTML='<strong>График оценки · белые выше линии</strong><svg viewBox="0 0 320 120" style="width:100%;height:auto;position:static" role="img" aria-label="График оценки"><path d="M0 60 H320" stroke="#888"/><polyline fill="none" stroke="#81b64c" stroke-width="2" points="'+evaluation.map((v,i)=>`${(i+1)*320/evaluation.length},${60-v*.055}`).join(' ')+'"/></svg>'; out.append(chart);
    const note=document.createElement('small'); note.textContent='Реалистичность: по этим показателям нельзя определить, человек ли играл. Для вероятностей человеческих ходов нужна модель наподобие Maia. Точность — собственная приближённая метрика, не Chess.com.'; out.append(note);
  } catch(e) { if(g===reportGen) out.textContent='Анализ не завершён: '+e.message; }
  finally { if(g===reportGen) { $('report-button').disabled=false; queueAuto();scheduleReview(); } }
};
$('undo').onclick = () => {
  let fen = game.fen();
  if (game.undo()) {
    trail.pop();
    records = records.filter((r) => r.ply ? r.ply <= game.history().length : r.fen !== fen);
    last = game.history({ verbose: true }).at(-1) || null;
    changed();
  }
};
$('flip').onclick = () => {
  closeOwnPreview();
  activeAnimations.forEach((animation) => animation.cancel());
  flipped = !flipped;
  render();
  if($('style').value==='Human') analyse();
};
$('reset').onclick = () => {
  reviewGen++; reviewer.cancel(); reviewFailed.clear();
  game.reset();
  trail=[];
  records = [];
  last = null;
  selected = null;
  changed();
};
$('analyse').onclick = analyse;
$('play-mode').onchange=()=>{closeOwnPreview();generation++;analysis.cancel();arrows=[];arrowColors={};maiaChoices=[];$('maia-play').hidden=true;selected=null;render();analyse();};
for (const id of ['style', 'elo', 'depth', 'wa', 'ba'])
  $(id).onchange = analyse;
$('quality-preset').onchange=()=>{$('depth').value=$('quality-preset').value;analyse();};
$('auto').onchange = () => {
  if ($('auto').checked) analyse();
  else {
    clearTimeout(autoTimer);autoTimerPending=false;activeAnalysis=0;clearProgress();
    generation++;
    analysis.cancel();
    $('status').textContent = 'Автоанализ выключен';
  }
};
function syncFen() {
  let rows = [];
  for (let y = 8; y >= 1; y--) {
    let row = '',
      empty = 0;
    for (let f of files) {
      let p = draft[f + y];
      if (!p) {
        empty++;
        continue;
      }
      if (empty) {
        row += empty;
        empty = 0;
      }
      row += p.color === 'w' ? p.type.toUpperCase() : p.type;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  $('fen').value = rows.join('/') + ' ' + turn + ' - - 0 1';
}
$('edit').onclick = () => {
  closeOwnPreview();
  reportGen++; reportEngine.cancel(); $('report-button').disabled=false; $('game-report').textContent='';
  editing = !editing;
  $('editor').hidden = !editing;
  $('edit').setAttribute('aria-expanded', String(editing));
  if (editing) {
    analysis.cancel();
    reviewer.cancel();
    generation++;activeAnalysis=0;clearProgress();
    reviewGen++;
    draft = {};
    for (let i = 0; i < 64; i++) {
      let s = square(i),
        p = game.get(s);
      if (p) draft[s] = p;
    }
    turn = game.turn();
    $('fen').value = game.fen();
    $('editor-error').textContent = '';
    $('review').textContent = '';
    $('status').textContent = 'Редактирование позиции';
    $('fill').style.width = '50%';
    arrows = []; arrowColors={};
  } else {
    $('status').textContent = game.isGameOver() ? 'Партия завершена' : 'Готово';
    if ($('auto').checked) analyse();
  }
  render();
  if(!editing)scheduleReview();
};
$('clear').onclick = () => {
  draft = {};
  syncFen();
  render();
};
$('turn').onclick = () => {
  turn = turn === 'w' ? 'b' : 'w';
  syncFen();
};
$('load').onclick = () => {
  try {
    game.load($('fen').value.trim());
    reviewGen++; reviewer.cancel(); reviewFailed.clear();
    trail=[];
    editing = false;
    $('editor').hidden = true;
    $('edit').setAttribute('aria-expanded', 'false');
    records = [];
    last = null;
    selected = null;
    changed();
  } catch (e) {
    $('editor-error').textContent = e.message;
  }
};
render();
$('status').textContent = 'Готово';
queueAuto();scheduleReview();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .catch(() => {});
}


