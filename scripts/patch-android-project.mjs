#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'src-tauri/gen/android');
const manifestPath = path.join(androidRoot, 'app/src/main/AndroidManifest.xml');
const javaRoot = path.join(androidRoot, 'app/src/main/java');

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

function patchManifest() {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  let changed = false;

  if (!manifest.includes('android.permission.ACCESS_NETWORK_STATE')) {
    manifest = manifest.replace(
      /<uses-permission android:name="android\.permission\.INTERNET"\s*\/>/,
      '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />'
    );
    changed = true;
  }

  if (!manifest.includes('android:windowSoftInputMode=')) {
    manifest = manifest.replace(
      /(<activity\b[^>]*android:name="\.MainActivity")/,
      '$1\n            android:windowSoftInputMode="adjustResize"'
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log(`[patch-android] Patched ${manifestPath}`);
  } else {
    console.log(`[patch-android] Manifest already patched: ${manifestPath}`);
  }
}

function patchMainActivity() {
  const mainActivityPath = findFileRecursive(javaRoot, 'MainActivity.kt');
  if (!mainActivityPath) {
    throw new Error(`MainActivity.kt not found under ${javaRoot}`);
  }

  const existing = fs.readFileSync(mainActivityPath, 'utf8');
  const pkgMatch = existing.match(/^\s*package\s+([a-zA-Z0-9_.]+)/m);
  const pkgName = pkgMatch ? pkgMatch[1] : 'cn.linenmail.desktop';

  const patched = `package ${pkgName}

import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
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
}
`;

  fs.writeFileSync(mainActivityPath, patched, 'utf8');
  console.log(
    `[patch-android] Patched ${mainActivityPath} with WindowInsets, cutout safe-area & Android back-gesture bridge`
  );
}

patchManifest();
patchMainActivity();
