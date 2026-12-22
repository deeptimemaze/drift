package io.github.deeptimemaze.drift

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

// Drift's web app, built into the app and shown in a web view, plus what a web page can't read:
// Bluetooth, Wi-Fi and mobile signal (see Radios). The page talks to this code through DriftNative.
class MainActivity : ComponentActivity() {
    companion object {
        const val HOST = "appassets.androidplatform.net"   // a secure address that only exists inside this app
        const val HOME = "https://$HOST/assets/index.html"
        val BG = Color.rgb(0x2a, 0x12, 0x30)
    }

    private lateinit var web: WebView
    private val radios = Radios(this)
    private val saves = Saves(this)
    private var page: JavaScriptReplyProxy? = null
    private val loop = Handler(Looper.getMainLooper())
    private val assets by lazy { WebViewAssetLoader.Builder().setDomain(HOST).addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build() }

    // ------------------------------------------------------------ permissions, one request at a time
    private val queue = ArrayDeque<Pair<Array<String>, (Map<String, Boolean>) -> Unit>>()
    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        val (perms, done) = queue.removeFirst()
        done(perms.associateWith { r[it] ?: has(it) })
        queue.firstOrNull()?.let { launchAsk(it.first) }
    }
    private fun launchAsk(perms: Array<String>) { askPermissions.launch(perms) }
    fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED
    fun need(perms: Array<String>, done: (Map<String, Boolean>) -> Unit) {
        if (perms.all(::has)) return done(perms.associateWith { true })
        queue.addLast(perms to done)
        if (queue.size == 1) launchAsk(perms)
    }

    // ------------------------------------------------------------ opening music and video files
    private var fileDone: ValueCallback<Array<Uri>>? = null
    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        fileDone?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data)); fileDone = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)

        web = WebView(this).apply { setBackgroundColor(BG) }
        val frame = FrameLayout(this).apply { setBackgroundColor(BG); addView(web) }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom); WindowInsetsCompat.CONSUMED
        }
        setContentView(frame)

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            setGeolocationEnabled(true)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "DriftNative", setOf("https://$HOST")) { _, msg, _, isMain, reply ->
                if (isMain) { page = reply; msg.data?.let { handle(it, reply) } }
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = assets.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                openOutside(request.url); return true   // Dropbox sign-in and any link go to the browser
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                radios.stopAll(); page = null; window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (request.origin.host != HOST || PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) return request.deny()
                need(arrayOf(Manifest.permission.RECORD_AUDIO)) { r -> if (r.values.all { it }) request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else request.deny() }
            }
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                if (Uri.parse(origin).host != HOST) return callback.invoke(origin, false, false)
                need(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) { r -> callback.invoke(origin, r.values.any { it }, false) }
            }
            override fun onShowFileChooser(view: WebView, done: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileDone?.onReceiveValue(null); fileDone = done
                val pick = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("audio/*", "video/*"))
                return try { pickFile.launch(pick); true } catch (e: ActivityNotFoundException) { fileDone = null; false }
            }
        }

        val back = authUrl(intent)
        if (back == null && savedInstanceState != null) web.restoreState(savedInstanceState) else web.loadUrl(back ?: HOME)
    }

    // Dropbox sends the sign-in to the Drift web page in Chrome, which hands it here as drift://auth?code=...&state=...
    private fun authUrl(i: Intent?): String? {
        val d = i?.data ?: return null
        return if (d.scheme == "drift" && d.host == "auth" && d.encodedQuery != null) "$HOME?${d.encodedQuery}" else null
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); authUrl(intent)?.let { web.loadUrl(it) } }

    private fun openOutside(u: Uri) {
        val view = Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)
        // Prefer the browser, so another app that claims dropbox.com links doesn't take the sign-in
        val browser = packageManager.resolveActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://")), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
        if (browser != null && browser != "android") view.setPackage(browser)
        try { startActivity(view) } catch (e: ActivityNotFoundException) { try { startActivity(view.setPackage(null)) } catch (e: ActivityNotFoundException) {} }
    }

    // ------------------------------------------------------------ messages from the page
    private fun handle(data: String, reply: JavaScriptReplyProxy) {
        val m = try { JSONObject(data) } catch (e: Exception) { return }
        val id = m.optInt("id")
        fun answer(o: JSONObject) { o.put("id", id); if (page === reply) reply.postMessage(o.toString()) }
        when (m.optString("do")) {
            "start" -> radios.start(m.optString("kind")) { ok, why -> answer(JSONObject().put("ok", ok).put("why", why)); tick() }
            "stop" -> radios.stop(m.optString("kind"))
            "awake" -> if (m.optBoolean("on")) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            "save-begin" -> answer(saves.begin(m.optString("name"), m.optString("mime")))
            "save-part" -> answer(saves.part(m.optString("file"), m.optString("data")))
            "save-end" -> answer(saves.end(m.optString("file")))
        }
    }

    // Sends the readings to the page five times a second while any of them is on.
    private val send = object : Runnable {
        override fun run() {
            val v = radios.values(); val p = page
            if (v.isEmpty() || p == null) return
            p.postMessage(JSONObject().put("values", JSONObject(v as Map<*, *>)).toString())
            loop.postDelayed(this, 200)
        }
    }
    private fun tick() { loop.removeCallbacks(send); loop.post(send) }

    override fun onStart() { super.onStart(); radios.resume(); tick() }
    override fun onStop() { radios.pause(); super.onStop() }
    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }
    override fun onDestroy() { radios.stopAll(); saves.dropAll(); loop.removeCallbacks(send); web.destroy(); super.onDestroy() }
}
