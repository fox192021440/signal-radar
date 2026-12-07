package com.signalradar.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * 后台核对服务。
 *
 * 它自己不算 RSI——数据抓取与指标都在 WebView 的 JS 里。这个服务的作用是：
 *   1) 前台服务把进程钉住，App 退到后台/锁屏后 WebView 不会被回收；
 *   2) 每 60 秒主动 evaluateJavascript 调一次 window.SR_TICK()。
 *      浏览器的后台定时器会被系统降频（约 1 分钟一次，甚至更慢），靠 JS 自己的
 *      setInterval 锁屏后基本靠不住；由服务主动“敲”一下最稳；
 *   3) 常驻通知里显示最后一次核对时间，用户能确认它真的在跑。
 */
public class WatchService extends Service {

    public static volatile boolean RUNNING = false;
    private static WatchService SELF;

    private static final long TICK_MS = 60 * 1000L;

    private Handler h;
    private PowerManager.WakeLock wake;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            try {
                if (wake != null && !wake.isHeld()) wake.acquire(50 * 1000L);
                MainActivity.tickFromService();
            } catch (Throwable ignored) {
            }
            h.postDelayed(this, TICK_MS);
        }
    };

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        SELF = this;
        h = new Handler(Looper.getMainLooper());
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) {
                wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SignalRadar:tick");
                wake.setReferenceCounted(false);
            }
        } catch (Throwable ignored) {
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = Notifier.buildWatch(this, "启动中…");
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(Notifier.WATCH_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(Notifier.WATCH_ID, n);
            }
        } catch (Throwable t) {
            // 极端情况（系统禁止 FGS）下退化成普通服务，仍继续跑
            try {
                startForeground(Notifier.WATCH_ID, n);
            } catch (Throwable ignored) {
            }
        }
        RUNNING = true;
        h.removeCallbacks(tick);
        h.post(tick);
        return START_STICKY;
    }

    /** 由 MainActivity 回报一次核对结果，更新常驻通知的副标题 */
    public static void report(String txt) {
        WatchService s = SELF;
        if (s == null) return;
        try {
            NotificationManager nm = (NotificationManager) s.getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(Notifier.WATCH_ID, Notifier.buildWatch(s, txt));
        } catch (Throwable ignored) {
        }
    }

    public static String stamp() {
        SimpleDateFormat f = new SimpleDateFormat("HH:mm:ss", Locale.CHINA);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        return f.format(new Date());
    }

    @Override
    public void onDestroy() {
        RUNNING = false;
        SELF = null;
        if (h != null) h.removeCallbacks(tick);
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }
}
