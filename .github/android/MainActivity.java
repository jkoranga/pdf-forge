package com.jkoranga.pdfforge;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.util.*;

public final class MainActivity extends Activity {
    private static final String HOST = "pdf-forge-lac.vercel.app";
    private static final int REQ_FILE_PICK = 7;
    private static final int REQ_CAMERA_CAPTURE = 8;

    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private Uri pendingCameraUri;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        applySystemBars(true);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0b0d14"));
        setContentView(web);

        web.setOnApplyWindowInsetsListener((view, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets sys = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                );
                l = sys.left; t = sys.top; r = sys.right; b = sys.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft();
                t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight();
                b = insets.getSystemWindowInsetBottom();
            }
            view.setPadding(l, t, r, b);
            return insets;
        });

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");

        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> callback,
                FileChooserParams params
            ) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;

                boolean wantCapture = params.isCaptureEnabled();
                String[] accepts = params.getAcceptTypes();
                boolean imagesOnly = accepts != null && accepts.length > 0
                    && accepts[0] != null && accepts[0].startsWith("image/");

                if (wantCapture && imagesOnly) {
                    try {
                        String camName = "scan_" + System.currentTimeMillis() + ".jpg";
                        File dir = new File(getCacheDir(), "shared");
                        if (!dir.exists()) dir.mkdirs();
                        File f = new File(dir, camName);
                        f.createNewFile();
                        pendingCameraUri = ShareProvider.uriFor(camName);
                        Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        cam.putExtra(MediaStore.EXTRA_OUTPUT, pendingCameraUri);
                        cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivityForResult(cam, REQ_CAMERA_CAPTURE);
                        return true;
                    } catch (Exception ignored) {
                        // Fall through to standard file picker
                    }
                }

                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(imagesOnly ? "image/*" : "*/*")
                    .putExtra(
                        Intent.EXTRA_ALLOW_MULTIPLE,
                        params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE
                    );
                try {
                    startActivityForResult(pick, REQ_FILE_PICK);
                } catch (ActivityNotFoundException e) {
                    chooser.onReceiveValue(null);
                    chooser = null;
                    return false;
                }
                return true;
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!req.isForMainFrame() || isLocal(u)) return false;
                external(u);
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if (!isLocal(uri) || !"GET".equals(req.getMethod())) return null;
                String path = uri.getPath();
                if (path == null || path.contains("..") || path.startsWith("/api/")) return null;
                path = path.equals("/") ? "index.html" : path.substring(1);
                if (path.endsWith("/")) path = path.substring(0, path.length() - 1);
                if (!path.contains(".")) path += ".html";
                try {
                    return asset(path);
                } catch (IOException ignored) {
                    if (req.isForMainFrame()) {
                        try { return asset("index.html"); } catch (IOException missing) { return null; }
                    }
                    return null;
                }
            }
        });

        // Graceful download listener fallback for any plain <a href="https://...">
        web.setDownloadListener((url, ua, disposition, mime, size) -> {
            if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                external(Uri.parse(url));
            }
        });

        if (state == null || web.restoreState(state) == null) {
            web.loadUrl("https://" + HOST + "/");
        }
    }

    private void applySystemBars(boolean isDark) {
        Window w = getWindow();
        int bg = Color.parseColor(isDark ? "#0b0d14" : "#f4f6fb");
        w.setStatusBarColor(bg);
        w.setNavigationBarColor(bg);
        View decor = w.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= 23) {
            if (isDark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            if (isDark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            else flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
    }

    private boolean isLocal(Uri u) {
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost())
            && (u.getPort() == -1 || u.getPort() == 443);
    }

    private WebResourceResponse asset(String path) throws IOException {
        int dot = path.lastIndexOf('.');
        String ext = dot >= 0 ? path.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        switch (ext) {
            case "mjs":
            case "js": mime = "text/javascript"; break;
            case "css": mime = "text/css"; break;
            case "html": mime = "text/html"; break;
            case "json": mime = "application/json"; break;
            case "svg": mime = "image/svg+xml"; break;
            case "wasm": mime = "application/wasm"; break;
            case "png": mime = "image/png"; break;
            case "jpg":
            case "jpeg": mime = "image/jpeg"; break;
            case "webp": mime = "image/webp"; break;
        }
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");
        return new WebResourceResponse(
            mime == null ? "application/octet-stream" : mime,
            "utf-8",
            200,
            "OK",
            headers,
            getAssets().open("www/" + path)
        );
    }

    private void external(Uri uri) {
        if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); return; }
            catch (ActivityNotFoundException ignored) {}
        }
        Toast.makeText(this, "Open in browser for this action", Toast.LENGTH_SHORT).show();
    }

    private static String sanitizeName(String name) {
        if (name == null || name.trim().isEmpty()) return "pdfforge_output.pdf";
        return name.replaceAll("[\\\\/:*?\"<>|]+", "_").trim();
    }

    public final class AndroidBridge {
        @JavascriptInterface
        public boolean saveFile(String base64Data, String filename, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = sanitizeName(filename);
                String safeMime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;

                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    cv.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PDFForge");
                    cv.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri item = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (item == null) return false;
                    try (OutputStream os = getContentResolver().openOutputStream(item)) {
                        if (os == null) return false;
                        os.write(bytes);
                    }
                    cv.clear();
                    cv.put(MediaStore.Downloads.IS_PENDING, 0);
                    getContentResolver().update(item, cv, null, null);
                } else {
                    File dl = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "PDFForge");
                    if (!dl.exists()) dl.mkdirs();
                    File out = new File(dl, safeName);
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        fos.write(bytes);
                    }
                    MediaScannerConnection.scanFile(MainActivity.this, new String[]{out.getAbsolutePath()}, new String[]{safeMime}, null);
                }

                runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    "Saved to Downloads/PDFForge/" + safeName,
                    Toast.LENGTH_LONG
                ).show());
                return true;
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    "Save failed: " + e.getMessage(),
                    Toast.LENGTH_LONG
                ).show());
                return false;
            }
        }

        @JavascriptInterface
        public boolean shareFile(String base64Data, String filename, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = sanitizeName(filename);
                String safeMime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;

                File dir = new File(getCacheDir(), "shared");
                if (!dir.exists()) dir.mkdirs();
                File out = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write(bytes);
                }
                Uri contentUri = ShareProvider.uriFor(safeName);
                runOnUiThread(() -> {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType(safeMime);
                    send.putExtra(Intent.EXTRA_STREAM, contentUri);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(send, "Share " + safeName));
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openFile(String base64Data, String filename, String mimeType) {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = sanitizeName(filename);
                String safeMime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;

                File dir = new File(getCacheDir(), "shared");
                if (!dir.exists()) dir.mkdirs();
                File out = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write(bytes);
                }
                Uri contentUri = ShareProvider.uriFor(safeName);
                runOnUiThread(() -> {
                    Intent view = new Intent(Intent.ACTION_VIEW);
                    view.setDataAndType(contentUri, safeMime);
                    view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    try {
                        startActivity(Intent.createChooser(view, "Open " + safeName));
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No app installed to open this file type", Toast.LENGTH_SHORT).show();
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void setTheme(boolean isDark) {
            runOnUiThread(() -> {
                applySystemBars(isDark);
                if (web != null) web.setBackgroundColor(Color.parseColor(isDark ? "#0b0d14" : "#f4f6fb"));
            });
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v == null || !v.hasVibrator()) return;
                if (Build.VERSION.SDK_INT >= 26) {
                    v.vibrate(VibrationEffect.createOneShot(Math.min(60, Math.max(5, ms)), VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    v.vibrate(Math.min(60, Math.max(5, ms)));
                }
            } catch (Exception ignored) {}
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (chooser == null) return;

        Uri[] files = null;
        if (code == REQ_CAMERA_CAPTURE) {
            if (result == RESULT_OK && pendingCameraUri != null) {
                files = new Uri[]{pendingCameraUri};
            }
            pendingCameraUri = null;
        } else if (code == REQ_FILE_PICK) {
            if (result == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null) {
                    files = new Uri[clip.getItemCount()];
                    for (int i = 0; i < files.length; i++) files[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    files = new Uri[]{data.getData()};
                }
            }
        } else {
            return;
        }

        chooser.onReceiveValue(files);
        chooser = null;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
