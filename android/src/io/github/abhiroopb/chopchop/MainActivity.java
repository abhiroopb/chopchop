package io.github.abhiroopb.chopchop;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;

/**
 * Chop Chop for Android: the web app in a full-screen WebView, plus the two things a browser tab cannot do well
 * in a kitchen: keep the screen on for the whole cook, and buzz when a timer ends.
 *
 * Only pages on the app's own host load inside the WebView. Every other link (the recipe creator's page)
 * opens in the phone's browser, and the native bridge is never offered to another site.
 */
public class MainActivity extends Activity {
    private WebView web;
    private String host;
    private String base;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        host = getString(R.string.app_host);
        base = getString(R.string.app_url);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#FFFDF5"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // the timer chime plays without a fresh tap
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + " ChopChopAndroid/" + BuildInfo.VERSION);
        web.addJavascriptInterface(new Bridge(), "ChopChopAndroid");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (isOurs(u)) return false;
                openOutside(u);
                return true;
            }
        });
        // Android 15 draws apps edge to edge: pad the page clear of the status bar, the navigation bar and the
        // keyboard, so cook mode's bottom button never sits under the system bars.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FFFDF5"));
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    android.graphics.Insets b = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                        | WindowInsets.Type.displayCutout());
                    v.setPadding(b.left, b.top, b.right, b.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        }
        setContentView(root);

        // A link the app was opened with wins over the restored page. A restored page never reopens a pairing link.
        String start = startUrl(getIntent());
        if (state != null && start.equals(base) && web.restoreState(state) != null
                && web.getUrl() != null && !web.getUrl().contains("#pair=")) {
            return;
        }
        web.loadUrl(start);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String u = startUrl(intent);
        if (!u.equals(base)) web.loadUrl(u);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    private boolean isOurs(Uri u) {
        return u != null && "https".equals(u.getScheme()) && host.equalsIgnoreCase(u.getHost());
    }

    /** A pairing link or app link loads as is; shared text goes to the share page, which only fills the box. */
    private String startUrl(Intent intent) {
        if (intent == null) return base;
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && isOurs(intent.getData())) {
            return intent.getData().toString();
        }
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.trim().isEmpty()) {
                return base + "share?text=" + Uri.encode(text.trim().substring(0, Math.min(2000, text.trim().length())));
            }
        }
        return base;
    }

    private void openOutside(Uri u) {
        if (u == null) return;
        String scheme = u.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException ignored) {
            // no browser: stay put
        }
    }

    /** Called from the page as window.ChopChopAndroid. Each call checks the page is still the app's own. */
    private class Bridge {
        private boolean pageIsOurs() {
            final boolean[] ok = {false};
            final java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(new Runnable() {
                public void run() {
                    String url = web.getUrl();
                    ok[0] = url != null && isOurs(Uri.parse(url));
                    done.countDown();
                }
            });
            try { done.await(1, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            return ok[0];
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            if (!pageIsOurs()) return;
            runOnUiThread(new Runnable() {
                public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public void vibrate(String pattern) {
            if (!pageIsOurs()) return;
            try {
                JSONArray a = new JSONArray(pattern);
                int n = Math.min(a.length(), 20);
                long[] p = new long[n + 1];
                p[0] = 0;
                for (int i = 0; i < n; i++) p[i + 1] = Math.max(0, Math.min(2000, a.getLong(i)));
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v == null || !v.hasVibrator()) return;
                if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(p, -1));
                else v.vibrate(p, -1);
            } catch (Exception ignored) {
                // a bad pattern does nothing
            }
        }

        @JavascriptInterface
        public String version() {
            return BuildInfo.VERSION;
        }
    }
}
