package com.morphiose.whispers;

import android.annotation.SuppressLint;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/**
 * Native helpers for the MORPHIOSE Android app.
 *
 *  - Share target: text/links shared from any app (browser "Share → MORPHIOSE")
 *    are captured into the read-later queue. This replaces the extension's
 *    context menus, popup and save-page shortcut.
 *  - Offscreen renderer: loads a store page in a hidden WebView (sharing the
 *    app's cookie jar), optionally runs an action script (site search), scrolls
 *    to trigger lazy loading and returns the settled HTML. This replaces the
 *    extension's minimized-window tab renderer used by Product Hunting.
 *  - Verify: shows the same WebView full screen so the user can pass a store's
 *    bot check once; the cookies then apply to later scans.
 */
@CapacitorPlugin(name = "MorphioseNative")
public class MorphioseNativePlugin extends Plugin {
    private static final String SHARE_EVENT = "shareReceived";
    private JSObject pendingShare;

    @Override
    public void load() {
        captureShare(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        captureShare(intent);
    }

    private void captureShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        if (subject == null) subject = intent.getStringExtra(Intent.EXTRA_TITLE);
        if (text == null && subject == null) return;
        JSObject share = new JSObject();
        share.put("text", text == null ? "" : text);
        share.put("subject", subject == null ? "" : subject);
        share.put("receivedAt", System.currentTimeMillis());
        // Consume the intent so a configuration change does not re-deliver it.
        intent.setAction(Intent.ACTION_MAIN);
        if (hasListeners(SHARE_EVENT)) notifyListeners(SHARE_EVENT, share);
        else pendingShare = share;
    }

    @PluginMethod
    public void getPendingShare(PluginCall call) {
        JSObject result = new JSObject();
        if (pendingShare != null) {
            result.put("share", pendingShare);
            pendingShare = null;
        }
        call.resolve(result);
    }

    /* ───────────────────────── Safe-area insets ───────────────────────── */

    /** System bar + cutout insets in CSS pixels, read on demand so the page never misses them. */
    @PluginMethod
    public void getInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject result = new JSObject();
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getActivity().getWindow().getDecorView());
            float density = getContext().getResources().getDisplayMetrics().density;
            if (insets != null) {
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                result.put("top", Math.round(bars.top / density));
                result.put("bottom", Math.round(bars.bottom / density));
                result.put("left", Math.round(bars.left / density));
                result.put("right", Math.round(bars.right / density));
            }
            // If Capacitor already padded the WebView (older WebView path), the page must not add them again.
            int[] location = new int[2];
            getBridge().getWebView().getLocationOnScreen(location);
            result.put("webViewTop", Math.round(location[1] / density));
            call.resolve(result);
        });
    }

    /* ───────────────────────── Offscreen renderer ───────────────────────── */

    @PluginMethod
    public void render(PluginCall call) {
        String url = call.getString("url");
        String snapshotScript = call.getString("snapshotScript");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://")) || snapshotScript == null) {
            call.reject("A http(s) url and a snapshot script are required.");
            return;
        }
        String actionScript = call.getString("actionScript");
        int settleMs = call.getInt("settleMs", 2500);
        int timeoutMs = call.getInt("timeoutMs", 30000);
        getActivity().runOnUiThread(() -> new RenderJob(call, url, actionScript, snapshotScript, settleMs, timeoutMs).start());
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView createWebView() {
        WebView view = new WebView(getContext());
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportMultipleWindows(false); // target=_blank results load in place
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true);
        return view;
    }

    private final class RenderJob {
        /** Per-job handler: finish() clears only this job's pending callbacks. */
        private final Handler main = new Handler(Looper.getMainLooper());
        private final PluginCall call;
        private final String url;
        private final String actionScript;
        private final String snapshotScript;
        private final int settleMs;
        private final int timeoutMs;
        private WebView view;
        private boolean actionDone;
        private boolean snapshotting;
        private boolean finished;
        private int polls;

        RenderJob(PluginCall call, String url, String actionScript, String snapshotScript, int settleMs, int timeoutMs) {
            this.call = call;
            this.url = url;
            this.actionScript = actionScript;
            this.snapshotScript = snapshotScript;
            this.settleMs = settleMs;
            this.timeoutMs = timeoutMs;
        }

        void start() {
            view = createWebView();
            view.setAlpha(0f);
            ViewGroup root = getActivity().findViewById(android.R.id.content);
            // Behind the app WebView, at phone size, so layout and lazy-loading behave like a real visit.
            root.addView(view, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            view.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView webView, String finishedUrl) {
                    if (finished || snapshotting) return;
                    if (actionScript != null && !actionDone) {
                        main.postDelayed(RenderJob.this::runAction, 1200);
                    } else {
                        main.postDelayed(RenderJob.this::snapshot, settleMs);
                    }
                }
            });
            main.postDelayed(() -> { if (!finished && !snapshotting) snapshot(); }, timeoutMs);
            main.postDelayed(() -> fail("The page did not finish loading in time."), timeoutMs + 15000L);
            view.loadUrl(url);
        }

        private void runAction() {
            if (finished || actionDone) return;
            actionDone = true;
            view.evaluateJavascript(actionScript, value -> {
                if ("false".equals(value)) { fail("Could not find the site search box."); return; }
                // Results either navigate (onPageFinished → snapshot) or render client-side.
                main.postDelayed(() -> { if (!finished && !snapshotting) snapshot(); }, 6000);
            });
        }

        private void snapshot() {
            if (finished || snapshotting) return;
            snapshotting = true;
            view.evaluateJavascript(snapshotScript, ignored -> poll());
        }

        private void poll() {
            if (finished) return;
            view.evaluateJavascript("(function(){return typeof window.__moSnap==='string'?window.__moSnap:null})()", value -> {
                if (finished) return;
                if (value == null || "null".equals(value)) {
                    if (++polls > 40) { fail("The page did not return any content."); return; }
                    main.postDelayed(this::poll, 350);
                    return;
                }
                try {
                    String html = new JSONArray("[" + value + "]").getString(0);
                    JSObject result = new JSObject();
                    result.put("html", html);
                    result.put("url", view.getUrl());
                    finish();
                    call.resolve(result);
                } catch (Exception error) {
                    fail("Could not read the rendered page.");
                }
            });
        }

        private void fail(String message) {
            if (finished) return;
            finish();
            call.reject(message);
        }

        private void finish() {
            finished = true;
            main.removeCallbacksAndMessages(null);
            if (view != null) {
                ViewGroup parent = (ViewGroup) view.getParent();
                if (parent != null) parent.removeView(view);
                view.stopLoading();
                view.destroy();
                view = null;
            }
            CookieManager.getInstance().flush();
        }
    }

    /* ───────────────────────── Visible verify window ───────────────────────── */

    @PluginMethod
    public void verify(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("A http(s) url is required.");
            return;
        }
        String title = call.getString("title", "Verify store access");
        getActivity().runOnUiThread(() -> {
            Dialog dialog = new Dialog(getActivity(), android.R.style.Theme_Black_NoTitleBar_Fullscreen);
            LinearLayout layout = new LinearLayout(getContext());
            layout.setOrientation(LinearLayout.VERTICAL);
            layout.setBackgroundColor(Color.parseColor("#030806"));
            layout.setFitsSystemWindows(true);

            LinearLayout bar = new LinearLayout(getContext());
            bar.setOrientation(LinearLayout.HORIZONTAL);
            bar.setGravity(Gravity.CENTER_VERTICAL);
            int pad = (int) (12 * getContext().getResources().getDisplayMetrics().density);
            bar.setPadding(pad, pad, pad, pad);
            TextView label = new TextView(getContext());
            label.setText(title);
            label.setTextColor(Color.parseColor("#C8FFE0"));
            label.setTextSize(15);
            bar.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            Button done = new Button(getContext());
            done.setText("Done");
            done.setTextColor(Color.parseColor("#030806"));
            done.setBackgroundColor(Color.parseColor("#00E676"));
            bar.addView(done);
            layout.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            WebView view = createWebView();
            view.setWebViewClient(new WebViewClient());
            layout.addView(view, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
            dialog.setContentView(layout);
            done.setOnClickListener(clicked -> dialog.dismiss());
            dialog.setOnDismissListener(dismissed -> {
                CookieManager.getInstance().flush();
                view.destroy();
                call.resolve();
            });
            view.loadUrl(url);
            dialog.show();
        });
    }
}
