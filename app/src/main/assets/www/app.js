// app.js — Tbox 體檢：在車上只用旋鈕測五件事（① 系統資訊 ② 裁切 ③ 按鍵 ④ 麥克風 ⑤ 分割畫面）。
// kit.js 是架子（選單、設定、更新、LOG…），通常不用動。原生功能在外殼 Tbox.kt／Bridge.kt。
'use strict';
(function () {
const { $, $$, esc, call, jcall } = kit;
const N = kit.native;
const p2 = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`; };
const yn = v => (v ? '有' : '沒有');
const preview = () => kit.toast('（預覽）車上才能用');
const txt = (id, t) => { const e = $('#' + id); if (e) e.textContent = t; };
const save = (name, text) => (N ? call('saveDownload', `${name}_${stamp()}.txt`, text, 'text/plain') : '');

window.APP = {
  async init() {
    // 車機螢幕密度低，第一次打開自動把介面放大（之後可以在下方「100%」自己調）
    try {
      if (!kit.data.get('tb_zoom_auto', false)) {
        const z = Math.max(100, Math.min(160, Math.round(innerWidth / 1000 * 10) * 10));
        kit.cfg.set('zoom', z, true);
        kit.data.set('tb_zoom_auto', true);
        kit.fit();
      }
    } catch (e) { kit.log.err('自動介面大小', e); }
    loadState();
    // 下方左邊顯示盒子目前最高溫（每 5 秒；有 CPU／GPU 感測器就只看它們，射頻那類本來就比較燙），太熱一眼就看得到
    const temp = () => { const all = jcall('tboxTemps') || [], e = $('#fState'), cpu = all.filter(x => /cpu|gpu|soc/i.test(x.name)), t = cpu.length ? cpu : all; if (!e || !t.length) return; const m = t.reduce((a, b) => (b.c > a.c ? b : a)); e.textContent = `🌡 ${cpu.length ? 'CPU ' : ''}最高 ${m.c.toFixed(0)}°C（${m.name}）`; e.style.color = m.c >= 70 ? 'var(--warn)' : ''; };
    temp(); setInterval(kit.safe(temp, '溫度'), 5000);
    // 車機／平板：外殼記得的才是準的（它開機就先排好版）
    const dm = call('deviceMode'); if (dm && dm !== kit.cfg.get('dev_mode')) kit.cfg.set('dev_mode', dm, true);
    // 一打開就是 🚗 車用畫面（設定可關）；熱更新後畫面重載也會再打開
    if (kit.cfg.get('car_boot') && kit.has('carOpen') && !call('carActive')) setTimeout(carOpen, 800);
  },
};

// =====================================================================
// 旋鈕操作：轉＝焦點往前／往後（頭尾相接）；上下左右＝往那個方向；確認＝按下
// =====================================================================
const FOC = 'button,[data-go],[data-act],input:not([type=hidden]),select,textarea,[tabindex]';
function scopeEl() {
  if (!$('#sheet').hidden) return $('#sheet');
  if (document.body.classList.contains('drawer')) return $('#drawer');
  return document.body;
}
function focusables(scope) {
  scope = scope || scopeEl();
  return $$(FOC, scope).filter(el => {
    if (el.tabIndex < 0 || el.disabled || el.closest('[hidden]')) return false;
    if (scope === document.body && el.closest('#drawer,#sheet,#scrim')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}
function focusEl(el) {
  if (!el) return;
  try { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
}
function focusIn(root) {
  if (!root) return;
  const list = focusables();
  focusEl($('[data-cur]', root) || list.find(el => root.contains(el)) || list[0]);
}
function move(d) {
  const list = focusables(); if (!list.length) return;
  const i = list.indexOf(document.activeElement);
  if (i < 0) return focusIn($('#page'));       // 焦點不見了：回到這頁的第一個
  focusEl(list[(i + d + list.length) % list.length]);
}
function spatial(dir) {
  const list = focusables(), cur = document.activeElement;
  if (!list.includes(cur)) return focusIn($('#page'));
  const a = cur.getBoundingClientRect(), vh = innerHeight;
  // 很高的區塊（例如很長的清單）：先在裡面捲，捲到底才跳到下一個
  if (dir === 'Down' && a.height > vh * 0.5 && a.bottom > vh - 50) { document.scrollingElement.scrollBy(0, vh * 0.5); return; }
  if (dir === 'Up' && a.height > vh * 0.5 && a.top < 60) { document.scrollingElement.scrollBy(0, -vh * 0.5); return; }
  let best = null, bs = Infinity;
  for (const el of list) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect(), h = dir === 'Right' || dir === 'Left';
    // 主方向：邊到邊的距離；側向：兩個區間的距離（有重疊就是 0），才不會被很高的卡片中心點騙
    let main = dir === 'Right' ? r.left - a.right : dir === 'Left' ? a.left - r.right : dir === 'Down' ? r.top - a.bottom : a.top - r.bottom;
    const cross = h ? Math.max(0, r.top - a.bottom, a.top - r.bottom) : Math.max(0, r.left - a.right, a.left - r.right);
    if (main < -4) continue; if (main < 0) main = 0;
    const s = 13 * main * main + cross * cross;   // 跟 Android 的焦點規則一樣：主方向近的優先
    if (s < bs) { bs = s; best = el; }
  }
  if (best) focusEl(best);
  else if (dir === 'Down' || dir === 'Up') document.scrollingElement.scrollBy(0, (dir === 'Down' ? 1 : -1) * vh * 0.5);
}
document.addEventListener('keydown', e => {
  if (emb) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) embClose(); return; }
  if (crop) {                                  // 裁切格子：確認＝切換全螢幕，其他鍵＝離開
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;
    if (e.key === 'Enter' || e.key === ' ') cropToggle(); else cropClose();
    return;
  }
  const ae = document.activeElement || {};
  const typing = (ae.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range)$/.test(ae.type)) || ae.tagName === 'TEXTAREA';
  if (e.key && e.key.startsWith('Arrow')) {
    if (ae.type === 'number' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {   // 數字欄：左右＝減／加
      e.preventDefault(); e.key === 'ArrowLeft' ? ae.stepDown() : ae.stepUp(); ae.dispatchEvent(new Event('change', { bubbles: true })); return;
    }
    if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
    if (ae.tagName === 'SELECT') return;
    e.preventDefault();
    // 這台盒子轉旋鈕送的是「左／右」鍵 → 當成轉（一個一個走）；推旋鈕走 onPush（往那個方向）
    if (kit.cfg.get('lr_rot') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) move((e.key === 'ArrowRight') !== !!kit.cfg.get('rot_inv') ? 1 : -1);
    else spatial(e.key.slice(5));
    return;
  }
  if (e.key === 'Tab') { e.preventDefault(); move(e.shiftKey ? -1 : 1); return; }
  if (e.key === 'Enter' && ae.tagName === 'INPUT' && ae.type === 'checkbox') { e.preventDefault(); ae.click(); }
}, true);
// 保險：焦點不管為什麼掉了（畫面重畫、視窗關掉），一下子之後放回這頁
// （被移除的元素不會觸發 focusout，所以用輪詢；只是比對一個值，很省）
setInterval(() => {
  if (crop || emb || (document.activeElement && document.activeElement !== document.body)) return;
  const sc = scopeEl(); focusIn(sc === document.body ? $('#page') : sc);
}, 300);
// 外殼把旋鈕／滾輪轉成這個
window.onRotate = s => { if (!crop && !emb) move((+s > 0) !== !!kit.cfg.get('rot_inv') ? 1 : -1); };
kit.DEFAULTS.rot_inv = false; kit.DEFAULTS.lr_rot = true;
kit.SETTINGS.unshift({ sec: '旋鈕', k: 'lr_rot', label: '左右鍵當成旋轉', type: 'bool', help: '這台盒子轉旋鈕送的是左／右鍵；打開＝一個一個走（推旋鈕才往那個方向）' });
// 推旋鈕（外殼送 onPush）：往那個方向移；引導測試中就記錄下來
const PUSHZ = { Up: '上', Down: '下', Left: '左', Right: '右' };
window.onPush = d => {
  try {
    const o = { kind: 'push', dir: d, action: 'down', t: Date.now(), captured: !!G };
    KEYS.unshift(keyLine(o)); if (KEYS.length > 1000) KEYS.pop(); kit.log.w('🔑 ' + KEYS[0]);
    if (G) { guideHit(o); return; }
    txt('tkLast', '最後：' + evName(o)); drawKeys();
    if (crop) return cropClose(); if (emb) return;
    spatial(d);
  } catch (e) { kit.log.err('推旋鈕', e); }
};
kit.SETTINGS.unshift({ sec: '旋鈕', k: 'rot_inv', label: '旋轉方向反過來', type: 'bool', help: '順轉時焦點卻往回跑，就打開這個' });
// 返回鍵：裁切格子開著就先關掉
const back0 = window.onBack;
window.onBack = () => { if (emb) { embClose(); return true; } if (crop) { cropClose(); return true; } return back0 ? back0() : false; };
// 換頁、開選單、彈出視窗之後，焦點放到合理的地方（不然旋鈕會不知道在哪）
const go0 = kit.go;
kit.go = (id, noHist) => {
  const from = kit.nav.cur;
  go0(id, noHist);
  const pg = $('#page');                       // 架子的頁（設定、LOG、更新…）上面也放同一排分頁
  if (pg && !$('.tb-strip', pg)) pg.insertAdjacentHTML('afterbegin', strip(kit.nav.cur));
  const k = TESTS.findIndex(t => t[0] === kit.nav.cur);   // 測試頁最下面：直接到下一項（最後一項回首頁存報告）
  if (pg && k > 0) { const [nid, ic, nm] = TESTS[k < 5 ? k + 1 : 0]; pg.insertAdjacentHTML('beforeend', `<div class="row end"><button class="btn" data-go="${nid}">${k < 5 ? `下一項：${ic} ${nm}` : '回首頁存報告'} ▶</button></div>`); }
  setTimeout(() => {
    if (!$('#sheet').hidden) return;
    const ae = document.activeElement;
    if (kit.nav.cur !== from || !ae || ae === document.body || !document.contains(ae) || ae.closest('#drawer')) focusIn($('#page'));
  }, 40);
};
kit.act('menu', () => {
  const on = !document.body.classList.contains('drawer');
  document.body.classList.toggle('drawer', on);
  setTimeout(() => (on ? focusEl(focusables($('#drawer'))[0]) : focusIn($('#page'))), 60);
});
let preSheet = null;
const sheet0 = kit.sheet, close0 = kit.closeSheet;
kit.sheet = (...a) => {
  if ($('#sheet').hidden) preSheet = document.activeElement;
  const c = sheet0(...a);
  setTimeout(() => {
    if ($('#sheet').hidden || $('#sheet').contains(document.activeElement)) return;
    const l = focusables($('#sheet'));
    focusEl(l.find(x => x.classList.contains('on')) || l.find(x => x.classList.contains('pri')) || l.find(x => x.dataset.k === 'no') || l[0]);   // 目前的值／主要按鈕；危險的確認先停在「取消」
  }, 60);
  return c;
};
kit.closeSheet = () => {
  close0();
  const p = preSheet; preSheet = null;
  setTimeout(() => { if (p && p !== document.body && document.contains(p)) focusEl(p); else if (!document.contains(document.activeElement) || document.activeElement === document.body) focusIn($('#page')); }, 30);
};

// =====================================================================
// 每一頁上面都有同一排分頁按鈕＋退出
// =====================================================================
const TESTS = [
  ['home', '🏠', '首頁'], ['tb_info', '①', '系統資訊'], ['tb_crop', '②', '裁切測試'],
  ['tb_keys', '③', '按鍵測試'], ['tb_mic', '④', '麥克風'], ['tb_split', '⑤', '分割畫面'],
];
const DONE = new Set();   // 測過的頁 → 分頁按鈕打勾
// 你的判斷：看完畫面按一下（✅／❌），報告裡就有，不一定要拍照
const ANS = {};
const ask = (k, q, opts) => `<div class="tb-q"><span>${esc(q)}</span>${opts.map(o => `<button class="btn sm ${ANS[k] === o ? 'pri' : ''}" data-act="tb_ans" data-arg="${esc(k + '|' + o)}">${esc(o)}</button>`).join('')}</div>`;
kit.act('tb_ans', a => {
  const [k, v] = a.split('|'); ANS[k] = v; keep(); kit.log.w(`你的判斷：${k} → ${v}`);
  const t = { 裁切: 'tb_crop', 麥克風: 'tb_mic', 分割: 'tb_split' }[k.split('・')[0]]; if (t) done(t);   // 回答了也算測過
  $$(`[data-act="tb_ans"]`).forEach(b => { if (b.dataset.arg.startsWith(k + '|')) b.classList.toggle('pri', b.dataset.arg === a); });
});
const ansText = () => Object.entries(ANS).map(([k, v]) => `${k}：${v}`).join('\n');
// 測試結果存起來：盒子重開、App 被關掉也還在（首頁「🗑 重新開始」才會清）
let stT = 0;
function keep() { clearTimeout(stT); stT = setTimeout(() => kit.data.set('tb_state', { done: [...DONE], keys: KEYS.slice(0, 300), guide: GUIDE, mic: MIC, split: SPLIT, ans: ANS }), 1500); }
function loadState() {
  const d = kit.data.get('tb_state', null); if (!d) return;
  (d.done || []).forEach(x => DONE.add(x)); KEYS.push(...(d.keys || []));
  GUIDE.push(...(d.guide || [])); MIC.push(...(d.mic || [])); SPLIT.push(...(d.split || [])); Object.assign(ANS, d.ans || {});
}
function done(id) {
  if (DONE.has(id)) return; DONE.add(id); keep();
  const b = $(`.tb-strip [data-go="${id}"]`); if (b) b.classList.add('ok');
  if (TESTS.slice(1).every(t => DONE.has(t[0]))) setTimeout(() => { const p = report(); kit.toast(p ? '🎉 五項都測完了，報告已存到 ' + p : '🎉 五項都測完了', 6000); }, 3000);
}
function strip(cur) {
  const tab = ([id, ic, n]) => `<button class="btn tb-tab ${id === cur ? 'on' : ''} ${DONE.has(id) ? 'ok' : ''}" data-go="${id}"${id === cur ? ' data-cur="1"' : ''}>${ic} ${n.replace(/測試|畫面|系統/g, '')}</button>`;   // 分頁上用短名字，一排放得下
  return `<div class="tb-strip"><button class="btn tb-tab pri" data-act="car_open">🚗 車用</button>${tab(TESTS[0])}<button class="btn tb-tab" data-act="tb_upd">⟳ 更新</button>${TESTS.slice(1).map(tab).join('')}<button class="btn tb-tab danger" data-act="tb_exit">✕ 退出</button></div>`;
}
// ⟳ 更新：一鍵檢查雲端，有新版就直接下載（畫面更新馬上換；外殼更新會跳系統安裝畫面）
kit.act('tb_upd', async () => {
  if (!N) return preview();
  kit.toast('☁ 檢查中…');
  const r = await kit.cloudCheck(true);
  if (r.kind === 'ui' || r.kind === 'shell') { kit.toast(r.msg + '，下載中…', 4000); const b = $('[data-act=cloud_go]'); if (b) b.click(); }
  else kit.toast(r.msg || '好了', 4000);
});
kit.act('tb_exit', () => { if (!N) return kit.toast('（預覽）車上會回到原廠桌面'); if (DONE.size) report(); kit.log.w('退出回原廠（有測過就先自動存報告）'); call('goHome'); });
kit.GROUPS[0] = ['體檢', '#20c997', TESTS.map(t => t[0])];

// =====================================================================
// 🏠 首頁
// =====================================================================
kit.page({
  id: 'home', title: '首頁', icon: '🏠',
  render(el) {
    const i = INFO || getInfo(), d = (i && i.display) || {}, s = (i && i.system) || {};
    const n = TESTS.slice(1).filter(t => DONE.has(t[0])).length;
    el.innerHTML = strip('home') + `<div class="tb-cols">
      <div class="card hero"><b>${esc(kit.brand.title)}</b> <span class="tag ${n >= 5 ? 'ok' : ''}">已測 ${n}／5</span>
        <p class="mut small">${esc(kit.uiVer)}${N ? '・外殼 S' + call('shell') : '（預覽）'}${i ? `<br>${d.realW}×${d.realH}・${d.dpi} dpi・Android ${esc(s.android)}` : ''}</p>
        <div class="row"><button class="btn pri" data-act="tb_report">📦 存報告</button><button class="btn" data-act="tb_share">📤 分享（LINE…）</button>${rmLine()}<button class="btn" data-act="tb_reset">🗑 重新開始</button></div><div id="hmMsg" class="mut small"></div></div>
      ${advice() ? `<div class="card"><b>💡 初步建議</b><p class="small">${esc(advice()).replace(/\n/g, '<br>')}</p></div>` : ''}
      <div class="card"><b>測試順序</b><ol class="tb-ol">${['拍照', '一般、全螢幕各看一次', '🧭 引導測試，照指示做', '▶ 一鍵測試', '每種方法都試'].map((h, k) => { const [id, ic, nm] = TESTS[k + 1]; return `<li class="${DONE.has(id) ? 'ok' : ''}">${ic} ${nm}：${h}</li>`; }).join('')}</ol></div>
      <div class="card"><b>怎麼操作</b><p class="small">轉＝下一個／上一個（頭尾相接）<br>上下左右＝往那個方向（數字欄：左右＝減／加）<br>按下＝確定　返回＝上一頁<br>黃框＝目前選到的（轉的方向反了：⚙ 設定）<br>字太小：下方「%」調大小<br>☁ 有新版會跳「⬇ 更新」</p></div></div>`;
  },
});
// 遠端網頁開著時，首頁直接寫網址和 PIN（手機打這個就能看結果、下載報告）
function rmLine() {
  const r = jcall('remoteStatus') || {}; if (!r.on) return N ? '<button class="btn" data-act="tb_rm">📡 開遠端網頁</button>' : '';
  return `<p class="small" style="flex-basis:100%">📡 ${(r.ips || []).map(i => `http://${esc(i.ip)}:${r.port}`).join('　') || '（沒連網）'}　PIN <b>${esc(kit.cfg.get('remote_pin'))}</b></p>`;
}
kit.act('tb_rm', () => { kit.remoteSet(true); kit.redraw(); });
const MIC = [];
kit.act('tb_reset', async () => {
  if (!await kit.ask('清掉全部測試結果？', '按鍵紀錄、對照表、麥克風、分割畫面的結果和打勾都會清掉（LOG 不會）。', '清掉', true)) return;
  [KEYS, GUIDE, MIC, SPLIT].forEach(a => { a.length = 0; }); DONE.clear(); for (const k in ANS) delete ANS[k]; keep();
  kit.log.w('測試結果清掉了，重新開始'); kit.redraw();
});
// 根據你的答案先給正式介面的方向（只是初步建議，最後還是看整份報告）
function advice() {
  const a = k => ANS[k] || '', out = [];
  const ok = ['分割・自由視窗', '分割・相鄰'].filter(k => a(k) === '並排了');
  if (ok.length) out.push(`分割：${ok.join('、').replace(/分割・/g, '')} 可以並排 → 正式介面用 YouTube App＋地圖 App 並排`);
  else if (a('分割・內嵌') === '順') out.push('分割：系統並排不行，但內嵌網頁版順 → 正式介面走路線 A（自己的 App 裡左右各放網頁）');
  else if (a('分割・內嵌')) out.push('分割：幾種方法都不理想 → 需要再想辦法');
  if (a('裁切・全螢幕') === '都看得到') out.push('畫面：全螢幕四邊都看得到 → 正式介面可以用全螢幕');
  else if (a('裁切・全螢幕') === '有被切掉' || a('裁切・一般模式') === '有被切掉') out.push('畫面：有被切掉 → 正式介面四邊要留白（看報告裡量到的大小）');
  if (/^(對|部分對)$/.test(a('麥克風・辨識'))) out.push('語音：辨識可以用 → 正式介面可以放語音按鈕');
  else if (a('麥克風・辨識')) out.push('語音：辨識不行 → 先不做語音輸入');
  if (a('分割・旋鈕') === '只能動一邊') out.push('旋鈕：並排時只能控制一邊 → 正式介面要有「切換左右」的鍵');
  const v = verdict();
  if (/旋轉：⚠/.test(v)) out.push('旋鈕：轉動被變成游標／滑鼠 → 正式介面要自己接滾輪事件');
  else if (/旋轉：❌/.test(v)) out.push('旋鈕：收不到轉動 → 正式介面只能靠上下左右操作');
  if (/推：.*❌/.test(v)) out.push('旋鈕：有些推的方向收不到 → 正式介面不要靠那幾個方向');
  return out.join('\n');
}
function reportText() {
  const p = kit.perf.cur || {}, now = new Date().toLocaleString('zh-TW', { hour12: false });
  const miss = TESTS.slice(1).filter(t => !DONE.has(t[0])).map(t => t[1] + ' ' + t[2]);
  const sec = [['總覽', `已測 ${5 - miss.length}／5${miss.length ? '；還沒測：' + miss.join('、') : '，全部測完'}`], ['初步建議（依你的答案）', advice()], ['你的判斷與量測', ansText()], ['引導測試結論', verdict()], ['系統資訊', infoText(getInfo())],
    ['效能（存報告當下）', p.cpu != null ? `App CPU ${Math.round(p.cpu)}%、記憶體可用 ${kit.fmtSize(p.ramFree)}／${kit.fmtSize(p.ramTotal)}、這個 App 用 ${kit.fmtSize(p.appMem)}` : ''],
    ['麥克風', MIC.join('\n')], ['分割畫面', SPLIT.slice().reverse().join('\n')],
    ['引導測試（實體動作 → 代碼）', guideText()], ['按鍵紀錄（舊→新）', KEYS.slice().reverse().join('\n')]];
  return `Tbox 體檢報告　${now}　畫面 ${kit.uiVer}\n\n` + sec.map(([t, b]) => `== ${t} ==\n${b || '（沒測）'}`).join('\n\n');
}
const report = () => save('report', reportText());
kit.act('tb_share', () => { if (!N) return preview(); report(); call('shareText', `report_${stamp()}.txt`, reportText()); });   // 也順便存一份
kit.act('tb_report', () => { if (!N) return preview(); const p = report(); txt('hmMsg', p ? '已存到 ' + p + '。要拿出來：用 📡 遠端網頁下載，或檔案管理分享給 Claude' : '存檔失敗'); });

// =====================================================================
// ① 系統資訊
// =====================================================================
let INFO = null;
function getInfo() { const i = jcall('tboxInfo'); if (i && i.display) INFO = i; return INFO; }
const kvs = rows => `<div class="kv">${rows.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v == null || v === '' ? '—' : v)}</b>`).join('')}</div>`;
// 系統資訊整理成「區塊 → [名稱, 值]」：畫面的卡片和報告的文字都用同一份
function infoSecs(i) {
  const d = i.display || {}, s = i.system || {}, m = i.multi || {}, au = i.audio || {}, th = (i.thermal || []).slice().sort((x, y) => y.c - x.c);
  return [
    ['螢幕', [['實體解析度', `${d.realW} × ${d.realH} px`], ['最大視窗', `${d.maxW} × ${d.maxH}`], ['目前視窗', `${d.curW} × ${d.curH}　位置 (${d.curX}, ${d.curY})`],
      ['密度', `${d.dpi} dpi（${d.density}x）`], ['最小寬度', `${d.swDp} dp`], ['寬 × 高', `${d.wDp} × ${d.hDp} dp`], ['更新率', `${Math.round(d.refresh || 0)} Hz`],
      ['系統列', d.bars], ['網頁畫面', `${innerWidth} × ${innerHeight}（×${window.devicePixelRatio || 1}）`], ['介面大小', `${kit.cfg.get('zoom')}%`]].concat(d.err ? [['錯誤', d.err]] : [])],
    ['系統', [['Android', `${s.android}（API ${s.sdk}）`], ['型號', `${s.model}（${s.device}）`], ['版本', s.build], ['CPU', s.abi], ['晶片', s.soc], ['目前桌面', i.home]]],
    ['多視窗', [['自由視窗功能', yn(m.freeformFeature)], ['enable_freeform_support', m.enable_freeform_support],
      ['force_resizable_activities', m.force_resizable_activities], ['子母畫面', yn(m.pip)], ['本 App 在多視窗', yn(m.inMulti)]]],
    ['聲音與語音', [['麥克風硬體', yn(au.micFeature)], ['語音辨識服務', yn(au.speech)]].concat((au.inputs || []).map((x, n) => ['收音 ' + (n + 1), x]))],
    ['常用 App', (i.known || []).map(a => [a.name, a.ver || '沒有'])],
    [`溫度感測（${th.length}）`, th.length ? th.map(t => [t.name, t.c.toFixed(1) + ' °C' + (t.c >= 70 ? ' ⚠' : '')]) : [['', '系統不讓 App 讀']]],
    ['輸入裝置', (i.inputs || []).map(x => [x.name + (x.virtual ? '（虛擬）' : ''), `${x.src}　vid=${x.vid} pid=${x.pid}`])],
    [`可以開的 App（${(i.apps || []).length}）`, (i.apps || []).map(a => [a.name, a.pkg])],
  ];
}
function infoCards(i) {
  if (!i) return '<div class="card"><p class="mut">（預覽沒有外殼，車上才看得到）</p></div>';
  const d = i.display || {}, s = i.system || {}, m = i.multi || {}, au = i.audio || {}, nIn = (au.inputs || []).length;
  const chip = (t, ok) => `<span class="tag ${ok ? 'ok' : 'warn'}">${esc(t)}</span>`;
  return `<div class="row tb-chips"><button class="btn sm" data-act="tb_info_re">↻ 重新整理</button>${chip(`${d.realW}×${d.realH}`, 1)}${chip(`${d.dpi} dpi`, 1)}${chip('Android ' + s.android, 1)}${chip('自由視窗' + yn(m.freeformFeature), m.freeformFeature)}${chip('語音辨識' + yn(au.speech), au.speech)}${chip('收音 ' + nIn + ' 個', nIn)}</div>
  <div class="tb-cols">${infoSecs(i).map(([t, rows]) => `<div class="card" tabindex="0"><b>${esc(t)}</b>${kvs(rows.length ? rows : [['', '沒有']])}</div>`).join('')}</div>`;
}
const infoText = i => (i ? infoSecs(i).map(([t, rows]) => `【${t}】\n` + rows.map(([k, v]) => `  ${k ? k + '：' : ''}${v == null || v === '' ? '—' : v}`).join('\n')).join('\n') : '（沒有資料）');
kit.page({
  id: 'tb_info', title: '系統資訊', icon: '①',
  render(el) {
    el.innerHTML = strip('tb_info') + '<div id="tiBody"></div>';
    $('#tiBody', el).innerHTML = infoCards(getInfo()); if (INFO) done('tb_info');
  },
});
kit.act('tb_info_re', () => { const b = $('#tiBody'); if (b) b.innerHTML = infoCards(getInfo()); focusEl($('[data-act=tb_info_re]')); kit.toast('已更新'); });

// =====================================================================
// ② 裁切測試：鋪滿 1～1000 號格子（50 欄 × 20 列），四邊上紅、下綠、左藍、右黃
// =====================================================================
let crop = null, cropImm = false;
// 蓋滿整個畫面的層（裁切格子、內嵌網頁）：用真正的螢幕大小，不跟介面縮放；關掉後焦點回這頁
function ovOpen(id, html) {
  document.documentElement.style.zoom = '';
  const d = document.createElement('div'); d.id = id; d.innerHTML = html; document.body.appendChild(d);
  try { document.activeElement && document.activeElement.blur(); } catch (e) {}
  return d;
}
const ovDone = sel => { kit.fit(); setTimeout(() => (sel && $(sel) ? focusEl($(sel)) : nextFocus()), 60); };
// 做完一段測試：焦點直接跳到要回答的按鈕（沒有就跳「下一項」），少轉幾格
const nextFocus = () => { const q = $$('#page .tb-q').find(x => !$('.pri', x)); focusEl((q && $('button', q)) || $('#page .row.end [data-go]') || focusables()[0]); };
kit.page({
  id: 'tb_crop', title: '裁切測試', icon: '②',
  render(el) {
    el.innerHTML = strip('tb_crop') + `<div class="card"><b>畫面會被切掉多少？</b>
      <p>按 ▶ 會鋪滿 1～1000 號格子（50×20），四邊：<b style="color:#f55">上紅</b>、<b style="color:#5d5">下綠</b>、<b style="color:#69f">左藍</b>、<b style="color:#ee4">右黃</b>。格子裡按「確認」切換<b>全螢幕／一般</b>，其他鍵或返回離開（轉旋鈕不會離開）。看完回來按答案；有被切到最好拍照。</p>
      <div class="row tb-big"><button class="btn pri" data-act="tb_crop_open">▶ 開始裁切測試</button></div>
      ${ask('裁切・一般模式', '一般模式：四邊（1、50、951、1000）都看得到？', ['都看得到', '有被切掉'])}${ask('裁切・全螢幕', '全螢幕：四邊都看得到？', ['都看得到', '有被切掉', '沒差別'])}</div>`;
  },
});
function cropHtml() {
  let h = '';
  for (let r = 0; r < 20; r++) {
    for (let c = 0; c < 50; c++) {
      const cls = r === 0 ? 'e-t' : r === 19 ? 'e-b' : c === 0 ? 'e-l' : c === 49 ? 'e-r' : ((r + c) % 2 ? 'o' : '');
      h += `<i class="${cls}">${r * 50 + c + 1}</i>`;
    }
  }
  return h + '<div class="tb-cl" id="tbCl"></div>';
}
function cropLabel() {
  const l = $('#tbCl'); if (!l) return;
  const dpr = window.devicePixelRatio || 1, m = cropImm ? '全螢幕' : '一般', px = `${Math.round(innerWidth * dpr)}×${Math.round(innerHeight * dpr)} px`;
  ANS[`裁切・${m}量到`] = px; keep();   // 量到的格子區大小也進報告（跟實體解析度比就知道切掉多少）
  const d = (INFO || getInfo() || {}).display;   // 用快取，不要每次都跟外殼要
  l.innerHTML = `${m} 模式　格子區 ${innerWidth}×${innerHeight}（實際約 ${px}${d ? `，螢幕 ${d.realW}×${d.realH}` : ''}）<br>按「確認」切換全螢幕／一般　按其他鍵離開`;
}
function cropOpen() {
  if (crop) return;
  crop = ovOpen('tbCrop', cropHtml()); crop.onclick = cropClose;
  cropImm = false; cropLabel();
  kit.log.w('裁切測試：打開');
}
function cropClose() {
  if (!crop) return;
  crop.remove(); crop = null;
  if (cropImm) { call('immersive', false); cropImm = false; }
  kit.log.w('裁切測試：關閉'); ovDone();
}
function cropToggle() {
  cropImm = !cropImm;
  call('immersive', cropImm);
  cropLabel(); setTimeout(cropLabel, 500);
  kit.log.w('裁切測試：' + (cropImm ? '全螢幕' : '一般') + ` ${innerWidth}x${innerHeight}`); done('tb_crop');
}
addEventListener('resize', () => { if (crop || emb) document.documentElement.style.zoom = ''; if (crop) cropLabel(); });
kit.act('tb_crop_open', () => cropOpen());

// =====================================================================
// ③ 按鍵測試：外殼把每個事件送到 onKeyRaw
// =====================================================================
const KEYS = [];   // 最新的在前面
function keyLine(o) {
  const t = new Date(o.t || Date.now());
  const ts = `${p2(t.getHours())}:${p2(t.getMinutes())}:${p2(t.getSeconds())}.${String(t.getMilliseconds()).padStart(3, '0')}`;
  const lock = o.captured ? ' 🔒' : '';
  if (o.kind === 'key') {
    const act = o.action === 'down' ? '按下' : o.action === 'up' ? '放開' : '多重';
    return `${ts} 鍵 ${act} code=${o.code} ${o.name} scan=${o.scan}${o.rep ? ' 重複' + o.rep : ''}${o.long ? ' 長按' : ''}　${o.src} ${o.dev}${lock}`;
  }
  if (o.kind === 'push') return `${ts} 推 ${PUSHZ[o.dir]}${lock}`;
  const kn = { rotary: '旋鈕', cursor: '游標', touch: '觸控' }[o.kind] || o.kind;
  let s = `${ts} ${kn} ${o.action} x=${o.x} y=${o.y}`;
  if (o.scroll) s += ` 旋轉=${o.scroll}`;
  if (o.vscroll) s += ` 垂直滾=${o.vscroll}`;
  if (o.hscroll) s += ` 水平滾=${o.hscroll}`;
  if (o.btn) s += ` 按鈕=${o.btn}`;
  return `${s}　${o.src} ${o.dev}${lock}`;
}
function drawKeys() {
  txt('tkLog', KEYS.slice(0, 20).join('\n') || '（還沒收到。轉一下旋鈕、推上下左右、按方向盤上的鍵試試）');
  txt('tkCount', `共 ${KEYS.length} 筆`);
}
window.onKeyRaw = s => {
  try {
    const o = JSON.parse(s), line = keyLine(o);
    guideHit(o); keep(); if (!/MOVE|HOVER|up/.test(o.action)) txt('tkLast', '最後：' + evName(o));   // 大字顯示，車上一眼看得到
    KEYS.unshift(line); if (KEYS.length > 1000) KEYS.pop();
    kit.log.w('🔑 ' + line);
    drawKeys();
  } catch (e) { kit.log.err('按鍵記錄', e); }
};
kit.page({
  id: 'tb_keys', title: '按鍵測試', icon: '③',
  render(el) {
    el.innerHTML = strip('tb_keys') + `<div class="row"><button class="btn pri" data-act="tb_guide">🧭 引導測試（自動對照）</button><button class="btn" data-act="tb_keys_clear">🗑 清除紀錄</button><span id="tkCount" class="mut small"></span></div>
      <div id="tkLast" class="tb-res"></div><div id="tkGuide"></div>
      <p class="small mut">🧭 照畫面做 15 個動作（1–2 分鐘，期間按鍵不會動到畫面），做完自動產生「動作 → 代碼」對照表。下面是收到的每一筆原始事件。</p>
      <pre id="tkLog" class="tb-log"></pre>`;
    drawKeys(); drawGuide();
  },
});
// ---------- 🧭 引導測試：一步一步叫你做某個動作，自動記下它送出什麼 → 實體動作對照表
const STEPS = ['旋鈕順轉一格', '旋鈕逆轉一格', '旋鈕按一下', '旋鈕長按 2 秒', '旋鈕往上推', '旋鈕往下推', '旋鈕往左推', '旋鈕往右推',
  '返回鍵', '主畫面（HOME）鍵（會跳回桌面，再開回來就好）', '方向盤：下一首', '方向盤：上一首', '方向盤：音量＋', '方向盤：音量－', '方向盤：語音鍵'];
const STEP_WAIT = 7000;     // 這麼久沒動作就記「沒收到」、換下一步
let G = null;               // { i, t, res: [{step, got[]}] }
const GUIDE = [];           // 最後一次的結果
function evName(o) {
  if (o.kind === 'key') return `鍵 ${o.code} ${o.name.replace('KEYCODE_', '')}${o.long ? '（長按）' : ''}`;
  if (o.kind === 'push') return '推 ' + PUSHZ[o.dir];
  return o.scroll ? `旋鈕 ${o.scroll > 0 ? '+' : '-'}` : o.vscroll ? `滾輪 ${o.vscroll > 0 ? '上' : '下'}` : `${o.kind} ${o.action}`;
}
function guideHit(o) {
  if (!G || /MOVE|HOVER/.test(o.action) || (o.kind === 'key' && o.action === 'up')) return;
  if (/滑鼠|0x2002/.test(o.src || '') || Date.now() - G.t0 < 700) return;   // 滑鼠不算；按「開始」那一下也不算
  if (o.name === 'KEYCODE_BACK') {                       // 返回鍵連按 3 下＝中途離開
    G.backs = (G.backs || []).filter(t => Date.now() - t < 1500).concat(Date.now());
    if (G.backs.length >= 3) { call('keyCaptureStop'); G = null; kit.log.w('🧭 引導測試中途離開'); drawGuide(); return; }
  }
  const r = G.res[G.i], n = evName(o);
  if (!r.got.includes(n)) r.got.push(n);
  if (!G.hit) { G.hit = Date.now(); setTimeout(guideNext, /長按/.test(r.step) ? 2600 : 1200); }
  drawGuide();
}
function guideNext() {
  if (!G) return;
  G.i++; G.hit = 0; G.t = Date.now();
  if (G.i >= STEPS.length) return guideEnd();
  call('keyCapture', STEP_WAIT + 3000, 120000);
  drawGuide();
}
// 順轉收到「旋鈕 +」「滾輪 上」或 NAVIGATE_PREVIOUS＝外殼會當成往回轉 → 方向反了（收到的是別種鍵就不動設定）
const rot0 = () => (GUIDE[0] ? GUIDE[0].got.join(' ') : ''), revRot = () => /旋鈕 \+|滾輪 上|NAVIGATE_PREVIOUS|DPAD_LEFT|DPAD_UP/.test(rot0());
function guideEnd() {
  call('keyCaptureStop');
  GUIDE.length = 0; GUIDE.push(...G.res); G = null; keep();
  if (/旋鈕|滾輪|NAVIGATE|DPAD/.test(rot0()) && revRot() !== !!kit.cfg.get('rot_inv')) { kit.cfg.set('rot_inv', revRot()); kit.toast('已自動調整旋轉方向', 4000); }
  kit.log.w('🧭 引導測試完成\n' + guideText()); done('tb_keys'); setTimeout(nextFocus, 100);
  drawGuide();
}
const guideText = () => GUIDE.map(r => `${r.step}　→　${r.got.join('、') || '沒收到'}`).join('\n');
// 引導測試結論：這些動作能不能直接拿來操作（之後做正式介面要知道）
function verdict() {
  if (!GUIDE.length) return '';
  const g = i => (GUIDE[i] ? GUIDE[i].got.join(' ') : ''), ok = (i, re) => re.test(g(i));
  const turn = /旋鈕|滾輪|DPAD|TAB|NAVIGATE/, push = (i, k) => ok(i, new RegExp('DPAD_' + k + '|推 ' + PUSHZ[k[0] + k.slice(1).toLowerCase()]));
  return [
    `旋轉：${ok(0, turn) && ok(1, turn) ? '✅ 可以直接用' + (revRot() ? '（方向相反，已自動反過來）' : '') : /cursor|游標|scroll/i.test(g(0) + g(1)) ? '⚠ 被變成游標／滑鼠，要另外處理' : '❌ 收不到'}`,
    `按下：${ok(2, /ENTER|DPAD_CENTER|BUTTON_A|BUTTON_\d|SPACE/) ? '✅ 可以當「確定」' : '❌ 收不到確定鍵'}`,
    `推：${['UP', 'DOWN', 'LEFT', 'RIGHT'].map((k, n) => '上下左右'[n] + (push(4 + n, k) ? '✅' : '❌')).join(' ')}`,
    `返回：${ok(8, /BACK|ESCAPE/) ? '✅' : '❌'}　方向盤鍵：${[10, 11, 12, 13, 14].filter(i => g(i) && !/背景/.test(g(i))).length}／5 個收得到`,
  ].join('\n');
}
function drawGuide() {
  const e = $('#tkGuide'); if (!e) return;
  $('#tkLast').hidden = !!G;   // 引導中：大字由下面的卡片顯示
  if (G) {
    const left = Math.max(0, Math.ceil((G.t + STEP_WAIT - Date.now()) / 1000));
    e.innerHTML = `<div class="card tb-guide"><small class="mut">第 ${G.i + 1}／${STEPS.length} 步　${G.hit ? '收到了…' : `${left} 秒內沒動作就跳過`}　（返回連按 3 下＝離開）</small>
      <div class="tb-pg"><i style="width:${Math.round(G.i / STEPS.length * 100)}%"></i></div><div class="tb-ask">請：${esc(STEPS[G.i])}</div><div class="mut small">${esc(G.res[G.i].got.join('、'))}</div></div>`;
  } else e.innerHTML = GUIDE.length ? `<div class="card"><b>🧭 引導測試結果</b><pre class="tb-verdict">${esc(verdict())}</pre><table class="tb-tbl"><tbody>${GUIDE.map(r => `<tr><td>${esc(r.step)}</td><td>${esc(r.got.join('、')) || '<span class="mut">沒收到</span>'}</td></tr>`).join('')}</tbody></table></div>` : '';
}
setInterval(() => {
  if (!G) return;
  if (document.hidden) { G.t = Date.now(); return; }   // 按了 HOME 跳出去：倒數先停，開回來再繼續
  if (!G.hit && Date.now() - G.t > STEP_WAIT) guideNext(); else drawGuide();
}, 500);
// 某一步讓 App 跳到背景（例如 HOME）：記下來，回來後換下一步
document.addEventListener('visibilitychange', () => {
  if (!G) return;
  if (!document.hidden) { if (G.away) { G.away = false; setTimeout(guideNext, 800); } return; }
  const r = G.res[G.i]; if (!r.got.includes('App 被切到背景')) r.got.push('App 被切到背景');
  if (!G.hit) { G.hit = Date.now(); G.away = true; }
});
kit.act('tb_guide', () => {
  if (!N) return preview();
  G = { i: 0, t: Date.now(), t0: Date.now(), hit: 0, res: STEPS.map(step => ({ step, got: [] })) };
  call('keyCapture', STEP_WAIT + 3000, 120000);
  kit.log.w('🧭 引導測試開始');
  drawGuide();
});
kit.act('tb_keys_clear', async () => { if (!await kit.ask('清除按鍵紀錄？', '按鍵紀錄和引導測試的對照表都會清掉。', '清除', true)) return; KEYS.length = 0; GUIDE.length = 0; drawKeys(); drawGuide(); keep(); });

// =====================================================================
// ④ 麥克風：語音辨識、Google 介面辨識、收音音量
// =====================================================================
let micPending = null, micChain = false;
const bar = f => { const n = Math.max(0, Math.min(30, Math.round((+f || 0) * 30))); return '█'.repeat(n) + '░'.repeat(30 - n); };
const micSt = t => txt('tmSt', t), micRes = t => txt('tmRes', t);
const micLog = m => { done('tb_mic'); keep(); MIC.unshift(new Date().toLocaleTimeString('zh-TW', { hour12: false }) + ' ' + m); if (MIC.length > 30) MIC.pop(); kit.log.w('🎤 ' + m); txt('tmHist', MIC.slice(0, 8).join('\n')); };
function needMic(fn) {
  if (!N) return preview();
  if (call('micPerm')) fn();
  else { micPending = fn; micSt('請在跳出來的視窗按「允許」'); call('askMic'); }
}
window.onMicPerm = s => {
  const f = micPending; micPending = null;
  if (String(s) === 'true') { if (f) f(); } else micSt('沒有拿到麥克風權限');
};
window.onSpeech = s => {
  try {
    const o = JSON.parse(s);
    if (o.type === 'ready') micSt(`請說話…（收音：${o.dev}）`);
    else if (o.type === 'begin') micSt('聽到聲音了…');
    else if (o.type === 'rms') micSt('音量 ' + bar((o.v + 2) / 12));
    else if (o.type === 'end') micSt('辨識中…');
    else if (o.type === 'partial') { if (o.list && o.list[0]) micRes(o.list[0]); }
    else if (o.type === 'result') {
      const l = o.list || [];
      micRes(l[0] || '（沒有結果）');
      micSt(l.length > 1 ? '完成。其他候選：' + l.slice(1, 4).join('／') : '完成');
      micLog(`語音結果${o.ui ? '（Google 介面）' : ''}：${l.join(' | ') || '無'}`); nextFocus();
    } else if (o.type === 'error') {
      micSt('錯誤：' + (o.msg || o.code)); micLog('語音錯誤：' + (o.msg || o.code));
      if (o.code == null && /沒有可用/.test(o.msg || '')) { micSt('這台沒有背景語音辨識，改開 Google 語音介面…'); call('speechUi', 'zh-TW'); }
    }
  } catch (e) { kit.log.err('語音', e); }
};
window.onMicLevel = s => {
  try {
    const o = JSON.parse(s);
    if (o.err) { micChain = false; micSt('收音失敗：' + o.err); micLog('收音測試失敗：' + o.err); return; }
    const db = o.peak > 0 ? Math.round(20 * Math.log10(o.peak / 32767)) + ' dB' : '-∞ dB';
    if (!o.done) { micRes(`收音裝置：${o.dev}\n音量 ${bar(o.peak / 32767)} ${db}`); return; }
    const m = `完成。收音裝置：${o.dev}，最大音量 ${db}${o.peak < 50 ? '（幾乎沒聲音，可能收不到麥克風）' : ''}`;
    micSt(m); micLog('收音測試：' + m);
    if (micChain) { micChain = false; setTimeout(() => { micSt('接著語音辨識：請說「導航到中山二路全家」'); call('speechStart', 'zh-TW'); }, 800); }
  } catch (e) { kit.log.err('收音測試', e); }
};
kit.page({
  id: 'tb_mic', title: '麥克風', icon: '④',
  render(el) {
    el.innerHTML = strip('tb_mic') + `<div class="row tb-big"><button class="btn pri" data-act="tb_mic_all">▶ 一鍵測試（音量 → 語音）</button><button class="btn" data-act="tb_speech_ui">🎙 Google 語音介面（備用）</button></div>
      <div class="tb-cols"><div class="card"><div id="tmSt">按「一鍵測試」：先收音 4 秒看音量，接著自動開始語音辨識。</div><div id="tmRes" class="tb-res"></div></div>
      <div class="card">${ask('麥克風・辨識', '語音辨識認得對嗎？', ['對', '部分對', '錯', '沒反應'])}${ask('麥克風・音量', '音量條有跟著說話動？', ['有', '很小', '沒有'])}</div></div>
      <pre id="tmHist" class="tb-log small">${esc(MIC.slice(0, 8).join('\n'))}</pre>`;
  },
});
kit.act('tb_mic_all', () => needMic(() => { micChain = true; micRes(''); micSt('第 1 步：收音 4 秒，請說話或拍手…'); call('micLevel', 4); }));
kit.act('tb_speech_ui', () => { if (!N) return preview(); micSt('打開 Google 語音介面…'); call('speechUi', 'zh-TW'); });

// =====================================================================
// ⑤ 分割畫面：用自由視窗把 YouTube 開在左半、地圖開在右半
// =====================================================================
const SPLIT = [];
window.onSplit = s => {
  done('tb_split'); keep();
  SPLIT.unshift(new Date().toLocaleTimeString('zh-TW', { hour12: false }) + '　' + s); if (SPLIT.length > 20) SPLIT.pop();
  txt('tsLog', SPLIT.slice(0, 8).join('\n'));
};
kit.page({
  id: 'tb_split', title: '分割畫面', icon: '⑤',
  render(el) {
    const row = (btns, k, opts) => `<div class="tb-m"><div class="row">${btns}</div>${ask(k, '結果：', opts)}</div>`;
    const b = (arg, t, pri) => `<button class="btn ${pri ? 'pri' : ''}" data-act="tb_split_pair" data-arg="${arg}">${t}</button>`;
    el.innerHTML = strip('tb_split') + `<p class="small mut">先把 YouTube 和地圖從「最近使用」清掉（已開著的視窗通常不會被搬動）。每個方法試完，回來按結果。</p>
      <div class="tb-cols">
      ${row(b('youtube|maps|bounds', '① 左 YouTube｜右 地圖', 1) + b('maps|youtube|bounds', '反過來'), '分割・自由視窗', ['並排了', '只開一個全螢幕', '打不開'])}
      ${row('<button class="btn" data-act="tb_embed">② App 內嵌網頁版（路線 A）</button>', '分割・內嵌', ['順', '有點卡', '不能播'])}
      ${row('<button class="btn" data-act="tb_split_adj">③ 相鄰分割（實驗）</button>', '分割・相鄰', ['並排了', '沒反應'])}
      <div class="tb-m">${ask('分割・旋鈕', '並排時旋鈕能在兩邊切換？', ['可以', '只能動一邊', '沒試'])}</div>
      </div><pre id="tsLog" class="tb-log small">${esc(SPLIT.slice(0, 8).join('\n'))}</pre>`;
  },
});
let splitQ = '';   // 剛試的方法：從 YouTube／地圖切回來時，焦點直接放在它的答案上
kit.act('tb_split_pair', a => { if (!N) return preview(); const [l, r, how] = a.split('|'); splitQ = '分割・自由視窗'; call('splitPair', l, r, how); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && splitQ && kit.nav.cur === 'tb_split') setTimeout(() => focusEl($(`[data-arg^="${splitQ}|"]`)), 300); });
// 方法三（計畫書路線 A）：在自己的 App 裡左右各放一個網頁版（YouTube 嵌入、Google 地圖嵌入），看順不順
let emb = null;
const EMB_VID = 'M7lc1UVf-VE';   // 一般影片（不要用直播：直播錄影常常不給嵌入播放）
const embBody = () => `<iframe src="https://www.youtube.com/embed/${EMB_VID}?autoplay=1&mute=1&playsinline=1" allow="autoplay; encrypted-media; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>
  <iframe src="https://maps.google.com/maps?q=${encodeURIComponent('台北車站')}&z=15&output=embed"></iframe><div class="tb-embl">內嵌網頁版　按任何鍵離開</div>`;
function embClose() { if (!emb) return; if (emb.remove) emb.remove(); emb = null; call('immersive', false); ovDone('[data-arg^="分割・內嵌|"]'); }
window.onEmbedClosed = embClose;   // 外殼的內嵌視窗被按鍵關掉
kit.act('tb_embed', () => {
  if (emb) return;
  if (kit.has('embedShow')) {   // 車上：外殼另開一個有 https 來源的網頁（YouTube 才不會「錯誤 153」）
    emb = {}; call('immersive', true);
    call('embedShow', `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#000}body{display:grid;grid-template-columns:1fr 1fr}iframe{width:100%;height:100%;border:0}.tb-embl{position:fixed;left:50%;bottom:8px;transform:translateX(-50%);background:#000b;color:#fff;font:15px sans-serif;padding:4px 14px;border-radius:9px}</style></head><body>${embBody()}</body></html>`);
  } else { emb = ovOpen('tbEmb', embBody()); call('immersive', true); }
  window.onSplit('內嵌網頁版（左 YouTube、右 Google 地圖）已打開，請看能不能播、順不順');
});
kit.act('tb_split_adj', () => { if (!N) return preview(); splitQ = '分割・相鄰'; call('launchApp', 'youtube', 'adjacent'); });

// =====================================================================
// 🚗 車用畫面：左 YouTube、右 Google 地圖、下面功能列（外殼 CarUi.kt 排版；功能列的網頁在這裡做，可以熱更新）
// =====================================================================
Object.assign(kit.DEFAULTS, { car_boot: true, car_ratio: 50, car_yt: 'https://m.youtube.com/', car_map: 'https://maps.google.com/maps?q=%E5%8F%B0%E5%8C%97%E8%BB%8A%E7%AB%99&z=14&output=embed' });   // 地圖：完整版 Google 地圖網站會擋 App 內的網頁，用嵌入版
Object.assign(kit.DEFAULTS, { dev_mode: 'car' });
kit.SETTINGS.unshift({ sec: '裝置', k: 'dev_mode', label: '這台是', type: 'select', opts: [['car', '🚗 車機'], ['tablet', '📱 平板（中間模擬車機）']], help: '平板：螢幕正中間開一個跟車機一樣的 1280×480 畫面，其他地方全黑，在家就能測' });
kit.onCfg('dev_mode', v => {
  call('setDeviceMode', v);
  setTimeout(() => { kit.cfg.set('zoom', Math.max(100, Math.min(160, Math.round(innerWidth / 1000 * 10) * 10)), true); kit.fit(); }, 600);   // 畫面大小變了，介面大小重算
});
kit.SETTINGS.unshift({ sec: '🚗 車用畫面', k: 'car_boot', label: '打開 App 就直接進車用畫面', type: 'bool', help: '關掉＝先停在體檢首頁' });
kit.SETTINGS.unshift(...kit.SETTINGS.splice(kit.SETTINGS.findIndex(r => r.k === 'dev_mode'), 1));   // 「裝置」放設定最上面
const CAR_BAR = () => `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
html,body{margin:0;height:100%;background:#16181d;color:#e8eaed;font:600 22px system-ui,'Noto Sans TC',sans-serif;overflow:hidden}
body{display:flex;align-items:center;gap:8px;padding:0 10px;box-sizing:border-box}
button{font:inherit;color:inherit;background:#262a33;border:2px solid #3a3f4b;border-radius:12px;padding:6px 16px;height:78%;white-space:nowrap}
button:focus{outline:4px solid #ffd400;outline-offset:1px}button.on{background:#20c997;border-color:#20c997;color:#000}
button.go{border-color:#ffd400;animation:p 1s infinite alternate}@keyframes p{to{background:#5a4a00}}
#s{margin-left:auto;font-size:18px;color:#9aa0aa;text-align:right;line-height:1.15}#t{font-size:26px;color:#fff}
</style></head><body>
<button id="yt" onclick="CAR.act('yt','')">📺 YouTube</button><button id="mp" onclick="CAR.act('map','')">🗺 地圖</button>
<button id="ra" onclick="CAR.act('ratio','')">↔ 50:50</button><button onclick="CAR.act('mapsApp','')">🧭 導航 App</button>
<button onclick="CAR.act('ytBack','')">↩ 影片上一頁</button><button onclick="CAR.act('reload','')">⟳ 重載</button>
<button onclick="CAR.act('update','')">☁ 更新</button><button onclick="CAR.act('exit','')">🔧 體檢 App</button>
<div id="s"><div id="t"></div><div id="h">推旋鈕上／左＝YouTube、右＝地圖、返回＝回這排</div></div>
<script>
const B=[...document.querySelectorAll('button')];
function mv(d){const i=B.indexOf(document.activeElement);B[(i<0?0:i+d+B.length)%B.length].focus();}
document.addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();mv(1)}else if(e.key==='ArrowLeft'){e.preventDefault();mv(-1)}
 else if(e.key==='ArrowUp'){e.preventDefault();CAR.act('yt','')}});
window.onCar=s=>{yt.classList.toggle('on',s.focus==='yt');mp.classList.toggle('on',s.focus==='map');
 ra.textContent=s.ratioMode?'↔ 轉旋鈕調整 '+s.ratio+':'+(100-s.ratio)+'，按下完成':'↔ '+s.ratio+':'+(100-s.ratio);ra.classList.toggle('go',!!s.ratioMode);
 h.textContent=s.ratioMode?'順轉＝YouTube 變大，逆轉＝變小':s.focus==='bar'?'推旋鈕上／左＝YouTube、右＝地圖、返回＝回這排':'在'+(s.focus==='yt'?' YouTube':'地圖')+'裡：轉、推＝方向，按＝確定，返回＝回這排';
 if(s.focus==='bar'&&!B.includes(document.activeElement))B[0].focus();};
const clk=()=>{const d=new Date();t.textContent=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};clk();setInterval(clk,10000);
setInterval(()=>{if(!B.includes(document.activeElement)&&document.hasFocus())B[0].focus();},500);
onCar({focus:'bar',ratio:${+kit.cfg.get('car_ratio') || 50},ratioMode:false});B[0].focus();
</script></body></html>`;
function carOpen() {
  if (!kit.has('carOpen')) return preview();
  call('carOpen', CAR_BAR(), +kit.cfg.get('car_ratio') || 50, kit.cfg.get('car_yt') || '', kit.cfg.get('car_map') || '', 64);
  kit.log.w('🚗 打開車用畫面');
}
kit.act('car_open', carOpen);
window.onCarRatio = r => { kit.cfg.set('car_ratio', Math.max(20, Math.min(80, +r || 50))); kit.log.w('🚗 比例 ' + r + ':' + (100 - r)); };
window.onCarClosed = () => setTimeout(() => focusIn($('#page')), 100);
window.onCarAct = s => {
  const o = JSON.parse(s);
  if (o.name === 'mapsApp') call('launchApp', 'maps', 'full');
  else if (o.name === 'update') { call('carClose'); setTimeout(() => { const b = $('[data-act=tb_upd]'); if (b) b.click(); }, 300); }
};

// =====================================================================
// 說明、📡 遠端網頁
// =====================================================================
kit.HELP.unshift(['Tbox 體檢', '五項測試照首頁的順序做；測完按首頁「📦 存報告」或「📤 分享」，檔案在「下載/Tbox 體檢」，傳給 Claude。']);
kit.remote.api('tbox', async () => ({ ok: true, name: `report_${stamp()}.txt`, text: (G ? `🧭 引導測試進行中：第 ${G.i + 1} 步 ${STEPS[G.i]}\n\n` : '') + reportText() }));   // 遠端網頁看／下載報告
})();
