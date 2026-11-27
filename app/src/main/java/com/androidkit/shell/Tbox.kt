package com.androidkit.shell

import android.annotation.SuppressLint
import android.app.ActivityOptions
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Rect
import android.hardware.input.InputManager
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.DisplayMetrics
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.WindowInsets
import android.view.WindowManager
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Tbox 體檢專用的原生功能（Bridge.kt 只是轉接）。
 * - 每個按鍵、旋鈕、游標、觸控事件 → 畫面 window.onKeyRaw(JSON)
 * - 旋鈕／滾輪 → 畫面 window.onRotate("1" 或 "-1")（MainActivity 送）
 * - 鎖定記錄：一段時間內按鍵只記錄、不交給畫面
 * - 系統資訊、語音辨識、收音音量、開 App（自由視窗／相鄰分割）、回原廠桌面
 */
object Tbox {
    private val c: Context get() = App.ctx

    // ---------- 鎖定記錄（停手 idle 毫秒自動解除，最長 max 毫秒）
    @Volatile private var capStart = 0L
    @Volatile private var capEnd = 0L
    @Volatile private var capIdle = 10_000L
    @Volatile private var capMax = 30_000L
    private var lastMove = 0L

    fun capture(idleMs: Long, maxMs: Long) {
        val n = SystemClock.uptimeMillis()
        capIdle = idleMs.coerceIn(1_000L, 60_000L)
        capMax = maxMs.coerceIn(capIdle, 120_000L)
        capStart = n
        capEnd = n + capIdle
        KLog.w("按鍵測試：開始鎖定記錄")
    }
    fun stopCapture() { capEnd = 0L }
    fun capturing() = SystemClock.uptimeMillis() < capEnd
    fun bump() { val n = SystemClock.uptimeMillis(); capEnd = min(n + capIdle, capStart + capMax) }
    fun captureLeft(): Long = max(0L, capEnd - SystemClock.uptimeMillis())

    // ---------- 輸入事件 → 畫面（絕對不能讓輸入流程出錯，所以全部包 try）
    fun onKey(e: KeyEvent) {
        try {
            val act = when (e.action) { KeyEvent.ACTION_DOWN -> "down"; KeyEvent.ACTION_UP -> "up"; else -> "multi" }
            val o = JSONObject()
                .put("kind", "key").put("t", System.currentTimeMillis()).put("action", act)
                .put("code", e.keyCode).put("name", KeyEvent.keyCodeToString(e.keyCode))
                .put("scan", e.scanCode).put("rep", e.repeatCount).put("long", e.isLongPress)
                .put("src", sources(e.source)).put("dev", e.device?.name ?: "?(${e.deviceId})")
                .put("captured", capturing())
            Host.js("onKeyRaw", o.toString())
        } catch (_: Exception) {}
    }

    fun onMotion(ev: MotionEvent, from: String) {
        try {
            val a = ev.actionMasked
            if (a == MotionEvent.ACTION_HOVER_MOVE || a == MotionEvent.ACTION_MOVE) {
                val n = SystemClock.uptimeMillis()
                if (n - lastMove < 1000) return          // 移動事件太多，每秒只送一筆
                lastMove = n
            }
            val kind = when {
                ev.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER) -> "rotary"
                from == "touch" && !ev.isFromSource(InputDevice.SOURCE_MOUSE) -> "touch"
                else -> "cursor"
            }
            val o = JSONObject()
                .put("kind", kind).put("t", System.currentTimeMillis()).put("action", MotionEvent.actionToString(a))
                .put("x", ev.x.toInt()).put("y", ev.y.toInt())
                .put("scroll", num(ev.getAxisValue(MotionEvent.AXIS_SCROLL)))
                .put("vscroll", num(ev.getAxisValue(MotionEvent.AXIS_VSCROLL)))
                .put("hscroll", num(ev.getAxisValue(MotionEvent.AXIS_HSCROLL)))
                .put("btn", ev.buttonState)
                .put("src", sources(ev.source)).put("dev", ev.device?.name ?: "?(${ev.deviceId})")
                .put("captured", capturing())
            Host.js("onKeyRaw", o.toString())
        } catch (_: Exception) {}
    }

    private fun num(f: Float): Double = if (f.isNaN() || f.isInfinite()) 0.0 else f.toDouble()

    private val SRC = listOf(
        InputDevice.SOURCE_KEYBOARD to "鍵盤", InputDevice.SOURCE_DPAD to "方向鍵", InputDevice.SOURCE_GAMEPAD to "手把",
        InputDevice.SOURCE_TOUCHSCREEN to "觸控", InputDevice.SOURCE_MOUSE to "滑鼠", InputDevice.SOURCE_MOUSE_RELATIVE to "相對滑鼠",
        InputDevice.SOURCE_TOUCHPAD to "觸控板", InputDevice.SOURCE_TRACKBALL to "軌跡球", InputDevice.SOURCE_STYLUS to "觸控筆",
        InputDevice.SOURCE_JOYSTICK to "搖桿", InputDevice.SOURCE_ROTARY_ENCODER to "旋鈕", InputDevice.SOURCE_HDMI to "HDMI",
        InputDevice.SOURCE_TOUCH_NAVIGATION to "觸控導航",
    )

    fun sources(s: Int): String {
        val n = SRC.filter { (s and it.first) == it.first }.joinToString("+") { it.second }
        return n.ifEmpty { "無" } + "(0x" + Integer.toHexString(s) + ")"
    }

    // ---------- 系統資訊
    private val KNOWN = listOf(
        "YouTube" to "com.google.android.youtube",
        "YouTube TV 版" to "com.google.android.youtube.tv",
        "YouTube Music" to "com.google.android.apps.youtube.music",
        "Google 地圖" to "com.google.android.apps.maps",
        "Google（語音助理）" to "com.google.android.googlequicksearchbox",
        "Play 商店" to "com.android.vending",
    )

    private fun ver(pkg: String): String? = try {
        c.packageManager.getPackageInfo(pkg, 0).versionName ?: "有"
    } catch (_: Exception) { null }

    private fun global(key: String): String = try { Settings.Global.getString(c.contentResolver, key) ?: "未設定" } catch (_: Exception) { "讀不到" }

    @Suppress("DEPRECATION")
    fun info(): String {
        val o = JSONObject()
        val a = Host.act
        val ctx: Context = a ?: c
        val d = JSONObject()
        try {
            val wm = ctx.getSystemService(WindowManager::class.java)
            val real = DisplayMetrics()
            val disp = a?.display ?: wm.defaultDisplay
            disp.getRealMetrics(real)
            d.put("realW", real.widthPixels).put("realH", real.heightPixels).put("refresh", num(disp.refreshRate))
            val mb = wm.maximumWindowMetrics.bounds
            d.put("maxW", mb.width()).put("maxH", mb.height())
            val cb = wm.currentWindowMetrics.bounds
            d.put("curW", cb.width()).put("curH", cb.height()).put("curX", cb.left).put("curY", cb.top)
            val dm = ctx.resources.displayMetrics
            val cfg = ctx.resources.configuration
            d.put("dpi", dm.densityDpi).put("density", num(dm.density)).put("fontScale", num(cfg.fontScale))
            d.put("swDp", cfg.smallestScreenWidthDp).put("wDp", cfg.screenWidthDp).put("hDp", cfg.screenHeightDp)
            a?.window?.decorView?.rootWindowInsets?.let {
                val s = it.getInsets(WindowInsets.Type.systemBars())
                d.put("bars", "左 ${s.left}　上 ${s.top}　右 ${s.right}　下 ${s.bottom}")
            }
        } catch (e: Exception) { d.put("err", e.message ?: e.javaClass.simpleName) }
        o.put("display", d)

        o.put("system", JSONObject()
            .put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT)
            .put("model", "${Build.MANUFACTURER} ${Build.MODEL}").put("device", Build.DEVICE).put("build", Build.DISPLAY)
            .put("abi", Build.SUPPORTED_ABIS.joinToString()).put("soc", if (Build.VERSION.SDK_INT >= 31) Build.SOC_MODEL else "?"))

        val pm = c.packageManager
        o.put("multi", JSONObject()
            .put("freeformFeature", pm.hasSystemFeature(PackageManager.FEATURE_FREEFORM_WINDOW_MANAGEMENT))
            .put("enable_freeform_support", global("enable_freeform_support"))
            .put("force_resizable_activities", global("force_resizable_activities"))
            .put("pip", pm.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE))
            .put("inMulti", a?.isInMultiWindowMode == true))

        val inputs = JSONArray()
        try {
            val im = c.getSystemService(InputManager::class.java)
            for (id in im.inputDeviceIds) {
                val dv = InputDevice.getDevice(id) ?: continue
                inputs.put(JSONObject().put("name", dv.name).put("virtual", dv.isVirtual).put("src", sources(dv.sources))
                    .put("vid", dv.vendorId).put("pid", dv.productId))
            }
        } catch (_: Exception) {}
        o.put("inputs", inputs)

        val mics = JSONArray()
        try {
            val am = c.getSystemService(AudioManager::class.java)
            for (x in am.getDevices(AudioManager.GET_DEVICES_INPUTS)) mics.put(audioName(x))
        } catch (_: Exception) {}
        o.put("audio", JSONObject()
            .put("micFeature", pm.hasSystemFeature(PackageManager.FEATURE_MICROPHONE))
            .put("speech", try { SpeechRecognizer.isRecognitionAvailable(c) } catch (_: Exception) { false })
            .put("inputs", mics))

        val known = JSONArray()
        for ((name, pkg) in KNOWN) known.put(JSONObject().put("name", name).put("pkg", pkg).put("ver", ver(pkg) ?: ""))
        o.put("known", known)
        o.put("home", try {
            pm.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName ?: "?"
        } catch (_: Exception) { "?" })
        o.put("apps", try { JSONArray(Sys.apps(c)) } catch (_: Exception) { JSONArray() })
        o.put("thermal", thermal())
        return o.toString()
    }

    /** 溫度感測器（/sys/class/thermal；系統不讓讀就是空的） */
    private fun thermal(): JSONArray {
        val a = JSONArray()
        try {
            java.io.File("/sys/class/thermal").listFiles()?.filter { it.name.startsWith("thermal_zone") }?.sortedBy { it.name.removePrefix("thermal_zone").toIntOrNull() ?: 0 }?.forEach {
                val t = runCatching { java.io.File(it, "temp").readText().trim().toDouble() }.getOrNull() ?: return@forEach
                val name = runCatching { java.io.File(it, "type").readText().trim() }.getOrDefault(it.name)
                a.put(JSONObject().put("name", name).put("c", if (t > 1000) t / 1000 else t))
            }
        } catch (_: Exception) {}
        return a
    }

    fun audioName(x: AudioDeviceInfo): String {
        val t = when (x.type) {
            AudioDeviceInfo.TYPE_BUILTIN_MIC -> "內建麥克風"
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "藍牙通話"
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "藍牙音訊"
            AudioDeviceInfo.TYPE_USB_DEVICE -> "USB 裝置"
            AudioDeviceInfo.TYPE_USB_ACCESSORY -> "USB 配件"
            AudioDeviceInfo.TYPE_USB_HEADSET -> "USB 耳機"
            AudioDeviceInfo.TYPE_WIRED_HEADSET -> "有線耳機"
            AudioDeviceInfo.TYPE_TELEPHONY -> "電話"
            AudioDeviceInfo.TYPE_REMOTE_SUBMIX -> "內部轉錄"
            AudioDeviceInfo.TYPE_FM_TUNER -> "FM"
            AudioDeviceInfo.TYPE_BUS -> "車用匯流排"
            AudioDeviceInfo.TYPE_IP -> "網路音訊"
            else -> "類型${x.type}"
        }
        return "$t ${x.productName}"
    }

    // ---------- 開 App：full 一般／left 左半／right 右半（自由視窗）／adjacent 相鄰分割／am（用 am 指令開自由視窗）
    private fun resolve(alias: String): String = when (alias) {
        "youtube" -> listOf("com.google.android.youtube", "com.google.android.youtube.tv").firstOrNull { ver(it) != null } ?: "com.google.android.youtube"
        "maps" -> "com.google.android.apps.maps"
        else -> alias
    }

    fun launch(alias: String, mode: String) { Thread { report(start(alias, mode)) }.start() }

    /** 左右各開一個；how＝bounds（給位置＋要求自由視窗）或 am（am start --windowingMode 5） */
    fun splitPair(left: String, right: String, how: String) {
        Thread {
            report(start(left, if (how == "am") "am" else "left"))
            Thread.sleep(1200)
            report(start(right, if (how == "am") "am" else "right"))
        }.start()
    }

    private fun report(msg: String) { KLog.w("分割畫面：$msg"); Host.js("onSplit", msg) }

    private fun start(alias: String, mode: String): String {
        val pkg = resolve(alias)
        return try {
            val i = c.packageManager.getLaunchIntentForPackage(pkg) ?: return "沒找到 $pkg"
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (mode == "am") {
                val cn = i.component?.flattenToShortString() ?: return "$pkg 沒有可開的畫面"
                val p = Runtime.getRuntime().exec(arrayOf("am", "start", "--windowingMode", "5", "-n", cn))
                val out = (p.inputStream.bufferedReader().readText() + p.errorStream.bufferedReader().readText()).trim()
                val code = p.waitFor()
                return "am start $cn（結束碼 $code）${out.replace('\n', ' ').take(240)}"
            }
            val opts = ActivityOptions.makeBasic()
            var note = ""
            if (mode == "left" || mode == "right") {
                val ctx: Context = Host.act ?: c
                val b = ctx.getSystemService(WindowManager::class.java).maximumWindowMetrics.bounds
                val r = if (mode == "left") Rect(b.left, b.top, b.centerX(), b.bottom) else Rect(b.centerX(), b.top, b.right, b.bottom)
                opts.setLaunchBounds(r)
                note = try {
                    // 隱藏 API：5 = 自由視窗。系統不允許就會丟例外，只記下來
                    ActivityOptions::class.java.getMethod("setLaunchWindowingMode", Int::class.javaPrimitiveType).invoke(opts, 5)
                    "，已要求自由視窗 ${r.toShortString()}"
                } catch (t: Throwable) {
                    "，系統不讓 App 指定視窗模式（${t.javaClass.simpleName}），只給了位置 ${r.toShortString()}"
                }
            }
            if (mode == "adjacent") i.addFlags(Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
            c.startActivity(i, opts.toBundle())   // 在背景執行緒：用 App 的 Context（已加 NEW_TASK）
            "已開啟 $pkg（$mode）$note"
        } catch (t: Throwable) {
            "開啟 $pkg 失敗：${t.javaClass.simpleName} ${t.message ?: ""}"
        }
    }

    fun goHome() {
        Host.main.post {
            try {
                (Host.act ?: c).startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (e: Exception) { KLog.err("回原廠桌面", e) }
        }
    }

    // ---------- 語音辨識 → 畫面 window.onSpeech(JSON)
    private var sr: SpeechRecognizer? = null

    fun speechIntent(lang: String): Intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang.ifBlank { "zh-TW" })
        .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)

    private fun sp(type: String, vararg p: Pair<String, Any?>) {
        try {
            val o = JSONObject().put("type", type)
            p.forEach { o.put(it.first, it.second) }
            Host.js("onSpeech", o.toString())
        } catch (_: Exception) {}
    }

    private fun list(b: Bundle?): JSONArray = JSONArray(b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: arrayListOf<String>())

    fun speechStart(lang: String) {
        Host.main.post {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(c)) {
                    sp("error", "msg" to "這台盒子沒有可用的語音辨識服務，改按「用 Google 介面辨識」試試")
                } else {
                    val r = sr ?: SpeechRecognizer.createSpeechRecognizer(c).also { sr = it }
                    r.setRecognitionListener(object : RecognitionListener {
                        override fun onReadyForSpeech(params: Bundle?) { sp("ready", "dev" to recordingDevice()) }
                        override fun onBeginningOfSpeech() { sp("begin") }
                        override fun onRmsChanged(rmsdB: Float) { sp("rms", "v" to num(rmsdB)) }
                        override fun onBufferReceived(buffer: ByteArray?) {}
                        override fun onEndOfSpeech() { sp("end") }
                        override fun onError(error: Int) { sp("error", "code" to error, "msg" to speechErr(error)) }
                        override fun onResults(results: Bundle?) { sp("result", "list" to list(results)) }
                        override fun onPartialResults(partialResults: Bundle?) { sp("partial", "list" to list(partialResults)) }
                        override fun onEvent(eventType: Int, params: Bundle?) {}
                    })
                    r.startListening(speechIntent(lang))
                }
            } catch (e: Exception) {
                KLog.err("語音辨識", e)
                sp("error", "msg" to (e.message ?: "啟動失敗"))
            }
        }
    }

    fun speechStop() { Host.main.post { try { sr?.stopListening() } catch (_: Exception) {} } }

    private fun speechErr(code: Int): String = when (code) {
        SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "網路逾時"
        SpeechRecognizer.ERROR_NETWORK -> "網路錯誤（可能要先連上網路）"
        SpeechRecognizer.ERROR_AUDIO -> "收音錯誤"
        SpeechRecognizer.ERROR_SERVER -> "伺服器錯誤"
        SpeechRecognizer.ERROR_CLIENT -> "用戶端錯誤"
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "沒聽到說話"
        SpeechRecognizer.ERROR_NO_MATCH -> "聽不懂，再試一次"
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "辨識服務忙碌"
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "沒有麥克風權限"
        else -> "代碼 $code"
    }

    fun recordingDevice(): String = try {
        val am = c.getSystemService(AudioManager::class.java)
        am.activeRecordingConfigurations.firstNotNullOfOrNull { it.audioDevice }?.let { audioName(it) } ?: "系統沒有提供"
    } catch (_: Exception) { "?" }

    // ---------- 收音音量測試 → 畫面 window.onMicLevel(JSON)
    @Volatile private var levelBusy = false

    @SuppressLint("MissingPermission")
    fun micLevel(sec: Int) {
        if (levelBusy) return
        levelBusy = true
        Thread {
            var rec: AudioRecord? = null
            var summary = JSONObject()
            try {
                val rate = 16000
                val minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                val r = AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, max(minBuf, rate / 5) * 2)
                rec = r
                if (r.state != AudioRecord.STATE_INITIALIZED) throw Exception("麥克風打不開（沒有權限，或被別的 App 占用）")
                r.startRecording()
                val dev = r.routedDevice?.let { audioName(it) } ?: "未知"
                val buf = ShortArray(rate / 10)
                var overall = 0
                val end = SystemClock.uptimeMillis() + sec.coerceIn(1, 30) * 1000L
                while (SystemClock.uptimeMillis() < end) {
                    val n = r.read(buf, 0, buf.size)
                    var peak = 0
                    for (k in 0 until max(n, 0)) peak = max(peak, abs(buf[k].toInt()))
                    overall = max(overall, peak)
                    Host.js("onMicLevel", JSONObject().put("peak", peak).put("dev", dev).put("done", false).toString())
                }
                summary = JSONObject().put("done", true).put("peak", overall).put("dev", dev)
            } catch (e: Exception) {
                summary = JSONObject().put("done", true).put("err", e.message ?: e.javaClass.simpleName)
            } finally {
                try { rec?.stop() } catch (_: Exception) {}
                try { rec?.release() } catch (_: Exception) {}
                levelBusy = false
            }
            Host.js("onMicLevel", summary.toString())
        }.start()
    }
}
