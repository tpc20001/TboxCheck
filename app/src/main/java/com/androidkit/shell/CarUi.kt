package com.androidkit.shell

import android.graphics.Color
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout

/**
 * 🚗 車用畫面：左 YouTube（m.youtube.com）、右 Google 地圖（網頁版）、下面一條功能列。
 * 三個都是外殼開的 WebView（https 網址，YouTube 才能播），蓋在體檢 App 上面。
 * 功能列的內容（按鈕、樣式）由畫面 app.js 給，可以熱更新；這裡只管排版、焦點、旋鈕。
 *
 * 旋鈕：功能列上 → 轉＝換按鈕、按＝執行（功能列自己的網頁處理）。
 *       進到 YouTube／地圖 → 轉、推都變成方向鍵送給那個網頁；返回＝回功能列。
 *       調比例 → 轉＝左右 1%，按或返回＝完成（結果回 onCarRatio 給畫面記住）。
 */
object CarUi {
    private var root: LinearLayout? = null
    private var row: LinearLayout? = null
    private var yt: WebView? = null
    private var map: WebView? = null
    private var bar: WebView? = null
    private var ytBox: FrameLayout? = null
    private var mapBox: FrameLayout? = null
    private var ratio = 50          // 左邊（YouTube）佔幾 %
    private var ratioMode = false
    private const val ON = 0xFF20C997.toInt()     // 選到的那一邊：綠框
    private const val OFF = 0xFF000000.toInt()

    val active: Boolean get() = root != null

    private fun web(a: MainActivity, focusHighlight: Boolean): WebView {
        val w = WebView(a)
        w.settings.javaScriptEnabled = true
        w.settings.domStorageEnabled = true
        w.settings.mediaPlaybackRequiresUserGesture = false
        w.setDefaultFocusHighlightEnabled(focusHighlight)
        w.webViewClient = WebViewClient()       // 連結都在自己裡面開，不跳出去
        w.setBackgroundColor(Color.BLACK)
        // 拿掉「; wv」：Google 地圖／YouTube 看到 WebView 會擋或叫你開 App
        w.settings.userAgentString = (w.settings.userAgentString ?: "").replace("; wv", "")
        return w
    }

    private fun box(a: MainActivity, w: WebView): FrameLayout {
        val f = FrameLayout(a)
        val p = (3 * a.resources.displayMetrics.density).toInt().coerceAtLeast(2)
        f.setPadding(p, p, p, p)
        f.setBackgroundColor(OFF)
        f.addView(w, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        return f
    }

    /** 打開：barHtml＝功能列的網頁；r＝左邊比例（20–80）；ytUrl／mapUrl 空字串用預設 */
    fun open(a: MainActivity, barHtml: String, r: Int, ytUrl: String, mapUrl: String, barDp: Int) {
        close(a, false)
        ratio = r.coerceIn(20, 80)
        val d = a.resources.displayMetrics.density
        val lr = LinearLayout(a); lr.orientation = LinearLayout.VERTICAL; lr.setBackgroundColor(Color.BLACK)
        val rw = LinearLayout(a); rw.orientation = LinearLayout.HORIZONTAL
        val y = web(a, false); val m = web(a, false); val b = web(a, false)
        y.loadUrl(ytUrl.ifBlank { "https://m.youtube.com/" })
        m.loadUrl(mapUrl.ifBlank { "https://maps.google.com/maps?q=Taipei&z=14&output=embed" })   // 完整版地圖網站會擋 App 內網頁，用嵌入版
        b.addJavascriptInterface(BarApi(), "CAR")
        b.loadDataWithBaseURL("https://" + a.packageName + "/car/", barHtml, "text/html", "utf-8", null)
        val yb = box(a, y); val mb = box(a, m)
        rw.addView(yb, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, ratio.toFloat()))
        rw.addView(mb, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, (100 - ratio).toFloat()))
        lr.addView(rw, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        lr.addView(b, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, (barDp.coerceIn(30, 120) * d).toInt()))
        y.setOnFocusChangeListener { _, f -> yb.setBackgroundColor(if (f) ON else OFF); state() }
        m.setOnFocusChangeListener { _, f -> mb.setBackgroundColor(if (f) ON else OFF); state() }
        a.stage.addView(lr, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        root = lr; row = rw; yt = y; map = m; bar = b; ytBox = yb; mapBox = mb
        ratioMode = false
        b.requestFocus()
        KLog.w("🚗 車用畫面打開（比例 $ratio:${100 - ratio}）")
    }

    fun close(a: MainActivity, notify: Boolean) {
        val r = root ?: return
        root = null
        try {
            (r.parent as? ViewGroup)?.removeView(r)
            listOf(yt, map, bar).forEach { it?.destroy() }
        } catch (_: Exception) {}
        yt = null; map = null; bar = null; row = null; ytBox = null; mapBox = null; ratioMode = false
        if (notify) Host.js("onCarClosed", "")
    }

    private fun focused(): String = when {
        yt?.hasFocus() == true -> "yt"
        map?.hasFocus() == true -> "map"
        else -> "bar"
    }

    /** 告訴功能列目前狀態：哪一邊選到、比例、是不是在調比例 */
    private fun state() {
        val b = bar ?: return
        b.evaluateJavascript("window.onCar&&onCar({focus:'${focused()}',ratio:$ratio,ratioMode:$ratioMode})", null)
    }

    private fun setRatio(r: Int) {
        ratio = r.coerceIn(20, 80)
        val yb = ytBox ?: return; val mb = mapBox ?: return
        yb.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, ratio.toFloat())
        mb.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, (100 - ratio).toFloat())
        row?.requestLayout()
        state()
    }

    private fun key(w: View?, code: Int) {
        w ?: return
        w.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        w.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
    }

    private fun pane(): WebView? = when (focused()) { "yt" -> yt; "map" -> map; else -> null }

    /** 按鍵：回傳 true＝處理掉了；false＝照平常交給有焦點的網頁 */
    fun onKey(a: MainActivity, e: KeyEvent): Boolean {
        val down = e.action == KeyEvent.ACTION_DOWN
        val c = e.keyCode
        if (ratioMode) {
            if (down) when (c) {
                KeyEvent.KEYCODE_DPAD_RIGHT -> setRatio(ratio + 1)
                KeyEvent.KEYCODE_DPAD_LEFT -> setRatio(ratio - 1)
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_BUTTON_1, KeyEvent.KEYCODE_BACK -> {
                    if (e.repeatCount == 0) { ratioMode = false; Host.js("onCarRatio", ratio.toString()); state() }
                }
            }
            return true
        }
        if (c == KeyEvent.KEYCODE_BACK) {
            if (down && e.repeatCount == 0) {
                val p = pane()
                if (p != null) { bar?.requestFocus(); state() }       // 在 YouTube／地圖裡：回功能列
                else close(a, true)                                     // 在功能列：離開車用畫面
            }
            return true
        }
        // 旋鈕按下（BUTTON_1）：在網頁裡當成「確定」
        if (c == KeyEvent.KEYCODE_BUTTON_1 && pane() != null) { if (down && e.repeatCount == 0) key(pane(), KeyEvent.KEYCODE_DPAD_CENTER); return true }
        return false
    }

    /** 推旋鈕（搖桿）：在功能列上＝上→YouTube、右→地圖；在網頁裡＝方向鍵 */
    fun onPush(dir: String) {
        if (ratioMode) { if (dir == "Right") setRatio(ratio + 1) else if (dir == "Left") setRatio(ratio - 1); return }
        val p = pane()
        if (p == null) {
            when (dir) { "Up", "Left" -> yt?.requestFocus(); "Right" -> map?.requestFocus() }
            state(); return
        }
        key(p, when (dir) { "Up" -> KeyEvent.KEYCODE_DPAD_UP; "Down" -> KeyEvent.KEYCODE_DPAD_DOWN; "Left" -> KeyEvent.KEYCODE_DPAD_LEFT; else -> KeyEvent.KEYCODE_DPAD_RIGHT })
    }

    /** 旋鈕轉（滾輪型的盒子）：在網頁裡＝左右鍵 */
    fun onRotate(d: Int) {
        if (ratioMode) { setRatio(ratio + d); return }
        val p = pane() ?: return
        key(p, if (d > 0) KeyEvent.KEYCODE_DPAD_RIGHT else KeyEvent.KEYCODE_DPAD_LEFT)
    }

    /** 功能列網頁叫的：window.CAR.act('yt'|'map'|'ratio'|'exit'|'reload'|'url', arg) */
    class BarApi {
        @JavascriptInterface fun act(name: String, arg: String) {
            Host.main.post {
                val a = Host.act ?: return@post
                try {
                    when (name) {
                        "yt" -> yt?.requestFocus()
                        "map" -> map?.requestFocus()
                        "ratio" -> ratioMode = true
                        "setRatio" -> { setRatio(arg.toIntOrNull() ?: ratio); Host.js("onCarRatio", ratio.toString()) }
                        "reload" -> { yt?.reload(); map?.reload() }
                        "ytUrl" -> yt?.loadUrl(arg)
                        "mapUrl" -> map?.loadUrl(arg)
                        "ytBack" -> if (yt?.canGoBack() == true) yt?.goBack()
                        "exit" -> close(a, true)
                        else -> Host.js("onCarAct", org.json.JSONObject().put("name", name).put("arg", arg).toString())   // 其他交給體檢 App 的畫面（開 App、回桌面…）
                    }
                    state()
                } catch (e: Exception) { KLog.err("車用畫面 $name", e) }
            }
        }
    }
}
