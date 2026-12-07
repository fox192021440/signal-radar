package com.signalradar.app;

import android.os.Build;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

/**
 * 注入到 WebView 的 window.SRNative，前端通过它调系统通知。
 * 所有方法都是“异步投递到主线程”的，JS 侧不会被阻塞。
 */
public class Bridge {

    private final MainActivity act;

    Bridge(MainActivity a) {
        this.act = a;
    }

    /** 同步返回状态，前端首屏可据此点亮铃铛 */
    @JavascriptInterface
    public String status() {
        JSONObject o = new JSONObject();
        try {
            o.put("native", true);
            o.put("perm", Notifier.canPost(act));
            o.put("watch", WatchService.RUNNING);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("channel", true);
        } catch (Throwable ignored) {
        }
        return o.toString();
    }

    @JavascriptInterface
    public void requestPermission() {
        act.runOnUiThread(new Runnable() {
            public void run() {
                act.askNotiPermission();
            }
        });
    }

    /** payload: {tag, title, body, big} */
    @JavascriptInterface
    public void notifySignal(final String payload) {
        if (payload == null) return;
        act.runOnUiThread(new Runnable() {
            public void run() {
                act.fireSignal(payload);
            }
        });
    }

    @JavascriptInterface
    public void setWatch(final boolean on) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                act.setWatch(on);
            }
        });
    }

    @JavascriptInterface
    public void test() {
        act.runOnUiThread(new Runnable() {
            public void run() {
                act.postTest();
            }
        });
    }

    @JavascriptInterface
    public void openSettings() {
        act.runOnUiThread(new Runnable() {
            public void run() {
                act.openNotiSettings();
            }
        });
    }

    /** 服务端 tick 完成后回报，JS 用来更新常驻通知 */
    @JavascriptInterface
    public void report(final String txt) {
        act.runOnUiThread(new Runnable() {
            public void run() {
                WatchService.report(txt);
            }
        });
    }
}
