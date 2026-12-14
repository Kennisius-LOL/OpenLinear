package com.kenny.openlinear;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String RELEASES_API = "https://api.github.com/repos/Kennisius-LOL/OpenLinear/releases/latest";
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final int REQ_CREATE_DOCUMENT = 1001;
    private static final int REQ_FILE_CHOOSER = 1002;

    private WebView webView;
    private String pendingFileContent = null;
    private ValueCallback<Uri[]> filePathCallback = null;
    private volatile boolean isUpdating = false;
    private volatile String trustedApkUrl = null;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        configureSystemBars();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0E0E11"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setSupportZoom(false);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.addJavascriptInterface(new UpdaterBridge(), "AndroidUpdater");
        webView.setWebViewClient(new LocalAssetsWebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> callback,
                FileChooserParams fileChooserParams
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                filePathCallback = callback;

                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(
                    Intent.EXTRA_MIME_TYPES,
                    new String[]{"application/json", "text/plain", "*/*"}
                );

                try {
                    startActivityForResult(intent, REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    if (filePathCallback != null) {
                        filePathCallback.onReceiveValue(null);
                        filePathCallback = null;
                    }
                    Toast.makeText(
                        MainActivity.this,
                        "Unable to open file picker",
                        Toast.LENGTH_SHORT
                    ).show();
                    return false;
                }
            }
        });

        setContentView(webView);
        webView.loadUrl(APP_ORIGIN + "/index.html");
    }

    private String guessMimeType(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private class LocalAssetsWebViewClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri != null && "https".equalsIgnoreCase(uri.getScheme()) && APP_HOST.equalsIgnoreCase(uri.getHost())) {
                String rawPath = uri.getPath();
                String relPath = (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath))
                    ? "index.html"
                    : rawPath.replaceFirst("^/+", "");
                if (relPath.contains("..")) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden", null, new ByteArrayInputStream(new byte[0]));
                }
                if (relPath.startsWith("api/")) {
                    return new WebResourceResponse("application/json", "utf-8", 404, "Offline", null, new ByteArrayInputStream("{\"error\":\"offline\"}".getBytes(StandardCharsets.UTF_8)));
                }
                try {
                    InputStream stream = getAssets().open(relPath);
                    String mime = guessMimeType(relPath);
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Access-Control-Allow-Origin", APP_ORIGIN);
                    return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, stream);
                } catch (IOException ignored) {
                    if (!relPath.contains(".")) {
                        try {
                            InputStream indexStream = getAssets().open("index.html");
                            return new WebResourceResponse("text/html", "utf-8", indexStream);
                        } catch (IOException ignoredInner) {}
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
                }
            }
            return super.shouldInterceptRequest(view, request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri == null) return false;
            if (APP_HOST.equalsIgnoreCase(uri.getHost())) {
                return false;
            }
            String scheme = uri.getScheme();
            if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                try {
                    Intent external = new Intent(Intent.ACTION_VIEW, uri);
                    external.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(external);
                    return true;
                } catch (Exception ignored) {}
            }
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private void configureSystemBars() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#0E0E11"));
        window.setNavigationBarColor(Color.parseColor("#0E0E11"));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(0, mask);
            }
        } else {
            View decorView = window.getDecorView();
            int flags = decorView.getSystemUiVisibility() & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            decorView.setSystemUiVisibility(flags);
        }
    }

    private boolean isAllowedDownloadHost(String urlStr) {
        if (urlStr == null || urlStr.trim().isEmpty()) return false;
        try {
            URL u = new URL(urlStr);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost() != null ? u.getHost().toLowerCase(Locale.US) : "";
            return "github.com".equals(host)
                || "objects.githubusercontent.com".equals(host)
                || "release-assets.githubusercontent.com".equals(host);
        } catch (Exception e) {
            return false;
        }
    }

    private String getInstalledVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.0.0";
        } catch (Exception e) {
            return "1.0.0";
        }
    }

    private int compareVersions(String remote, String local) {
        String[] rParts = remote.replaceFirst("^v", "").split("\\.");
        String[] lParts = local.replaceFirst("^v", "").split("\\.");
        int len = Math.max(rParts.length, lParts.length);
        for (int i = 0; i < len; i++) {
            int r = i < rParts.length ? parseIntSafe(rParts[i]) : 0;
            int l = i < lParts.length ? parseIntSafe(lParts[i]) : 0;
            if (r != l) return Integer.compare(r, l);
        }
        return 0;
    }

    private int parseIntSafe(String s) {
        try {
            return Integer.parseInt(s.replaceAll("[^0-9]", ""));
        } catch (Exception e) {
            return 0;
        }
    }

    private void emitUpdateEvent(final JSONObject payload) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                        "window.__onUpdateStatus && window.__onUpdateStatus(" + payload.toString() + ");",
                        null
                    );
                }
            }
        });
    }

    private void installApkFile(final File apkFile) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!getPackageManager().canRequestPackageInstalls()) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("state", "permission");
                    emitUpdateEvent(obj);
                } catch (Exception ignored) {}
                return;
            }
        }
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    Uri contentUri = Uri.parse("content://" + getPackageName() + ApkFileProvider.AUTHORITY_SUFFIX + "/update.apk");
                    Intent intent = new Intent(Intent.ACTION_VIEW);
                    intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception e) {
                    try {
                        JSONObject err = new JSONObject();
                        err.put("state", "error");
                        err.put("message", "Unable to open installer");
                        emitUpdateEvent(err);
                    } catch (Exception ignored) {}
                }
            }
        });
    }

    public class UpdaterBridge {

        @JavascriptInterface
        public String getAppVersion() {
            return getInstalledVersionName();
        }

        @JavascriptInterface
        public void checkForUpdate(final boolean silent) {
            if (isUpdating) {
                if (!silent) {
                    try {
                        JSONObject busy = new JSONObject();
                        busy.put("state", "busy");
                        emitUpdateEvent(busy);
                    } catch (Exception ignored) {}
                }
                return;
            }
            isUpdating = true;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    HttpURLConnection conn = null;
                    try {
                        URL url = new URL(RELEASES_API);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setRequestMethod("GET");
                        conn.setConnectTimeout(6000);
                        conn.setReadTimeout(6000);
                        conn.setRequestProperty("Accept", "application/vnd.github+json");
                        conn.setRequestProperty("User-Agent", "OpenLinear-Android");

                        int code = conn.getResponseCode();
                        if (code != 200) {
                            throw new Exception("HTTP " + code);
                        }

                        BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                        StringBuilder sb = new StringBuilder();
                        String line;
                        while ((line = reader.readLine()) != null) {
                            sb.append(line);
                        }
                        reader.close();

                        JSONObject rel = new JSONObject(sb.toString());
                        String tag = rel.optString("tag_name", "");
                        String localVer = getInstalledVersionName();
                        String apkUrl = "";

                        JSONArray assets = rel.optJSONArray("assets");
                        if (assets != null) {
                            for (int i = 0; i < assets.length(); i++) {
                                JSONObject asset = assets.getJSONObject(i);
                                String name = asset.optString("name", "");
                                if (name.endsWith(".apk")) {
                                    apkUrl = asset.optString("browser_download_url", "");
                                    break;
                                }
                            }
                        }

                        JSONObject out = new JSONObject();
                        out.put("silent", silent);
                        out.put("current", localVer);
                        out.put("latest", tag.replaceFirst("^v", ""));
                        if (!apkUrl.isEmpty() && isAllowedDownloadHost(apkUrl) && compareVersions(tag, localVer) > 0) {
                            trustedApkUrl = apkUrl;
                            out.put("state", "available");
                            out.put("url", apkUrl);
                        } else {
                            trustedApkUrl = null;
                            out.put("state", "uptodate");
                        }
                        emitUpdateEvent(out);
                    } catch (Exception e) {
                        if (!silent) {
                            try {
                                JSONObject err = new JSONObject();
                                err.put("state", "error");
                                err.put("message", e.getMessage() != null ? e.getMessage() : "Offline");
                                emitUpdateEvent(err);
                            } catch (Exception ignored) {}
                        }
                    } finally {
                        if (conn != null) conn.disconnect();
                        isUpdating = false;
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void downloadAndInstall(final String apkUrl) {
            if (isUpdating) return;
            if (apkUrl == null || trustedApkUrl == null || !trustedApkUrl.equals(apkUrl) || !isAllowedDownloadHost(apkUrl)) {
                try {
                    JSONObject err = new JSONObject();
                    err.put("state", "error");
                    err.put("message", "Untrusted update URL");
                    emitUpdateEvent(err);
                } catch (Exception ignored) {}
                return;
            }
            isUpdating = true;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    HttpURLConnection conn = null;
                    File tmpFile = new File(getCacheDir(), "update.apk.tmp");
                    try {
                        String currentUrl = apkUrl;
                        int code = 0;
                        for (int hop = 0; hop < 5; hop++) {
                            if (conn != null) conn.disconnect();
                            URL url = new URL(currentUrl);
                            conn = (HttpURLConnection) url.openConnection();
                            conn.setInstanceFollowRedirects(false);
                            conn.setConnectTimeout(10000);
                            conn.setReadTimeout(15000);
                            conn.setRequestProperty("User-Agent", "OpenLinear-Android");
                            code = conn.getResponseCode();
                            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                                String next = conn.getHeaderField("Location");
                                if (!isAllowedDownloadHost(next)) {
                                    throw new Exception("Invalid redirect");
                                }
                                currentUrl = next;
                            } else {
                                break;
                            }
                        }
                        if (code != 200) {
                            throw new Exception("Download HTTP " + code);
                        }

                        int total = conn.getContentLength();
                        File outFile = new File(getCacheDir(), "update.apk");
                        byte[] buf = new byte[8192];
                        int read;
                        long downloaded = 0;
                        int lastPct = -1;
                        boolean validHeader = false;

                        try (InputStream in = conn.getInputStream();
                             FileOutputStream fos = new FileOutputStream(tmpFile)) {
                            while ((read = in.read(buf)) != -1) {
                                if (downloaded == 0 && read >= 2) {
                                    validHeader = (buf[0] == 0x50 && buf[1] == 0x4B);
                                }
                                fos.write(buf, 0, read);
                                downloaded += read;
                                if (total > 0) {
                                    int pct = (int) ((downloaded * 100L) / total);
                                    if (pct != lastPct && (pct % 5 == 0 || pct == 100)) {
                                        lastPct = pct;
                                        JSONObject p = new JSONObject();
                                        p.put("state", "downloading");
                                        p.put("progress", pct);
                                        emitUpdateEvent(p);
                                    }
                                }
                            }
                            fos.flush();
                        }

                        if (!validHeader || downloaded < 1024) {
                            throw new Exception("Invalid APK file");
                        }
                        if (outFile.exists()) outFile.delete();
                        if (!tmpFile.renameTo(outFile)) {
                            throw new Exception("Failed to stage APK");
                        }

                        JSONObject done = new JSONObject();
                        done.put("state", "ready");
                        emitUpdateEvent(done);
                        installApkFile(outFile);
                    } catch (Exception e) {
                        try {
                            JSONObject err = new JSONObject();
                            err.put("state", "error");
                            err.put("message", e.getMessage() != null ? e.getMessage() : "Download failed");
                            emitUpdateEvent(err);
                        } catch (Exception ignored) {}
                    } finally {
                        if (tmpFile.exists()) tmpFile.delete();
                        if (conn != null) conn.disconnect();
                        isUpdating = false;
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void openInstallSettings() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            }
        }

        @JavascriptInterface
        public void retryInstall() {
            File apkFile = new File(getCacheDir(), "update.apk");
            if (apkFile.exists()) {
                installApkFile(apkFile);
            }
        }
    }

    public class AndroidBridge {
        @JavascriptInterface
        public void saveFile(final String filename, final String mimeType, final String content) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingFileContent = content != null ? content : "";
                    String cleanMime = (mimeType != null && !mimeType.trim().isEmpty())
                        ? mimeType.split(";")[0].trim()
                        : "application/octet-stream";

                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(cleanMime);
                    intent.putExtra(
                        Intent.EXTRA_TITLE,
                        filename != null && !filename.trim().isEmpty() ? filename : "openlinear_export.json"
                    );

                    try {
                        startActivityForResult(intent, REQ_CREATE_DOCUMENT);
                    } catch (Exception e) {
                        pendingFileContent = null;
                        Toast.makeText(
                            MainActivity.this,
                            "Export failed: " + e.getMessage(),
                            Toast.LENGTH_SHORT
                        ).show();
                    }
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_CREATE_DOCUMENT) {
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null && pendingFileContent != null) {
                Uri uri = data.getData();
                try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                    if (out == null) {
                        throw new Exception("Unable to open output stream");
                    }
                    out.write(pendingFileContent.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    Toast.makeText(this, "Backup exported", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(
                        this,
                        "Export failed: " + (e.getMessage() != null ? e.getMessage() : "Write error"),
                        Toast.LENGTH_LONG
                    ).show();
                }
            }
            pendingFileContent = null;
            return;
        }

        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback != null) {
                Uri[] results = null;
                if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }

        super.onActivityResult(requestCode, resultCode, data);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                "(function(){return window.__onAndroidBack ? Boolean(window.__onAndroidBack()) : false;})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if ("true".equals(value)) return;
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            MainActivity.super.onBackPressed();
                        }
                    }
                }
            );
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
