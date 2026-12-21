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

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class MainActivity : TauriActivity() {
  private val backupMaxBytes = 16 * 1024 * 1024

  @Volatile
  private var updaterBridgeAttached = false

  @Volatile
  private var backupBridgeAttached = false

  @Volatile
  private var pendingInstallApkPath: String? = null

  @Volatile
  private var backupPickInFlight = false

  @Volatile
  private var backupPickIoActive = false

  @Volatile
  private var backupSaveInFlight = false

  @Volatile
  private var backupSaveIoActive = false

  @Volatile
  private var pendingSaveFileName: String? = null

  @Volatile
  private var pendingSaveBytes: ByteArray? = null

  @Volatile
  private var webViewRef: WebView? = null

  private val backupPickToken = AtomicLong(0L)
  private val backupSaveToken = AtomicLong(0L)
  private val backupShareInFlight = AtomicBoolean(false)
  private var backupPickLauncher: ActivityResultLauncher<Intent>? = null
  private var backupSaveLauncher: ActivityResultLauncher<Intent>? = null
  private val backupIoExecutor = Executors.newSingleThreadExecutor()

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

  private fun attachNativeBridges(webView: WebView) {
    webViewRef = webView
    if (!updaterBridgeAttached) {
      updaterBridgeAttached = true
      webView.addJavascriptInterface(AndroidUpdaterBridge(), "LinenAndroidUpdater")
    }
    if (!backupBridgeAttached) {
      backupBridgeAttached = true
      webView.addJavascriptInterface(AndroidBackupBridge(), "LinenAndroidBackup")
    }
  }

  private fun buildBridgeJson(status: String, message: String): String {
    return JSONObject()
      .put("status", status)
      .put("message", message)
      .toString()
  }

  private fun dispatchBackupJsCallback(callbackName: String, payload: JSONObject) {
    val serialized = payload
      .toString()
      .replace("\\u2028", "\\\\u2028")
      .replace("\\u2029", "\\\\u2029")
    val script =
      "(function(){ try { if (typeof window.$callbackName === 'function') { window.$callbackName($serialized); } } catch(_e) {} })();"
    runOnUiThread {
      val webView = webViewRef ?: findWebView(findViewById(android.R.id.content))
      webView?.post {
        webView.evaluateJavascript(script, null)
      }
    }
  }

  private fun sanitizeBackupFileName(rawName: String?): String {
    val base = (rawName ?: "")
      .substringAfterLast('/')
      .substringAfterLast('\\\\')
      .trim()
    val sb = StringBuilder()
    for (ch in base) {
      if (ch.isLetterOrDigit() || ch == '.' || ch == '-' || ch == '_') {
        sb.append(ch)
      } else if (ch == ' ') {
        sb.append('-')
      }
    }
    var cleaned = sb.toString().trim('.', '-', '_')
    if (cleaned.isEmpty()) {
      cleaned = "linenmail-backup"
    }
    if (cleaned.length > 96) {
      cleaned = cleaned.substring(0, 96)
    }
    if (!cleaned.lowercase(Locale.ROOT).endsWith(".linenbackup")) {
      cleaned = "$cleaned.linenbackup"
    }
    return cleaned
  }

  private fun queryUriDisplayName(uri: Uri): String? {
    return try {
      contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
          val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (idx >= 0) {
            cursor.getString(idx)?.takeIf { it.isNotBlank() }
          } else {
            null
          }
        } else {
          null
        }
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun readPickedBackupUriOnIoThread(uri: Uri, token: Long) {
    backupPickIoActive = true
    try {
      backupIoExecutor.execute {
        try {
          val displayName = queryUriDisplayName(uri) ?: "backup.linenbackup"
          val inputStream = contentResolver.openInputStream(uri)
          if (inputStream == null) {
            dispatchBackupJsCallback(
              "__linenOnAndroidBackupPicked",
              JSONObject()
                .put("status", "error")
                .put("message", "无法读取所选文件，请确认文件管理器已授权访问")
            )
            return@execute
          }

          val rawBytes = inputStream.use { input ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16384)
            var total = 0
            while (true) {
              val read = input.read(buf)
              if (read == -1) break
              total += read
              if (total > backupMaxBytes) {
                dispatchBackupJsCallback(
                  "__linenOnAndroidBackupPicked",
                  JSONObject()
                    .put("status", "error")
                    .put("message", "备份文件体积超过 16 MB 上限，已拒绝读取")
                )
                return@execute
              }
              out.write(buf, 0, read)
            }
            out.toByteArray()
          }

          val contentText = StandardCharsets.UTF_8
            .newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(rawBytes))
            .toString()

          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject()
              .put("status", "ok")
              .put("fileName", displayName)
              .put("content", contentText)
          )
        } catch (_: CharacterCodingException) {
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject()
              .put("status", "error")
              .put("message", "所选文件不是有效的 UTF-8 素笺备份文本，请确认选择了 .linenbackup 文件")
          )
        } catch (_: OutOfMemoryError) {
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject()
              .put("status", "error")
              .put("message", "文件过大导致读取受限，请确认备份文件未超过 16 MB")
          )
        } catch (e: SecurityException) {
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "系统拒绝访问该文件"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject()
              .put("status", "error")
              .put("message", "无权限读取所选文件：$detail")
          )
        } catch (e: IOException) {
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "请重新选择备份文件"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject()
              .put("status", "error")
              .put("message", "读取备份文件失败：$detail")
          )
        } catch (e: Exception) {
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "请改用粘贴加密文本恢复"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject()
              .put("status", "error")
              .put("message", "读取备份文件异常：$detail")
          )
        } finally {
          if (backupPickToken.get() == token) {
            backupPickIoActive = false
            backupPickInFlight = false
          }
        }
      }
    } catch (_: RejectedExecutionException) {
      if (backupPickToken.get() == token) {
        backupPickIoActive = false
        backupPickInFlight = false
      }
      dispatchBackupJsCallback(
        "__linenOnAndroidBackupPicked",
        JSONObject()
          .put("status", "error")
          .put("message", "文件读取服务正在重置，请重新选择备份文件")
      )
    }
  }

  private fun writeBackupUriOnIoThread(
    uri: Uri,
    targetBytes: ByteArray,
    fallbackFileName: String,
    token: Long
  ) {
    backupSaveIoActive = true
    try {
      backupIoExecutor.execute {
        try {
          val outputStream = try {
            contentResolver.openOutputStream(uri, "wt")
          } catch (_: Exception) {
            null
          } ?: contentResolver.openOutputStream(uri)

          if (outputStream == null) {
            dispatchBackupJsCallback(
              "__linenOnAndroidBackupSaved",
              JSONObject()
                .put("status", "error")
                .put("message", "无法写入目标保存位置，请改用「系统分享备份文件」")
            )
            return@execute
          }

          outputStream.use { out ->
            out.write(targetBytes)
            out.flush()
          }

          val savedName = queryUriDisplayName(uri) ?: fallbackFileName
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupSaved",
            JSONObject()
              .put("status", "saved")
              .put("fileName", savedName)
          )
        } catch (e: SecurityException) {
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "目标目录不可写"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupSaved",
            JSONObject()
              .put("status", "error")
              .put("message", "无权限写入所选位置：$detail")
          )
        } catch (e: IOException) {
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "请检查可用存储空间"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupSaved",
            JSONObject()
              .put("status", "error")
              .put("message", "写入备份文件失败：$detail")
          )
        } catch (e: Exception) {
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "请改用系统分享"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupSaved",
            JSONObject()
              .put("status", "error")
              .put("message", "保存备份文件异常：$detail")
          )
        } finally {
          if (backupSaveToken.get() == token) {
            backupSaveIoActive = false
            backupSaveInFlight = false
          }
        }
      }
    } catch (_: RejectedExecutionException) {
      if (backupSaveToken.get() == token) {
        backupSaveIoActive = false
        backupSaveInFlight = false
      }
      dispatchBackupJsCallback(
        "__linenOnAndroidBackupSaved",
        JSONObject()
          .put("status", "error")
          .put("message", "文件保存服务正在重置，请重试或改用系统分享")
      )
    }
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

  private inner class AndroidBackupBridge {
    @JavascriptInterface
    fun resetPendingState(): String {
      if (!backupPickIoActive) {
        backupPickToken.incrementAndGet()
        backupPickInFlight = false
      }
      if (!backupSaveIoActive) {
        backupSaveToken.incrementAndGet()
        backupSaveInFlight = false
        pendingSaveBytes = null
        pendingSaveFileName = null
      }
      backupShareInFlight.set(false)
      return buildBridgeJson("ok", "ok")
    }

    @JavascriptInterface
    fun pickBackupFile(): String {
      if (backupPickInFlight) {
        return buildBridgeJson("busy", "正在打开系统文件选择器，请稍候")
      }
      val launcher = backupPickLauncher
        ?: return buildBridgeJson("error", "系统文件选择器尚未就绪，请稍后重试")

      val token = backupPickToken.incrementAndGet()
      backupPickIoActive = false
      backupPickInFlight = true
      runOnUiThread {
        try {
          val openDocIntent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
          }
          launcher.launch(openDocIntent)
        } catch (_: ActivityNotFoundException) {
          try {
            val fallbackIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
              addCategory(Intent.CATEGORY_OPENABLE)
              type = "*/*"
            }
            launcher.launch(Intent.createChooser(fallbackIntent, "选择素笺加密备份文件"))
          } catch (e: Exception) {
            if (backupPickToken.get() == token) {
              backupPickInFlight = false
            }
            val detail = e.message?.takeIf { it.isNotBlank() } ?: "未找到可用的文件管理器"
            dispatchBackupJsCallback(
              "__linenOnAndroidBackupPicked",
              JSONObject()
                .put("status", "launch_error")
                .put("message", "无法调起系统文件选择器：$detail")
            )
          }
        } catch (e: Exception) {
          if (backupPickToken.get() == token) {
            backupPickInFlight = false
          }
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "请稍后重试"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject()
              .put("status", "launch_error")
              .put("message", "调起系统文件选择器失败：$detail")
          )
        }
      }
      return buildBridgeJson("launched", "正在打开系统文件选择器")
    }

    @JavascriptInterface
    fun saveBackupFile(fileName: String, content: String): String {
      if (backupSaveInFlight) {
        return buildBridgeJson("busy", "正在打开系统保存对话框，请稍候")
      }
      val bytes = content.toByteArray(StandardCharsets.UTF_8)
      if (bytes.isEmpty()) {
        return buildBridgeJson("error", "备份内容为空，无法保存")
      }
      if (bytes.size > backupMaxBytes) {
        return buildBridgeJson("error", "备份内容体积超过 16 MB 上限，已拒绝保存")
      }
      val launcher = backupSaveLauncher
        ?: return buildBridgeJson("error", "系统保存对话框尚未就绪，请稍后重试")

      val safeName = sanitizeBackupFileName(fileName)
      val token = backupSaveToken.incrementAndGet()
      pendingSaveFileName = safeName
      pendingSaveBytes = bytes
      backupSaveIoActive = false
      backupSaveInFlight = true

      runOnUiThread {
        try {
          val createDocIntent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
            putExtra(Intent.EXTRA_TITLE, safeName)
          }
          launcher.launch(createDocIntent)
        } catch (_: ActivityNotFoundException) {
          if (backupSaveToken.get() == token) {
            pendingSaveBytes = null
            pendingSaveFileName = null
            backupSaveInFlight = false
          }
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupSaved",
            JSONObject()
              .put("status", "error")
              .put("message", "当前系统不支持直接另存为文件，请点击「系统分享备份文件」或「复制加密备份文本」")
          )
        } catch (e: Exception) {
          if (backupSaveToken.get() == token) {
            pendingSaveBytes = null
            pendingSaveFileName = null
            backupSaveInFlight = false
          }
          val detail = e.message?.takeIf { it.isNotBlank() } ?: "请改用系统分享"
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupSaved",
            JSONObject()
              .put("status", "error")
              .put("message", "无法调起系统保存对话框：$detail")
          )
        }
      }
      return buildBridgeJson("launched", "请选择保存位置")
    }

    @JavascriptInterface
    fun shareBackupFile(fileName: String, content: String): String {
      if (!backupShareInFlight.compareAndSet(false, true)) {
        return buildBridgeJson("busy", "正在调起系统分享面板，请稍候")
      }
      var handedOffToUi = false
      return try {
        val bytes = content.toByteArray(StandardCharsets.UTF_8)
        if (bytes.isEmpty()) {
          return buildBridgeJson("error", "备份内容为空，无法分享")
        }
        if (bytes.size > backupMaxBytes) {
          return buildBridgeJson("error", "备份内容体积超过 16 MB 上限，无法分享")
        }

        val safeName = sanitizeBackupFileName(fileName)
        val backupsDir = File(applicationContext.cacheDir, "backups")
        if (!backupsDir.exists()) {
          backupsDir.mkdirs()
        }
        // Keep cache tidy by removing older temporary share files
        backupsDir.listFiles()?.forEach { existing ->
          if (existing.isFile && existing.name != safeName) {
            runCatching { existing.delete() }
          }
        }

        val targetFile = File(backupsDir, safeName)
        targetFile.writeBytes(bytes)

        val authority = ${authorityExpr}
        val contentUri = FileProvider.getUriForFile(this@MainActivity, authority, targetFile)
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
          type = "application/octet-stream"
          putExtra(Intent.EXTRA_STREAM, contentUri)
          putExtra(Intent.EXTRA_SUBJECT, safeName)
          putExtra(Intent.EXTRA_TITLE, safeName)
          clipData = ClipData.newRawUri(safeName, contentUri)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(sendIntent, "分享素笺加密备份文件").apply {
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        handedOffToUi = true
        runOnUiThread {
          try {
            startActivity(chooser)
            dispatchBackupJsCallback(
              "__linenOnAndroidBackupShared",
              JSONObject()
                .put("status", "launched")
                .put("fileName", safeName)
                .put("message", "已调起系统分享面板")
            )
          } catch (_: ActivityNotFoundException) {
            dispatchBackupJsCallback(
              "__linenOnAndroidBackupShared",
              JSONObject()
                .put("status", "error")
                .put("message", "当前系统未找到可用的分享应用，请改用「保存 .linenbackup 文件」或「复制加密备份文本」")
            )
          } catch (e: SecurityException) {
            val detail = e.message?.takeIf { it.isNotBlank() } ?: "系统拒绝拉起分享面板"
            dispatchBackupJsCallback(
              "__linenOnAndroidBackupShared",
              JSONObject()
                .put("status", "error")
                .put("message", "系统拒绝了文件分享权限：$detail")
            )
          } catch (e: Exception) {
            val detail = e.message?.takeIf { it.isNotBlank() } ?: "请改用保存文件或复制加密文本"
            dispatchBackupJsCallback(
              "__linenOnAndroidBackupShared",
              JSONObject()
                .put("status", "error")
                .put("message", "调起系统分享失败：$detail")
            )
          } finally {
            backupShareInFlight.set(false)
          }
        }

        JSONObject()
          .put("status", "launching")
          .put("fileName", safeName)
          .put("message", "正在调起系统分享面板")
          .toString()
      } catch (e: IllegalArgumentException) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "FileProvider 路径解析失败"
        buildBridgeJson("error", "准备分享文件失败：$detail")
      } catch (e: IOException) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "请检查可用存储空间"
        buildBridgeJson("error", "写入临时分享文件失败：$detail")
      } catch (e: Exception) {
        val detail = e.message?.takeIf { it.isNotBlank() } ?: "请改用保存文件或复制加密文本"
        buildBridgeJson("error", "调起系统分享失败：$detail")
      } finally {
        if (!handedOffToUi) {
          backupShareInFlight.set(false)
        }
      }
    }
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
    attachNativeBridges(webView)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    // Register independent SAF launchers strictly before STARTED state (never reuse WryActivity.activityLauncher)
    backupPickLauncher = registerForActivityResult(
      ActivityResultContracts.StartActivityForResult()
    ) { result ->
      val token = backupPickToken.get()
      val pickedUri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
      if (pickedUri == null) {
        backupPickIoActive = false
        backupPickInFlight = false
        dispatchBackupJsCallback(
          "__linenOnAndroidBackupPicked",
          JSONObject().put("status", "cancelled")
        )
        return@registerForActivityResult
      }
      readPickedBackupUriOnIoThread(pickedUri, token)
    }

    backupSaveLauncher = registerForActivityResult(
      ActivityResultContracts.StartActivityForResult()
    ) { result ->
      val token = backupSaveToken.get()
      val targetBytes = pendingSaveBytes
      val targetName = pendingSaveFileName ?: "linenmail-backup.linenbackup"
      pendingSaveBytes = null
      pendingSaveFileName = null

      val targetUri = if (result.resultCode == Activity.RESULT_OK) result.data?.data else null
      if (targetUri == null) {
        backupSaveIoActive = false
        backupSaveInFlight = false
        dispatchBackupJsCallback(
          "__linenOnAndroidBackupSaved",
          JSONObject().put("status", "cancelled")
        )
        return@registerForActivityResult
      }
      if (targetBytes == null) {
        backupSaveIoActive = false
        backupSaveInFlight = false
        dispatchBackupJsCallback(
          "__linenOnAndroidBackupSaved",
          JSONObject()
            .put("status", "error")
            .put("message", "待保存的备份内容已失效，请重新生成后重试")
        )
        return@registerForActivityResult
      }
      writeBackupUriOnIoThread(targetUri, targetBytes, targetName, token)
    }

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
        attachNativeBridges(webView)
      }
    }

    // Route Android edge-swipe & hardware Back events into the WebView navigation stack
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val webView = webViewRef ?: findWebView(findViewById(android.R.id.content))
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
    // Recover gracefully if an exotic ROM/container swallowed the SAF Intent without firing ActivityResult
    if (backupPickInFlight && !backupPickIoActive) {
      val observedToken = backupPickToken.get()
      window.decorView.postDelayed({
        if (
          !isFinishing &&
          !isDestroyed &&
          hasWindowFocus() &&
          backupPickInFlight &&
          !backupPickIoActive &&
          backupPickToken.get() == observedToken
        ) {
          backupPickInFlight = false
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupPicked",
            JSONObject().put("status", "cancelled")
          )
        }
      }, 1200L)
    }

    if (backupSaveInFlight && !backupSaveIoActive) {
      val observedToken = backupSaveToken.get()
      window.decorView.postDelayed({
        if (
          !isFinishing &&
          !isDestroyed &&
          hasWindowFocus() &&
          backupSaveInFlight &&
          !backupSaveIoActive &&
          backupSaveToken.get() == observedToken
        ) {
          backupSaveInFlight = false
          pendingSaveBytes = null
          pendingSaveFileName = null
          dispatchBackupJsCallback(
            "__linenOnAndroidBackupSaved",
            JSONObject().put("status", "cancelled")
          )
        }
      }, 1200L)
    }
  }

  override fun onDestroy() {
    backupPickToken.incrementAndGet()
    backupSaveToken.incrementAndGet()
    backupPickInFlight = false
    backupPickIoActive = false
    backupSaveInFlight = false
    backupSaveIoActive = false
    backupShareInFlight.set(false)
    pendingSaveBytes = null
    pendingSaveFileName = null
    webViewRef = null
    backupIoExecutor.shutdownNow()
    super.onDestroy()
  }
}
`;

  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log(
    `[patch-android] Patched ${mainActivityPath} with WindowInsets, cutout safe-area, Android back-gesture bridge, LinenAndroidUpdater & LinenAndroidBackup`
  );
}

const { fileProviderAuthorityPattern } = patchManifest();
patchMainActivity(fileProviderAuthorityPattern);
