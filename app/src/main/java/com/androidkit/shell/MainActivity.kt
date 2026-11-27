package com.androidkit.shell

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.speech.RecognizerIntent
import android.view.Gravity
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.documentfile.provider.DocumentFile
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * 只負責：把 Host 的 WebView 掛上來、選檔案、權限、分享進來的更新包、返回鍵。
 * 真正的畫面和邏輯都在 www（熱更新的那一包）。
 */
private const val CAR_W = 1280f       // 車機實測：1280×480、120 dpi（density 0.75）
private const val CAR_H = 480f
private const val CAR_DENSITY = 0.75f

/** 虛擬旋鈕的畫面（平板模式才有）：左右是轉、中間大圓是按下、圓周上是推上下左右 */
private const val PAD_HTML = """<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><style>
html,body{margin:0;height:100%;background:#000;color:#ddd;font-family:system-ui,sans-serif;user-select:none;-webkit-user-select:none;touch-action:none}
body{display:flex;align-items:center;justify-content:center;gap:5vw}
button{font:inherit;color:#eee;background:#22262e;border:2px solid #3a3f4b;border-radius:50%;display:grid;place-items:center;-webkit-tap-highlight-color:transparent}
button:active,button.on{background:#20c997;color:#000;border-color:#20c997}
.rot{width:min(40vh,15vw);height:min(40vh,15vw);font-size:min(14vh,5.5vw);line-height:1}
.rot small{display:block;font-size:min(6vh,1.8vw);margin-top:.3em}
#knob{position:relative;width:min(80vh,40vw);height:min(80vh,40vw)}
#knob .d{position:absolute;width:30%;height:30%;font-size:min(7vh,4vw);border-radius:22%}
#u{left:35%;top:0}#dn{left:35%;bottom:0}#l{left:0;top:35%}#r{right:0;top:35%}
#ok{position:absolute;left:30%;top:30%;width:40%;height:40%;font-size:min(5vh,3vw);background:#2c313b;box-shadow:0 0 0 6px #111,0 0 0 9px #3a3f4b}
#bk{width:min(60vh,22vw);height:min(22vh,8vw);font-size:min(8vh,2.6vw);border-radius:999px;white-space:nowrap}
.col{display:flex;flex-direction:column;align-items:center;gap:4vh}.t{font-size:min(5vh,1.6vw);color:#888}
</style></head><body>
<div class="col"><button class="rot" data-k="ccw" data-rep="1">⟲<small>逆轉</small></button></div>
<div id="knob"><button class="d" id="u" data-k="Up">▲</button><button class="d" id="l" data-k="Left">◀</button><button class="d" id="r" data-k="Right">▶</button><button class="d" id="dn" data-k="Down">▼</button><button id="ok" data-k="ok">按下</button></div>
<div class="col"><button class="rot" data-k="cw" data-rep="1">⟳<small>順轉</small></button><button id="bk" data-k="back">↩ 返回</button><div class="t">虛擬旋鈕（跟 CX-60 一樣）</div></div>
<script>
let t=0;const stop=()=>{clearInterval(t);t=0;document.querySelectorAll('.on').forEach(b=>b.classList.remove('on'));};
document.querySelectorAll('button').forEach(b=>{
 b.addEventListener('pointerdown',e=>{e.preventDefault();stop();b.classList.add('on');PAD.key(b.dataset.k);if(b.dataset.rep)t=setInterval(()=>PAD.key(b.dataset.k),180);});
 ['pointerup','pointerleave','pointercancel'].forEach(n=>b.addEventListener(n,stop));});
</script></body></html>"""

class MainActivity : AppCompatActivity() {
    private val pickZipL = registerForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri == null) Host.js("onUpdInfo", "{\"ok\":false,\"cancel\":true}") else takeZip(uri, "file")
    }
    private val notifPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { Host.js("onResume", "") }
    private val micPermL = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> Host.js("onMicPerm", ok.toString()) }
    private val speechUiL = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val list = r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) ?: arrayListOf<String>()
        Host.js("onSpeech", JSONObject().put("type", "result").put("ui", true).put("code", r.resultCode).put("list", JSONArray(list)).toString())
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        bars("#16181d", false)
        val root = FrameLayout(this); root.setBackgroundColor(Color.BLACK)
        setContentView(root)
        stage = FrameLayout(this); stage.setBackgroundColor(Color.parseColor("#16181d"))
        root.addView(stage, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        stageRoot = root
        applyStage()
        root.post { applyStage() }   // 量到可用的畫面大小後再排一次（扣掉系統列）
        // 轉橫／直、分割視窗大小變了：重排（不然上面的車機畫面會被下面的虛擬旋鈕蓋住）
        root.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob -> if (r - l != or - ol || b - t != ob - ot) root.post { applyStage() } }
        Host.attach(this, stage)
        incoming(intent)
    }

    override fun onResume() { super.onResume(); Host.js("onResume", "") }
    override fun onPause() { super.onPause(); Host.js("onPause", "") }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); incoming(i) }
    override fun onDestroy() { closeEmbed(false); CarUi.close(this, false); Host.detach(this); super.onDestroy() }    // WebView 不關，背景工作照跑

    @Deprecated("畫面先決定要不要處理返回鍵（關掉彈出視窗、回上一頁）")
    override fun onBackPressed() { Host.back { used -> if (!used) moveTaskToBack(true) } }

    /** 分享／開啟進來的東西：zip＝更新包，文字＝給畫面 onShare */
    private fun incoming(i: Intent?) {
        if (i == null) return
        val uri: Uri? = when (i.action) {
            Intent.ACTION_VIEW -> i.data
            Intent.ACTION_SEND -> if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM)
            else -> null
        }
        if (uri != null) { takeZip(uri, "share"); return }
        if (i.action == Intent.ACTION_SEND) i.getStringExtra(Intent.EXTRA_TEXT)?.let { Host.jsLater("onShare", it) }
    }

    private fun takeZip(uri: Uri, from: String) {
        Host.io.launch {
            val r = try {
                val f = Host.pendingZip(); f.parentFile?.mkdirs()
                contentResolver.openInputStream(uri)!!.use { i -> f.outputStream().use { i.copyTo(it) } }
                KLog.upd("收到更新包（$from）：${DocumentFile.fromSingleUri(this@MainActivity, uri)?.name ?: uri.lastPathSegment}")
                JSONObject(Host.inspect(f)).put("from", from)
            } catch (e: Exception) { JSONObject().put("ok", false).put("problems", org.json.JSONArray().put("讀不到檔案：" + (e.message ?: ""))).put("from", from) }
            Host.jsLater("onUpdInfo", r.toString())
        }
    }

    // ---------- 給 Bridge 叫的（一定在主執行緒）
    fun pickZip() { try { pickZipL.launch("*/*") } catch (e: Exception) { KLog.err("選更新包", e) } }
    fun askNotify() {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
    fun bars(hex: String, light: Boolean) {
        try {
            val c = Color.parseColor(hex)
            @Suppress("DEPRECATION") run { window.statusBarColor = c; window.navigationBarColor = c }
            val ctl = WindowInsetsControllerCompat(window, window.decorView)
            ctl.isAppearanceLightStatusBars = light; ctl.isAppearanceLightNavigationBars = light
        } catch (_: Exception) {}
    }

    // ---------- Tbox 體檢
    fun askMic() { try { micPermL.launch(Manifest.permission.RECORD_AUDIO) } catch (e: Exception) { KLog.err("要麥克風權限", e) } }
    fun speechUi(lang: String) {
        try { speechUiL.launch(Tbox.speechIntent(lang)) }
        catch (e: Exception) { Host.js("onSpeech", JSONObject().put("type", "error").put("msg", "找不到 Google 語音介面").toString()) }
    }
    /** 全螢幕：藏起系統列（裁切測試用） */
    fun immersive(on: Boolean) {
        try {
            val ctl = WindowInsetsControllerCompat(window, window.decorView)
            if (on) {
                ctl.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                ctl.hide(WindowInsetsCompat.Type.systemBars())
            } else ctl.show(WindowInsetsCompat.Type.systemBars())
        } catch (_: Exception) {}
    }

    // ---------- 車機／平板：平板模式在螢幕正中間模擬車機（1280×480、120 dpi），其他地方全黑
    /** 所有畫面（體檢 App、車用畫面、內嵌網頁）都放在這裡面 */
    lateinit var stage: FrameLayout
    private var stageRoot: FrameLayout? = null
    /** 沒選過：螢幕比車機大很多（例如平板 3000×1900）就當平板 */
    fun deviceMode(): String {
        val m = App.prefs().getString("device_mode", "") ?: ""
        if (m.isNotEmpty()) return m
        val dm = resources.displayMetrics
        return if (maxOf(dm.widthPixels, dm.heightPixels) >= 1800) "tablet" else "car"
    }
    fun applyStage() {
        val tablet = deviceMode() == "tablet"
        val dm = resources.displayMetrics
        val root = stageRoot
        if (tablet && dm.density > 0f && root != null) {
            // 先照車機的 dp 大小排版（網頁看到的寬高跟車機一樣），再等比放大；上面放車機畫面、下面留給「虛擬旋鈕」
            val w = (CAR_W / CAR_DENSITY * dm.density).roundToInt(); val h = (CAR_H / CAR_DENSITY * dm.density).roundToInt()
            val pw = root.width.takeIf { it > 0 } ?: dm.widthPixels
            val ph = root.height.takeIf { it > 0 } ?: dm.heightPixels
            val padMin = 130 * dm.density                       // 虛擬旋鈕最少留這麼高（橫放時可以很小）
            val k = minOf(pw / w.toFloat(), (ph - padMin).coerceAtLeast(ph * 0.5f) / h)
            stage.layoutParams = FrameLayout.LayoutParams(w, h, Gravity.TOP or Gravity.CENTER_HORIZONTAL)
            stage.pivotX = w / 2f; stage.pivotY = 0f
            stage.scaleX = k; stage.scaleY = k
            val padH = (ph - h * k).roundToInt().coerceAtLeast(1)
            val pad = padView ?: makePad().also { padView = it; root.addView(it) }
            pad.layoutParams = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, padH, Gravity.BOTTOM)
        } else {
            stage.layoutParams = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
            stage.scaleX = 1f; stage.scaleY = 1f
            padView?.let { v -> padView = null; root?.removeView(v); v.destroy() }
        }
    }

    // ---------- 平板用的「虛擬旋鈕」：送出跟 CX-60 中控旋鈕一模一樣的訊號
    //   順轉＝方向鍵右、逆轉＝方向鍵左、按下＝確定、推上下左右＝搖桿（push）、返回＝返回鍵
    private var padView: WebView? = null
    private fun makePad(): WebView {
        val w = WebView(this)
        w.settings.javaScriptEnabled = true
        w.setBackgroundColor(Color.BLACK)
        w.setDefaultFocusHighlightEnabled(false)
        w.isFocusable = false; w.isFocusableInTouchMode = false     // 按它不能把焦點從車機畫面搶走
        w.addJavascriptInterface(PadApi(), "PAD")
        w.loadDataWithBaseURL("https://" + packageName + "/pad/", PAD_HTML, "text/html", "utf-8", null)
        return w
    }
    private fun sendKey(code: Int) {
        dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }
    inner class PadApi {
        @JavascriptInterface fun key(name: String) {
            Host.main.post {
                when (name) {
                    "cw" -> sendKey(KeyEvent.KEYCODE_DPAD_RIGHT)
                    "ccw" -> sendKey(KeyEvent.KEYCODE_DPAD_LEFT)
                    "ok" -> sendKey(KeyEvent.KEYCODE_DPAD_CENTER)
                    "back" -> sendKey(KeyEvent.KEYCODE_BACK)
                    "Up", "Down", "Left", "Right" -> push(name)
                }
            }
        }
    }

    fun setDeviceMode(mode: String) {
        val m = if (mode == "tablet") "tablet" else "car"
        val same = deviceMode() == m
        App.prefs().edit().putString("device_mode", m).apply()
        if (same) return
        applyStage()
        KLog.w("裝置模式：" + if (m == "tablet") "平板（中間模擬車機 1280×480）" else "車機")
    }

    // ---------- ⑤ 內嵌網頁：另開一個 WebView，網址用 https://套件名稱/（YouTube 內嵌要有來源，不然會「錯誤 153」）
    private var embedView: WebView? = null
    fun embed(html: String) {
        closeEmbed(false)
        val w = WebView(this)
        w.settings.javaScriptEnabled = true
        w.settings.domStorageEnabled = true
        w.settings.mediaPlaybackRequiresUserGesture = false
        w.setDefaultFocusHighlightEnabled(false)
        w.webViewClient = WebViewClient()
        w.setBackgroundColor(Color.BLACK)
        w.loadDataWithBaseURL("https://" + packageName + "/", html, "text/html", "utf-8", null)
        stage.addView(w, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        embedView = w
    }
    fun closeEmbed(notify: Boolean) {
        val w = embedView ?: return
        embedView = null
        try { (w.parent as? ViewGroup)?.removeView(w); w.destroy() } catch (_: Exception) {}
        if (notify) Host.js("onEmbedClosed", "")
    }

    /** 每個按鍵都先送給畫面記錄；鎖定記錄中就不交給畫面 */
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        Tbox.onKey(e)
        if (embedView != null) { if (e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) closeEmbed(true); return true }   // 內嵌網頁開著：任何鍵＝關掉
        if (CarUi.active) return CarUi.onKey(this, e) || super.dispatchKeyEvent(e)   // 🚗 車用畫面開著：它先處理
        if (Tbox.capturing()) { Tbox.bump(); return true }
        // 有些車機的旋鈕送「下一個／上一個」鍵：一樣當成旋轉
        val rot = when (e.keyCode) { KeyEvent.KEYCODE_NAVIGATE_NEXT -> "1"; KeyEvent.KEYCODE_NAVIGATE_PREVIOUS -> "-1"; else -> "" }
        if (rot.isNotEmpty()) { if (e.action == KeyEvent.ACTION_DOWN) Host.js("onRotate", rot); return true }
        return super.dispatchKeyEvent(e)
    }

    /** 旋鈕／滾輪：變成畫面的「焦點往前／往後」（onRotate），不讓網頁自己捲動 */
    private var hatX = 0
    private var hatY = 0
    /** 推旋鈕：車用畫面開著就給它，不然給體檢畫面 */
    fun push(dir: String) { if (CarUi.active) CarUi.onPush(dir) else Host.js("onPush", dir) }

    override fun dispatchGenericMotionEvent(ev: MotionEvent): Boolean {
        Tbox.onMotion(ev, "generic")
        // 旋鈕「推」：這台盒子送的是搖桿方向（x／y＝±1），不是方向鍵 → onPush("Up"/"Down"/"Left"/"Right")
        if (ev.isFromSource(InputDevice.SOURCE_JOYSTICK) && ev.actionMasked == MotionEvent.ACTION_MOVE) {
            val hx = ev.getAxisValue(MotionEvent.AXIS_HAT_X); val hy = ev.getAxisValue(MotionEvent.AXIS_HAT_Y)
            val x = (if (hx != 0f) hx else ev.getAxisValue(MotionEvent.AXIS_X)).roundToInt().coerceIn(-1, 1)
            val y = (if (hy != 0f) hy else ev.getAxisValue(MotionEvent.AXIS_Y)).roundToInt().coerceIn(-1, 1)
            if ((x != hatX || y != hatY) && embedView == null) {   // 車用畫面開著就交給它
                val dir = when { y < 0 -> "Up"; y > 0 -> "Down"; x < 0 -> "Left"; x > 0 -> "Right"; else -> "" }
                if (dir.isNotEmpty()) push(dir)
            }
            hatX = x; hatY = y
            if (Tbox.capturing()) Tbox.bump()
            return true
        }
        if (embedView != null) return super.dispatchGenericMotionEvent(ev)
        if (Tbox.capturing()) { Tbox.bump(); return true }
        if (ev.actionMasked == MotionEvent.ACTION_SCROLL) {
            val d = if (ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) -ev.getAxisValue(MotionEvent.AXIS_SCROLL)
                else -ev.getAxisValue(MotionEvent.AXIS_VSCROLL)
            if (d != 0f) { if (CarUi.active) CarUi.onRotate(if (d > 0) 1 else -1) else Host.js("onRotate", if (d > 0) "1" else "-1"); return true }
        }
        return super.dispatchGenericMotionEvent(ev)
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        Tbox.onMotion(ev, "touch")
        if (Tbox.capturing()) { Tbox.bump(); return true }
        return super.dispatchTouchEvent(ev)
    }
}
