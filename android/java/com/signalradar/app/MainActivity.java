package com.signalradar.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.lang.ref.WeakReference;

public class MainActivity extends Activity {

    private static final String BG = "#FEF7FF";
    private static final int REQ_NOTI = 31;

    /** 给前台服务用：它靠这个引用把 JS 敲醒 */
    private static WeakReference<MainActivity> SELF;

    private WebView web;
    private AssetServer server;
    private Bridge bridge;

    private final Runnable tickRunnable = new Runnable() {
        public void run() {
            evalTick();
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        SELF = new WeakReference<MainActivity>(this);

        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(Color.parseColor(BG));
        w.setNavigationBarColor(Color.parseColor(BG));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            View decor = w.getDecorView();
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                    | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }

        Notifier.ensureChannels(this);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(true);

        bridge = new Bridge(this);
        web.addJavascriptInterface(bridge, "SRNative");

        web.setBackgroundColor(Color.parseColor(BG));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                // 站外链接（核验用的 CoinGecko / CryptoRank / Bubblemaps）交给系统浏览器
                if (url == null || url.startsWith("http://127.0.0.1") || url.startsWith("file://")) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                sendState();
            }
        });
        web.setWebChromeClient(new WebChromeClient());

        FrameLayout rootView = new FrameLayout(this);
        rootView.setBackgroundColor(Color.parseColor(BG));
        rootView.setFitsSystemWindows(true);
        rootView.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(rootView, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        server = new AssetServer(this, "web");
        int port = server.start();
        if (port > 0) {
            web.loadUrl("http://127.0.0.1:" + port + "/index.html");
        } else {
            web.loadUrl("file:///android_asset/web/index.html");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        sendState();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && web != null && web.canGoBack()) {
            web.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == REQ_NOTI) {
            boolean ok = res != null && res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
            sendState();
            toastJs(ok ? "通知已开启：RSI 达标会响铃并显示在锁屏" : "通知权限被拒绝，可在系统设置里重新打开");
        }
    }

    /* ================= 通知相关 ================= */

    /** 服务每 60 秒调一次：不管 WebView 的定时器是否被系统降频，都强制跑一轮 */
    static void tickFromService() {
        final MainActivity a = SELF == null ? null : SELF.get();
        if (a == null || a.web == null) return;
        if (Looper.myLooper() == Looper.getMainLooper()) {
            a.evalTick();
        } else {
            a.runOnUiThread(a.tickRunnable);
        }
    }

    void evalTick() {
        if (web == null) return;
        try {
            web.evaluateJavascript("window.SR_TICK?window.SR_TICK('bg'):0", null);
            WatchService.report("最后核对 " + WatchService.stamp() + " · 触发即推送");
        } catch (Throwable ignored) {
        }
    }

    void askNotiPermission() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTI);
            return;
        }
        Notifier.ensureChannels(this);
        if (!Notifier.canPost(this)) {
            toastJs("系统里已关闭本应用的通知，去设置里打开");
            return;
        }
        sendState();
    }

    /** payload: {tag, title, body, big} */
    void fireSignal(String payload) {
        try {
            JSONObject o = new JSONObject(payload);
            String tag = o.optString("tag", "");
            String title = o.optString("title", "SignalRadar 信号");
            String body = o.optString("body", "");
            String big = o.optString("big", body);
            String key = tag.isEmpty() ? String.valueOf(System.currentTimeMillis()) : tag;
            int id = Math.abs(key.hashCode() % 90000) + 100;
            Notifier.postAlert(this, id, title, body, big);
        } catch (Throwable ignored) {
        }
    }

    void postTest() {
        Notifier.ensureChannels(this);
        if (!Notifier.canPost(this)) {
            toastJs("通知权限还没开，先在系统设置里允许 SignalRadar 发通知");
            openNotiSettings();
            return;
        }
        Notifier.postAlert(this, 9999, "宇树科技 RSI 72.4 · 触发做空",
                "688836.SH · 正股 ¥697.00 · 合约 104.57U · 价差 +0.1%",
                "这是一条测试通知。真实信号会写成「标的名 · RSI 数值 · 触发做空」，"
                        + "并在正文带上正股价、合约价与价差。锁屏上显示完整内容，声音用系统默认通知音。");
        toastJs("测试通知已发送");
    }

    void setWatch(boolean on) {
        Intent i = new Intent(this, WatchService.class);
        try {
            if (on) {
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
                else startService(i);
            } else {
                stopService(i);
            }
        } catch (Throwable t) {
            toastJs("后台监控启动失败：" + t.getMessage());
        }
    }

    void openNotiSettings() {
        try {
            Intent i;
            if (Build.VERSION.SDK_INT >= 26) {
                i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                i.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
            } else {
                i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                i.setData(Uri.parse("package:" + getPackageName()));
            }
            startActivity(i);
        } catch (Throwable ignored) {
        }
    }

    void sendState() {
        if (web == null) return;
        try {
            String js = "window.SR_NATIVE_STATE&&window.SR_NATIVE_STATE({perm:"
                    + Notifier.canPost(this)
                    + ",watch:" + WatchService.RUNNING
                    + ",sdk:" + Build.VERSION.SDK_INT + "})";
            web.evaluateJavascript(js, null);
        } catch (Throwable ignored) {
        }
    }

    private void toastJs(String msg) {
        if (web == null) return;
        try {
            web.evaluateJavascript("window.SR_TOAST&&window.SR_TOAST(" + JSONObject.quote(msg) + ")", null);
        } catch (Throwable ignored) {
        }
    }

    @Override
    protected void onDestroy() {
        SELF = null;
        if (isFinishing()) {
            // 页面被销毁就没有 JS 了，服务留着也没意义
            try {
                stopService(new Intent(this, WatchService.class));
            } catch (Throwable ignored) {
            }
        }
        if (server != null) server.stop();
        if (web != null) {
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
