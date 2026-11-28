# Travel One — Android Studio WebView APK Wrapper

Ready-to-build Kotlin Android project wrapping your deployed **Travel One** Next.js web app into an installable Android `.apk`.

## Features Included
- **Built-in Server URL Switcher:** Tap **Server** in the top bar to switch between Production (Render/Vercel), Local Dev (`http://10.0.2.2:3000`), or any custom URL without rebuilding the APK.
- **Native Ride App Handoffs:** Automatically opens **Uber**, **Ola**, **Rapido**, and **Google Maps** links directly in their native Android apps instead of trapping them inside the WebView.
- **Document & Receipt Uploads:** Full `onShowFileChooser` support so users can pick PDFs or receipt photos directly from Android storage/gallery into Travel One's Document Vault for AI Vision OCR.
- **Persistent Login & Pull-to-Refresh:** Saves HTTP-only session cookies via `CookieManager` and supports swipe-down refresh + hardware Back navigation.

## How to Build the APK in Android Studio
1. Open **Android Studio** -> **Open** -> select the `android-app/` folder inside this repository.
2. Edit `app/build.gradle.kts` and replace `PROD_URL` with your live Render or Vercel URL (e.g., `https://your-app.onrender.com`).
3. Wait for Gradle Sync to finish.
4. Click **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
5. Your installable APK will be generated at:
   `android-app/app/build/outputs/apk/debug/app-debug.apk`
