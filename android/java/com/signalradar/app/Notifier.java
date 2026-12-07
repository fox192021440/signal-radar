package com.signalradar.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.os.Build;
import android.provider.Settings;

/**
 * 通知通道与通知构造。
 *
 * 两个通道：
 *   sr_alert_v2 —— 重要（IMPORTANCE_HIGH）：有声、震动、横幅、锁屏可见，用于 RSI 触发提醒
 *   sr_watch_v2 —— 低（IMPORTANCE_LOW）：静默常驻，前台服务用来保活 + 显示“最后核对时间”
 *
 * 声音用系统默认通知音（Settings.System.DEFAULT_NOTIFICATION_URI），跟随用户在系统设置里
 * 选的通知铃声，不硬编资源。
 */
public final class Notifier {

    public static final String CH_ALERT = "sr_alert_v2";
    public static final String CH_WATCH = "sr_watch_v2";
    public static final int WATCH_ID = 1001;

    private Notifier() {
    }

    /** 是否具备发通知的条件：系统开关打开 + Android 13 的运行时权限已授予 */
    public static boolean canPost(Context c) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || !nm.areNotificationsEnabled()) return false;
            if (Build.VERSION.SDK_INT >= 33) {
                return c.checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                        == PackageManager.PERMISSION_GRANTED;
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 通道建一次就够，重复调用无副作用；用户改过通道设置不会被覆盖 */
    public static void ensureChannels(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel alert = new NotificationChannel(
                CH_ALERT, "策略信号提醒", NotificationManager.IMPORTANCE_HIGH);
        alert.setDescription("30 分钟 RSI 达到条件时提醒，锁屏可见");
        alert.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        alert.enableVibration(true);
        alert.setVibrationPattern(new long[]{0, 180, 110, 180});
        alert.enableLights(true);
        alert.setLightColor(0xFFFF5252);
        alert.setShowBadge(true);
        alert.setBypassDnd(false);
        AudioAttributes att = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        alert.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, att);
        nm.createNotificationChannel(alert);

        NotificationChannel watch = new NotificationChannel(
                CH_WATCH, "后台监控", NotificationManager.IMPORTANCE_LOW);
        watch.setDescription("保持后台核对 RSI，静默常驻");
        watch.setSound(null, null);
        watch.setShowBadge(false);
        watch.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
        nm.createNotificationChannel(watch);
    }

    private static PendingIntent openApp(Context c, int reqCode) {
        Intent it = new Intent(c, MainActivity.class);
        it.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(c, reqCode, it, flags);
    }

    /** RSI 触发提醒：横幅 + 系统通知音 + 锁屏完整内容 */
    public static void postAlert(Context c, int id, String title, String text, String big) {
        try {
            ensureChannels(c);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            Notification.Builder b = new Notification.Builder(c, CH_ALERT);
            b.setSmallIcon(R.drawable.ic_stat);
            b.setContentTitle(title);
            b.setContentText(text);
            b.setStyle(new Notification.BigTextStyle().bigText(big == null || big.isEmpty() ? text : big));
            b.setContentIntent(openApp(c, id));
            b.setAutoCancel(true);
            b.setWhen(System.currentTimeMillis());
            b.setShowWhen(true);
            b.setVisibility(Notification.VISIBILITY_PUBLIC);
            b.setCategory(Notification.CATEGORY_RECOMMENDATION);
            b.setPriority(Notification.PRIORITY_HIGH);
            b.setColor(0xFFB3261E);
            b.setOnlyAlertOnce(false);
            b.setLocalOnly(false);
            // 通道里已有声音设置；这里再显式给一遍，保证“每个标的各响一次”
            b.setSound(Settings.System.DEFAULT_NOTIFICATION_URI);
            b.setDefaults(Notification.DEFAULT_VIBRATE | Notification.DEFAULT_LIGHTS);
            if (Build.VERSION.SDK_INT >= 31) {
                b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
            }
            nm.notify(id, b.build());
        } catch (Throwable ignored) {
        }
    }

    /** 前台服务的常驻通知（静默） */
    public static Notification buildWatch(Context c, String text) {
        ensureChannels(c);
        Notification.Builder b = new Notification.Builder(c, CH_WATCH);
        b.setSmallIcon(R.drawable.ic_stat);
        b.setContentTitle("SignalRadar 正在盯 30 分钟 RSI");
        b.setContentText(text == null ? "每分钟核对一次，触发即推送" : text);
        b.setContentIntent(openApp(c, WATCH_ID));
        b.setOngoing(true);
        b.setShowWhen(false);
        b.setOnlyAlertOnce(true);
        b.setVisibility(Notification.VISIBILITY_SECRET);
        b.setCategory(Notification.CATEGORY_SERVICE);
        b.setPriority(Notification.PRIORITY_LOW);
        return b.build();
    }
}
