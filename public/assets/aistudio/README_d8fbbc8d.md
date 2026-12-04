# Option 3 — Android Shell

Kotlin / Jetpack Compose starter app, package `com.aplusglobal.digitwin`, wired to `POST /v1/chat`.

## Configuration
- `WORKER_BASE_URL` is configured via `buildConfigField` in `app/build.gradle.kts` (defaulting to `http://10.0.2.2:8080` for local Android Emulator testing against the FastAPI worker).
- `usesCleartextTraffic="true"` is enabled in `AndroidManifest.xml` for local `http://10.0.2.2` development; disable it and use HTTPS in production.
- Do not embed permanent production secrets in `BuildConfig`; swap `SessionStore` for a real user login flow before release.
