package com.androidkit.shell

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.speech.RecognizerIntent
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.WindowManager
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

/**
 * 只負責：把 Host 的 WebView 掛上來、選檔案、權限、分享進來的更新包、返回鍵。
 * 真正的畫面和邏輯都在 www（熱更新的那一包）。
 */
class MainActivity : AppCompatActivity() {
    private var pickTag = ""

    private val pickZipL = registerForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri == null) Host.js("onUpdInfo", "{\"ok\":false,\"cancel\":true}") else takeZip(uri, "file")
    }
    private val pickTextL = registerForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        val tag = pickTag
        if (uri == null) { Host.js("onPicked", JSONObject().put("tag", tag).put("ok", false).toString()); return@registerForActivityResult }
        Host.io.launch {
            val r = try {
                val name = DocumentFile.fromSingleUri(this@MainActivity, uri)?.name ?: ""
                val bytes = contentResolver.openInputStream(uri)!!.use { it.readBytes() }
                if (bytes.size > 20_000_000) throw Exception("檔案太大")
                JSONObject().put("tag", tag).put("ok", true).put("name", name).put("text", String(bytes, Charsets.UTF_8))
            } catch (e: Exception) { JSONObject().put("tag", tag).put("ok", false).put("msg", e.message ?: "") }
            Host.js("onPicked", r.toString())
        }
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
        val root = FrameLayout(this); root.setBackgroundColor(Color.parseColor("#16181d"))
        setContentView(root)
        Host.attach(this, root)
        incoming(intent)
    }

    override fun onResume() { super.onResume(); Host.js("onResume", "") }
    override fun onPause() { super.onPause(); Host.js("onPause", "") }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); incoming(i) }
    override fun onDestroy() { Host.detach(this); super.onDestroy() }    // WebView 不關，背景工作照跑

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
    fun pickText(tag: String, mime: String) { pickTag = tag; try { pickTextL.launch(mime.ifEmpty { "*/*" }) } catch (e: Exception) { KLog.err("選檔案", e) } }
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
    /** 🏠 封面用：最近使用畫面看不到內容、不能截圖 */
    fun secure(on: Boolean) { if (on) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    fun keepOn(on: Boolean) { if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }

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

    /** 每個按鍵都先送給畫面記錄；鎖定記錄中就不交給畫面 */
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        Tbox.onKey(e)
        if (Tbox.capturing()) { Tbox.bump(); return true }
        // 有些車機的旋鈕送「下一個／上一個」鍵：一樣當成旋轉
        val rot = when (e.keyCode) { KeyEvent.KEYCODE_NAVIGATE_NEXT -> "1"; KeyEvent.KEYCODE_NAVIGATE_PREVIOUS -> "-1"; else -> "" }
        if (rot.isNotEmpty()) { if (e.action == KeyEvent.ACTION_DOWN) Host.js("onRotate", rot); return true }
        return super.dispatchKeyEvent(e)
    }

    /** 旋鈕／滾輪：變成畫面的「焦點往前／往後」（onRotate），不讓網頁自己捲動 */
    override fun dispatchGenericMotionEvent(ev: MotionEvent): Boolean {
        Tbox.onMotion(ev, "generic")
        if (Tbox.capturing()) { Tbox.bump(); return true }
        if (ev.actionMasked == MotionEvent.ACTION_SCROLL) {
            val d = if (ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) -ev.getAxisValue(MotionEvent.AXIS_SCROLL)
                else -ev.getAxisValue(MotionEvent.AXIS_VSCROLL)
            if (d != 0f) { Host.js("onRotate", if (d > 0) "1" else "-1"); return true }
        }
        return super.dispatchGenericMotionEvent(ev)
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        Tbox.onMotion(ev, "touch")
        if (Tbox.capturing()) { Tbox.bump(); return true }
        return super.dispatchTouchEvent(ev)
    }
}
