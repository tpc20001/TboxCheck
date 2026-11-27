// 測試用的假外殼（check.py 在電腦的 Chrome 裡跑畫面時用）：模擬 window.KIT 的每個功能
(function () {
  const S = window.__mock = { logs: [], ready: '', remote: {}, keep: null, calls: [] };
  const LS = (k, v) => v === undefined ? localStorage.getItem('mock_' + k) : localStorage.setItem('mock_' + k, v);
  const cb = (fn, o) => setTimeout(() => window[fn] && window[fn](JSON.stringify(o)), 30);
  const impl = {
    shell: () => 1, uiVer: () => window.__mockVer || '', builtinVer: () => window.__mockVer || '', usingLive: () => false, prevVer: () => '',
    ready: v => { S.ready = v; }, takeNotice: () => '',
    env: () => JSON.stringify({ sdk: 34, notify: true, canInstall: true }),
    log: (k, m) => { S.logs.push(k + ' ' + m); if (k === 'err') console.error('KIT-ERR ' + m); },
    logList: () => JSON.stringify([{ name: 'app_log.txt', size: 100, time: Date.now() }]), logTail: () => S.logs.join('\n'),
    dataRead: n => LS('d_' + n) || '', dataWrite: (n, t) => { LS('d_' + n, t); return true; },
    perf: () => JSON.stringify({ cpu: 12, cores: 8, ramTotal: 8e9, ramFree: 3e9, appMem: 1e8, battery: 70, batTemp: 34, charging: true, thermal: 0, diskFree: 5e10, diskTotal: 1.28e11, net: { online: true, wifi: true } }),
    crashInfo: () => JSON.stringify({ recent: 0, pauseAll: false }), apps: () => '[]',
    keepAlive: (on, t, x) => { S.keep = { on, t, x }; },
    remoteStatus: () => JSON.stringify({ on: false, port: 8571, ips: [{ name: 'wlan0', ip: '192.168.1.5' }] }), remoteStart: () => 'OK',
    remoteReply: (id, j) => { S.remote[id] = JSON.parse(j); },
    http: (id, spec) => cb('onHttp', { id, ok: false, status: 404, body: '' }),
    updPendingInfo: () => '{"ok":false,"none":true}',
    wwwText: n => (window.__mockFiles || {})[n] || '',
    // Tbox 體檢
    tboxInfo: () => JSON.stringify({ display: { realW: 1280, realH: 480, maxW: 1280, maxH: 480, curW: 1280, curH: 480, curX: 0, curY: 0, dpi: 120, density: 0.75, swDp: 640, wDp: 1706, hDp: 640, refresh: 60, bars: '左 0　上 0　右 0　下 0' },
      system: { android: '13', sdk: 33, model: 'Carlinkit TBox', device: 'tbox', build: 'test', abi: 'arm64-v8a', soc: 'SM6225' },
      multi: { freeformFeature: true, enable_freeform_support: '1', force_resizable_activities: '1', pip: true, inMulti: false },
      inputs: [{ name: 'carplay-knob', virtual: false, src: '鍵盤+方向鍵(0x301)', vid: 0, pid: 0 }],
      audio: { micFeature: true, speech: true, inputs: ['內建麥克風 mic'] },
      known: [{ name: 'YouTube', pkg: 'com.google.android.youtube', ver: '19.0' }, { name: 'Google 地圖', pkg: 'com.google.android.apps.maps', ver: '' }],
      home: 'com.carlinkit.launcher', thermal: [{ name: 'cpu-1-0', c: 38.5 }, { name: 'rf-pa1-therm-usr', c: 81.5 }], apps: [{ pkg: 'com.google.android.youtube', name: 'YouTube' }] }),
    carOpen: (bar, r) => { S.car = bar; S.carR = r; }, carActive: () => false, shareText: () => true, saveDownload: (n, t) => { (S.saved = S.saved || []).push({ n, t }); return 'Download/Tbox/' + n; },
    micPerm: () => true, tboxTemps: () => JSON.stringify([{ name: 'cpu-1-0', c: 38.5 }, { name: 'rf-pa1-therm-usr', c: 81.5 }]),
  };
  window.KIT = new Proxy(impl, { get: (t, k) => (S.calls.push(k), t[k] || (() => null)) });
})();
