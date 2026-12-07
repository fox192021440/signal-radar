package com.signalradar.app;

import android.content.Context;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;

/**
 * 本地 HTTP 服务：
 * 1) 提供 assets/web 下的静态文件（WebView 需要真实 http origin，否则 fetch 会被当成 null origin）；
 * 2) 提供 /api/proxy 反向代理，用于绕过浏览器 CORS 与 Referer 限制
 *    （新浪行情要求 Referer，且不返回 CORS 头，网页里直接 fetch 拿不到）。
 */
public class AssetServer {

    private static final String UA =
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36";

    /** 只允许这些域名的转发，避免被当成开放代理。 */
    private static final String[] ALLOW = {
            "https://hq.sinajs.cn/",
            "https://qt.gtimg.cn/",
            "https://ifzq.gtimg.cn/",
            "https://quotes.sina.cn/",
            "https://push2his.eastmoney.com/",
            "https://push2.eastmoney.com/",
            "https://push2delay.eastmoney.com/",
            "https://fapi.binance.com/",
            "https://fapi1.binance.com/",
            "https://fapi2.binance.com/",
            "https://fapi3.binance.com/",
            "https://fapi4.binance.com/",
            "https://api.binance.com/",
            "https://api1.binance.com/",
            "https://api2.binance.com/",
            "https://data-api.binance.vision/",
            "https://api.gateio.ws/",
            "https://api.coinlore.net/",
            "https://api.llama.fi/",
            "https://api.hyperliquid.xyz/"
    };

    private final Context ctx;
    private final String root;
    private ServerSocket socket;
    private Thread worker;
    private volatile boolean running = true;

    public AssetServer(Context ctx, String root) {
        this.ctx = ctx.getApplicationContext();
        this.root = root;
    }

    public int start() {
        try {
            socket = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
            worker = new Thread(new Runnable() {
                public void run() { loop(); }
            }, "asset-server");
            worker.setDaemon(true);
            worker.start();
            return socket.getLocalPort();
        } catch (Exception e) {
            return -1;
        }
    }

    public void stop() {
        running = false;
        try { if (socket != null) socket.close(); } catch (Exception ignored) {}
    }

    private void loop() {
        while (running) {
            try {
                final Socket client = socket.accept();
                // 每个请求独立线程：代理请求可能耗时数秒，不能阻塞静态资源
                Thread t = new Thread(new Runnable() {
                    public void run() {
                        try { serve(client); }
                        catch (Exception ignored) {}
                        finally { try { client.close(); } catch (Exception ignored) {} }
                    }
                }, "asset-worker");
                t.setDaemon(true);
                t.start();
            } catch (Exception e) {
                if (!running) break;
            }
        }
    }

    private void serve(Socket client) throws IOException {
        BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), "UTF-8"));
        String request = in.readLine();
        if (request == null) return;
        for (int i = 0; i < 64; i++) {
            String h = in.readLine();
            if (h == null || h.length() == 0) break;
        }

        String[] parts = request.split(" ");
        String target = parts.length > 1 ? parts[1] : "/";
        String path = target;
        String query = "";
        int qi = target.indexOf('?');
        if (qi >= 0) {
            path = target.substring(0, qi);
            query = target.substring(qi + 1);
        }

        if (path.equals("/api/proxy")) {
            serveProxy(query, client.getOutputStream());
            return;
        }

        if (path.equals("/")) path = "/index.html";
        byte[] body;
        try {
            body = read(path.substring(1));
        } catch (IOException missing) {
            try {
                body = read("index.html");
                path = "/index.html";
            } catch (IOException fatal) {
                body = new byte[0];
            }
        }
        write(client.getOutputStream(), 200, mime(path), body);
    }

    /* ---------------- 代理 ---------------- */

    private void serveProxy(String query, OutputStream out) throws IOException {
        String u = param(query, "u");
        String ref = param(query, "ref");
        if (u == null || !allowed(u)) {
            write(out, 403, "text/plain; charset=utf-8", "blocked".getBytes("UTF-8"));
            return;
        }

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(u).openConnection();
            conn.setConnectTimeout(9000);
            conn.setReadTimeout(14000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
            if (ref != null && ref.length() > 0) conn.setRequestProperty("Referer", ref);

            int code = conn.getResponseCode();
            InputStream is = (code >= 400) ? conn.getErrorStream() : conn.getInputStream();
            byte[] raw = readAll(is);

            String charset = null;
            String ct = conn.getContentType();
            if (ct != null) {
                String low = ct.toLowerCase();
                int ci = low.indexOf("charset=");
                if (ci >= 0) {
                    charset = ct.substring(ci + 8).trim();
                    int semi = charset.indexOf(';');
                    if (semi > 0) charset = charset.substring(0, semi);
                }
            }
            if (charset == null || charset.length() == 0) {
                charset = looksUtf8(raw) ? "UTF-8" : "GB18030";
            }
            String text;
            try {
                text = new String(raw, Charset.forName(charset));
            } catch (Exception badCharset) {
                text = new String(raw, "UTF-8");
            }
            write(out, 200, "text/plain; charset=utf-8", text.getBytes("UTF-8"));
        } catch (Exception e) {
            String msg = "{\"error\":\"" + escape(String.valueOf(e.getMessage())) + "\"}";
            write(out, 502, "text/plain; charset=utf-8", msg.getBytes("UTF-8"));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private boolean allowed(String url) {
        for (String a : ALLOW) if (url.startsWith(a)) return true;
        return false;
    }

    private String param(String q, String key) {
        if (q == null) return null;
        String[] arr = q.split("&");
        for (String kv : arr) {
            int i = kv.indexOf('=');
            if (i <= 0) continue;
            if (kv.substring(0, i).equals(key)) {
                try { return URLDecoder.decode(kv.substring(i + 1), "UTF-8"); }
                catch (Exception e) { return null; }
            }
        }
        return null;
    }

    private boolean looksUtf8(byte[] b) {
        CharsetDecoder dec = Charset.forName("UTF-8").newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT);
        try {
            dec.decode(ByteBuffer.wrap(b));
            return true;
        } catch (CharacterCodingException e) {
            return false;
        }
    }

    private static String escape(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ");
    }

    private byte[] readAll(InputStream is) throws IOException {
        if (is == null) return new byte[0];
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        int n;
        while ((n = is.read(chunk)) > 0) buf.write(chunk, 0, n);
        is.close();
        return buf.toByteArray();
    }

    private byte[] read(String name) throws IOException {
        InputStream is = ctx.getAssets().open(root + "/" + name);
        try { return readAll(is); } finally { try { is.close(); } catch (IOException ignored) {} }
    }

    private void write(OutputStream out, int code, String type, byte[] body) throws IOException {
        String head = "HTTP/1.1 " + code + " " + (code == 200 ? "OK" : code == 403 ? "Forbidden" : "Bad Gateway") + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Access-Control-Allow-Origin: *\r\n"
                + "Cache-Control: no-store\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes("UTF-8"));
        out.write(body);
        out.flush();
    }

    private String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json")) return "application/json; charset=utf-8";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "text/html; charset=utf-8";
    }
}
