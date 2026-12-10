#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'src-tauri/gen/android');
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
const resXmlDir = path.join(androidRoot, 'app/src/main/res/xml');
const javaRoot = path.join(androidRoot, 'app/src/main/java');

const DEFAULT_FILE_PROVIDER_XML_NAME = 'linen_file_paths';
const DEFAULT_FILE_PROVIDER_AUTHORITY = '${applicationId}.fileprovider';

function findFileRecursive(dir, targetName) {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFileRecursive(full, targetName);
      if (found) return found;
    } else if (entry.name === targetName) {
      return full;
    }
  }
  return null;
}

function ensureFileProviderPathsXml(xmlName) {
  fs.mkdirSync(resXmlDir, { recursive: true });
  const xmlPath = path.join(resXmlDir, `${xmlName}.xml`);

  if (!fs.existsSync(xmlPath)) {
    const freshXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <files-path name="linen_files" path="." />
    <cache-path name="linen_cache" path="." />
</paths>
`;
    fs.writeFileSync(xmlPath, freshXml, 'utf8');
    console.log(`[patch-android] Created FileProvider paths XML: ${xmlPath}`);
    return;
  }

  let xml = fs.readFileSync(xmlPath, 'utf8');
  const needsFilesPath = !xml.includes('name="linen_files"');
  const needsCachePath = !xml.includes('name="linen_cache"');

  if (!needsFilesPath && !needsCachePath) {
    console.log(`[patch-android] FileProvider paths XML already up-to-date: ${xmlPath}`);
    return;
  }

  const additions = [];
  if (needsFilesPath) {
    additions.push('    <files-path name="linen_files" path="." />');
  }
  if (needsCachePath) {
    additions.push('    <cache-path name="linen_cache" path="." />');
  }

  if (/<\/paths\s*>/.test(xml)) {
    xml = xml.replace(/<\/paths\s*>/, `${additions.join('\n')}\n</paths>`);
  } else if (/<paths\b([^>]*)\/>/.test(xml)) {
    xml = xml.replace(/<paths\b([^>]*)\/>/, `<paths$1>\n${additions.join('\n')}\n</paths>`);
  } else {
    xml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
${additions.join('\n')}
</paths>
`;
  }

  fs.writeFileSync(xmlPath, xml, 'utf8');
  console.log(`[patch-android] Merged LinenMail FileProvider paths into ${xmlPath}`);
}

function patchManifest() {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  let changed = false;

  const internetPermRe =
    /(<uses-permission\b[^>]*android:name="android\.permission\.INTERNET"[^>]*\/>)/;

  if (!manifest.includes('android.permission.ACCESS_NETWORK_STATE')) {
    if (internetPermRe.test(manifest)) {
      manifest = manifest.replace(
        internetPermRe,
        '$1\n    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />'
      );
    } else {
      manifest = manifest.replace(
        /(<application\b)/,
        '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n\n    $1'
      );
    }
    changed = true;
  }

  if (!manifest.includes('android.permission.REQUEST_INSTALL_PACKAGES')) {
    if (internetPermRe.test(manifest)) {
      manifest = manifest.replace(
        internetPermRe,
        '$1\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />'
      );
    } else {
      manifest = manifest.replace(
        /(<application\b)/,
        '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n\n    $1'
      );
    }
    changed = true;
  }

  if (!manifest.includes('android:windowSoftInputMode=')) {
    manifest = manifest.replace(
      /(<activity\b[^>]*android:name="\.MainActivity")/,
      '$1\n            android:windowSoftInputMode="adjustResize"'
    );
    changed = true;
  }

  // Idempotent FileProvider configuration without Manifest Merger conflicts
  let fileProviderXmlName = DEFAULT_FILE_PROVIDER_XML_NAME;
  let fileProviderAuthorityPattern = DEFAULT_FILE_PROVIDER_AUTHORITY;

  const providerBlockRe = /<provider\b[\s\S]*?(?:<\/provider>|\/>)/g;
  const providerMatches = manifest.match(providerBlockRe) || [];
  const existingFileProvider = providerMatches.find((block) =>
    /android:name="androidx\.core\.content\.FileProvider"/.test(block)
  );

  if (existingFileProvider) {
    const authMatch = existingFileProvider.match(/android:authorities="([^"]+)"/);
    if (authMatch && authMatch[1].trim()) {
      fileProviderAuthorityPattern = authMatch[1].trim();
    }

    const metaDataMatch = existingFileProvider.match(
      /<meta-data\b[^>]*android:name="android\.support\.FILE_PROVIDER_PATHS"[^>]*\/>/
    );
    const resourceMatch = metaDataMatch
      ? metaDataMatch[0].match(/android:resource="@xml\/([a-zA-Z0-9_]+)"/)
      : existingFileProvider.match(/android:resource="@xml\/([a-zA-Z0-9_]+)"/);

    if (resourceMatch && resourceMatch[1]) {
      fileProviderXmlName = resourceMatch[1];
    } else {
      const metaTag = `            <meta-data\n                android:name="android.support.FILE_PROVIDER_PATHS"\n                android:resource="@xml/${DEFAULT_FILE_PROVIDER_XML_NAME}" />`;
      const updatedProvider = existingFileProvider.endsWith('/>')
        ? existingFileProvider.replace(/\/>$/, `>\n${metaTag}\n        </provider>`)
        : existingFileProvider.replace(/<\/provider>/, `${metaTag}\n        </provider>`);
      manifest = manifest.replace(existingFileProvider, updatedProvider);
      changed = true;
    }

    console.log(
      `[patch-android] Reusing existing FileProvider (authorities=${fileProviderAuthorityPattern}, resource=@xml/${fileProviderXmlName})`
    );
  } else {
    const providerSnippet = `        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="${DEFAULT_FILE_PROVIDER_AUTHORITY}"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/${DEFAULT_FILE_PROVIDER_XML_NAME}" />
        </provider>`;

    if (!/<\/application\s*>/.test(manifest)) {
      throw new Error('Could not locate </application> tag in AndroidManifest.xml');
    }
    manifest = manifest.replace(/<\/application\s*>/, `${providerSnippet}\n    </application>`);
    changed = true;
    console.log(
      `[patch-android] Injected FileProvider into AndroidManifest.xml (resource=@xml/${DEFAULT_FILE_PROVIDER_XML_NAME})`
    );
  }

  ensureFileProviderPathsXml(fileProviderXmlName);

  if (changed) {
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log(`[patch-android] Patched ${manifestPath}`);
  } else {
    console.log(`[patch-android] Manifest already patched: ${manifestPath}`);
  }

  return { fileProviderAuthorityPattern };
}

function buildKotlinAuthorityExpression(pattern) {
  const raw = (pattern || DEFAULT_FILE_PROVIDER_AUTHORITY).trim();
  const escapeKotlinStr = (s) =>
    s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$');
  if (raw.includes('${applicationId}')) {
    const parts = raw.split('${applicationId}').map(escapeKotlinStr);
    return `"${parts.join('${applicationContext.packageName}')}"`;
  }
  return `"${escapeKotlinStr(raw)}"`;
}

function patchMainActivity(fileProviderAuthorityPattern) {
  const mainActivityPath = findFileRecursive(javaRoot, 'MainActivity.kt');
  if (!mainActivityPath) {
    throw new Error(`MainActivity.kt not found under ${javaRoot}`);
  }

  const existing = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = existing.match(/^\s*package\s+([a-zA-Z0-9_.]+)/m);
  const pkgName = pkgMatch ? pkgMatch[1] : 'cn.linenmail.desktop';
  const authorityExpr = buildKotlinAuthorityExpression(fileProviderAuthorityPattern);

  const patched = `package ${pkgName}

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.Locale

class MainActivity : TauriActivity() {
  @Volatile
  private var updaterBridgeAttached = false

  @Volatile
  private var pendingInstallApkPath: String? = null

  private fun findWebView(root: View?): WebView? {
    if (root is WebView) return root
    if (root is ViewGroup) {
      for (i in 0 until root.childCount) {
        val found = findWebView(root.getChildAt(i))
        if (found != null) return found
      }
    }
    return null
  }

  private fun attachUpdaterBridge(webView: WebView) {
    if (updaterBridgeAttached) return
    updaterBridgeAttached = true
    webView.addJavascriptInterface(AndroidUpdaterBridge(), "LinenAndroidUpdater")
  }

  private fun buildBridgeJson(status: String, message: String): String {
    return JSONObject()
      .put("status", status)
      .put("message", message)
      .toString()
  }

  private fun resolveTrustedApkFile(rawPath: String): File? {
    val trimmed = rawPath.trim()
    if (trimmed.isEmpty()) return null
    val candidate = try {
      File(trimmed).canonicalFile
    } catch (_: IOException) {
      return null
    }
    if (!candidate.exists() || !candidate.isFile) return null
    if (!candidate.name.lowercase(Locale.ROOT).endsWith(".apk")) return null
    if (candidate.parentFile?.name != "updates") return null

    val appDataDir = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      applicationContext.dataDir
    } else {
      applicationContext.applicationInfo?.dataDir?.let { File(it) }
    }
    val allowedRoots = listOfNotNull(
      runCatching { appDataDir?.canonicalPath }.getOrNull(),
      runCatching { applicationContext.filesDir.canonicalPath }.getOrNull(),
      runCatching { applicationContext.cacheDir.canonicalPath }.getOrNull()
    )
    val targetPath = candidate.path
    val isAllowed = allowedRoots.any { root ->
      val prefix = if (root.endsWith(File.separator)) root else "$root\${File.separator}"
      targetPath.startsWith(prefix)
    }
    return if (isAllowed) candidate else null
  }

  private fun resolveApkContentUri(apkFile: File): Uri {
    val authority = ${authorityExpr}
    return try {
      FileProvider.getUriForFile(this@MainActivity, authority, apkFile)
    } catch (_: IllegalArgumentException) {
      val fallbackDir = File(applicationContext.cacheDir, "updates")
      if (!fallbackDir.exists()) {
        fallbackDir.mkdirs()
      }
      val fallbackFile = File(fallbackDir, "linenmail-install.apk")
      if (apkFile.canonicalFile != fallbackFile.canonicalFile) {
        apkFile.copyTo(fallbackFile, overwrite = true)
      }
      FileProvider.getUriForFile(this@MainActivity, authority, fallbackFile)
    }
  }

  private fun buildInstallIntent(apkFile: File): Intent {
    val apkUri = resolveApkContentUri(apkFile)
    return Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(apkUri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
  }

  private fun startInstallIntentOnUiThread(installIntent: Intent) {
    runOnUiThread {
      try {
        startActivity(installIntent)
      } catch (_: ActivityNotFoundException) {
        // System package installer unavailable on this ROM
      } catch (_: SecurityException) {
        // Permission denied by ROM policy
      } catch (_: Exception) {
        // Prevent unhandled crash on install trigger
      }
    }
  }

  private fun launchApkInstaller(apkFile: File) {
    val installIntent = buildInstallIntent(apkFile)
    startInstallIntentOnUiThread(installIntent)
  }

  private inner class AndroidUpdaterBridge {
    @JavascriptInterface
    fun installApk(apkPath: String): String {
      return try {
        val targetFile = resolveTrustedApkFile(apkPath)
          ?: return buildBridgeJson("error", "拒绝安装非受信任目录的 APK 文件")

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
          pendingInstallApkPath = targetFile.absolutePath
          val settingsIntent = Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:$packageName")
          ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          runOnUiThread {
            try {
              startActivity(settingsIntent)
            } catch (_: Exception) {
              runCatching {
                startActivity(
                  Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:$packageName")
                  ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                  }
                )
              }
            }
          }
          return buildBridgeJson(
            "needs_permission",
            "请在系统设置中开启“允许来自此来源的应用”，返回素笺后将自动拉起安装器"
          )
        }

        val installIntent = buildInstallIntent(targetFile)
        startInstallIntentOnUiThread(installIntent)
        buildBridgeJson("launched", "已调起系统安装器，请按提示完成更新")
      } catch (e: ActivityNotFoundException) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "请尝试手动安装"
        buildBridgeJson("error", "未找到 Android 系统安装器：$detail")
      } catch (e: SecurityException) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "请检查未知来源应用权限"
        buildBridgeJson("error", "系统拒绝了安装权限：$detail")
      } catch (e: IllegalArgumentException) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "FileProvider 路径解析失败"
        buildBridgeJson("error", "准备安装 URI 失败：$detail")
      } catch (e: IOException) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "请重新下载后重试"
        buildBridgeJson("error", "准备安装文件失败：$detail")
      } catch (e: Exception) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "请尝试手动下载安装"
        buildBridgeJson("error", "调起系统安装器失败：$detail")
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    attachUpdaterBridge(webView)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val linenSurfaceColor = Color.parseColor("#FFF8F6")
    WindowCompat.setDecorFitsSystemWindows(window, false)
    window.decorView.setBackgroundColor(linenSurfaceColor)

    @Suppress("DEPRECATION")
    run {
      window.statusBarColor = Color.TRANSPARENT
      window.navigationBarColor = Color.TRANSPARENT
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes = window.attributes.apply {
        layoutInDisplayCutoutMode =
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isNavigationBarContrastEnforced = false
    }

    val insetsController = WindowInsetsControllerCompat(window, window.decorView)
    insetsController.isAppearanceLightStatusBars = true
    insetsController.isAppearanceLightNavigationBars = true

    val contentView = findViewById<View>(android.R.id.content)
    contentView.setBackgroundColor(linenSurfaceColor)

    ViewCompat.setOnApplyWindowInsetsListener(contentView) { view, windowInsets ->
      val systemBars = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
      val bottomInset = maxOf(systemBars.bottom, ime.bottom)
      view.setPadding(systemBars.left, systemBars.top, systemBars.right, bottomInset)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(contentView)

    // Fallback attachment for WebView instances initialized after onCreate
    window.decorView.post {
      findWebView(findViewById(android.R.id.content))?.let { webView ->
        attachUpdaterBridge(webView)
      }
    }

    // Route Android edge-swipe & hardware Back events into the WebView navigation stack
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val webView = findWebView(findViewById(android.R.id.content))
        if (webView == null) {
          moveTaskToBack(true)
          return
        }
        webView.evaluateJavascript(
          "(function(){ try { return typeof window.__linenHandleAndroidBack === 'function' ? window.__linenHandleAndroidBack() : 'exit'; } catch(e) { return 'exit'; } })()"
        ) { rawResult ->
          val result = rawResult?.trim()?.trim('"')
          if (result == "exit") {
            moveTaskToBack(true)
          }
        }
      }
    })
  }

  override fun onResume() {
    super.onResume()
    val pendingPath = pendingInstallApkPath
    pendingInstallApkPath = null
    if (pendingPath != null) {
      val canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
        packageManager.canRequestPackageInstalls()
      if (canInstall) {
        val targetFile = resolveTrustedApkFile(pendingPath)
        if (targetFile != null) {
          try {
            launchApkInstaller(targetFile)
          } catch (_: Exception) {
            // Never crash if installer cannot be started upon resume
          }
        }
      }
    }
  }
}
`;

  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log(
    `[patch-android] Patched ${mainActivityPath} with WindowInsets, cutout safe-area, Android back-gesture bridge & LinenAndroidUpdater`
  );
}

const { fileProviderAuthorityPattern } = patchManifest();
patchMainActivity(fileProviderAuthorityPattern);
