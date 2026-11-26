package app.eidolon.companion

import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.WebSettings
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Capacitor 7 requires custom plugins to be registered before super.onCreate
        registerPlugin(CallBridgePlugin::class.java)
        super.onCreate(savedInstanceState)
        configureWebView()
        configureBackNavigation()
    }

    override fun onStart() {
        super.onStart()
        configureWebView()
    }

    private fun configureWebView() {
        val webView = bridge?.webView ?: return
        webView.settings.apply {
            // Allow https://localhost WebView context to reach player's LAN / VPN http://<ip>:3000
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            // Allow incoming idol voice stream to play without an extra tap after answering
            mediaPlaybackRequiresUserGesture = false
            domStorageEnabled = true
        }

        // On Android 15+ (API 35), CapacitorWebView's default edgeToEdgeHandler consumes
        // systemBars/displayCutout insets WITHOUT WindowInsetsCompat.Type.ime(), which would
        // cause the soft keyboard to cover the bottom chat input bar. Including ime() here
        // keeps both system bars and soft-keyboard resize working seamlessly.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            ViewCompat.setOnApplyWindowInsetsListener(webView) { v, windowInsets ->
                val insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or
                        WindowInsetsCompat.Type.displayCutout() or
                        WindowInsetsCompat.Type.ime(),
                )
                val mlp = v.layoutParams as? ViewGroup.MarginLayoutParams
                if (mlp != null) {
                    mlp.leftMargin = insets.left
                    mlp.topMargin = insets.top
                    mlp.rightMargin = insets.right
                    mlp.bottomMargin = insets.bottom
                    v.layoutParams = mlp
                }
                WindowInsetsCompat.CONSUMED
            }
            ViewCompat.requestApplyInsets(webView)
        }
    }

    private fun configureBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val webView = bridge?.webView
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        // At root screen (contact list / pair screen): move to background instead
                        // of finishing Activity so minimized WebRTC calls stay alive with ForegroundService.
                        moveTaskToBack(true)
                    }
                }
            },
        )
    }
}
