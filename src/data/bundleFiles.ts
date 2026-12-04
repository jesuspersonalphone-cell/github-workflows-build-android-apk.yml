export interface AndroidBuildConfig {
  workerBaseUrl: string;
  applicationId: string;
  versionName: string;
  versionCode: number;
  defaultBuildType: 'debug' | 'release';
  allowCleartext: boolean;
  includeFullStack: boolean;
}

export interface BundleFile {
  path: string;
  category: 'workflow' | 'android' | 'worker' | 'db' | 'web' | 'docs';
  content: string;
}

export function generateWorkflowYaml(config: AndroidBuildConfig): string {
  const defaultType = config.defaultBuildType;
  const escapedFallbackUrl = config.workerBaseUrl.trim().replace(/\/+$/, '') || 'http://10.0.2.2:8080';

  return `name: Build DigiTwin Android APK

on:
  push:
    branches:
      - main
      - master
    paths:
      - "03-android-shell/**"
      - ".github/workflows/build-android-apk.yml"
  pull_request:
    paths:
      - "03-android-shell/**"
      - ".github/workflows/build-android-apk.yml"
  workflow_dispatch:
    inputs:
      worker_base_url:
        description: "Worker API base URL (overrides BuildConfig.WORKER_BASE_URL)"
        required: false
        default: "${escapedFallbackUrl}"
      build_type:
        description: "APK build variant"
        required: true
        default: "${defaultType}"
        type: choice
        options:
          - debug
          - release

jobs:
  build-apk:
    runs-on: ubuntu-latest
    permissions:
      contents: read

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"

      - name: Set up Android SDK
        uses: android-actions/setup-android@v3

      - name: Install Android SDK 34 platform and build-tools
        run: |
          yes | sdkmanager --licenses >/dev/null 2>&1 || true
          sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0"

      - name: Set up Gradle 8.7
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: "8.7"

      - name: Build Android APK
        working-directory: 03-android-shell
        env:
          WORKER_BASE_URL: \${{ github.event.inputs.worker_base_url || vars.WORKER_BASE_URL || '${escapedFallbackUrl}' }}
        run: |
          if [ "\${{ github.event.inputs.build_type || '${defaultType}' }}" = "release" ]; then
            gradle assembleRelease --no-daemon --stacktrace
          else
            gradle assembleDebug --no-daemon --stacktrace
          fi

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: digitwin-apk-\${{ github.event.inputs.build_type || '${defaultType}' }}
          path: 03-android-shell/app/build/outputs/apk/**/*.apk
          if-no-files-found: error
          retention-days: 30
`;
}

export function generateGradleProperties(): string {
  return `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
kotlin.code.style=official
`;
}

export function generateGradleWrapperProperties(): string {
  return `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;
}

export function generateAppBuildGradle(config: AndroidBuildConfig): string {
  const safeUrl = (config.workerBaseUrl.trim().replace(/\/+$/, '') || 'http://10.0.2.2:8080')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  const safeAppId = config.applicationId.trim() || 'com.aplusglobal.digitwin';
  const safeVersionName = config.versionName.trim() || '0.1.0';
  const safeVersionCode = Number.isFinite(config.versionCode) && config.versionCode >= 1
    ? Math.floor(config.versionCode)
    : 1;

  return `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val workerBaseUrl = (
    System.getenv("WORKER_BASE_URL")?.takeIf { it.isNotBlank() }
        ?: (project.findProperty("WORKER_BASE_URL") as String?)?.takeIf { it.isNotBlank() }
        ?: "${safeUrl}"
).trimEnd('/')

android {
    namespace = "com.aplusglobal.digitwin"
    compileSdk = 34
    defaultConfig {
        applicationId = "${safeAppId}"
        minSdk = 26
        targetSdk = 34
        versionCode = ${safeVersionCode}
        versionName = "${safeVersionName}"
        buildConfigField("String", "WORKER_BASE_URL", "\\"$workerBaseUrl\\"")
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.06.00")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
`;
}

export function generateAndroidManifest(config: AndroidBuildConfig): string {
  const cleartextAttr = config.allowCleartext
    ? `\n        android:usesCleartextTraffic="true"`
    : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="false"${cleartextAttr}
        android:label="DigiTwin"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.Light.NoActionBar">
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <service
            android:name=".DigiTwinAccessibilityService"
            android:exported="false"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>
    </application>
</manifest>
`;
}

export function buildBundleFiles(config: AndroidBuildConfig): BundleFile[] {
  const workflowFile: BundleFile = {
    path: '.github/workflows/build-android-apk.yml',
    category: 'workflow',
    content: generateWorkflowYaml(config),
  };

  const androidFiles: BundleFile[] = [
    {
      path: '03-android-shell/README.md',
      category: 'android',
      content: `# Option 3 — Android Shell

Kotlin / Jetpack Compose starter app, package \`com.aplusglobal.digitwin\`, wired to \`POST /v1/chat\`.

## Automated APK Build (GitHub Actions)
Push this repository to GitHub (\`main\` or \`master\`) or run **Actions > Build DigiTwin Android APK > Run workflow**.
The workflow in \`.github/workflows/build-android-apk.yml\` installs JDK 17, Android SDK 34, and Gradle 8.7 on \`ubuntu-latest\`, builds \`app-debug.apk\`, and uploads it as a downloadable workflow artifact.

## Local Build
- Open \`03-android-shell/\` in Android Studio (JDK 17, Android SDK 34), or run \`gradle wrapper && ./gradlew assembleDebug\`.
- Override \`WORKER_BASE_URL\` at build time via \`WORKER_BASE_URL=https://your-worker.example gradle assembleDebug\`.
- \`usesCleartextTraffic\` is ${config.allowCleartext ? 'enabled for local HTTP emulator testing' : 'disabled for HTTPS-only production builds'}.
`,
    },
    {
      path: '03-android-shell/gradle.properties',
      category: 'android',
      content: generateGradleProperties(),
    },
    {
      path: '03-android-shell/gradle/wrapper/gradle-wrapper.properties',
      category: 'android',
      content: generateGradleWrapperProperties(),
    },
    {
      path: '03-android-shell/settings.gradle.kts',
      category: 'android',
      content: `pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "DigiTwin"
include(":app")
`,
    },
    {
      path: '03-android-shell/build.gradle.kts',
      category: 'android',
      content: `plugins {
    id("com.android.application") version "8.5.0" apply false
    id("org.jetbrains.kotlin.android") version "2.0.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.0" apply false
}
`,
    },
    {
      path: '03-android-shell/app/build.gradle.kts',
      category: 'android',
      content: generateAppBuildGradle(config),
    },
    {
      path: '03-android-shell/app/proguard-rules.pro',
      category: 'android',
      content: `# DigiTwin starter: add app-specific rules only when needed.\n`,
    },
    {
      path: '03-android-shell/app/src/main/AndroidManifest.xml',
      category: 'android',
      content: generateAndroidManifest(config),
    },
    {
      path: '03-android-shell/app/src/main/res/xml/accessibility_service_config.xml',
      category: 'android',
      content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeViewClicked|typeViewFocused|typeWindowStateChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:notificationTimeout="100"
    android:canRetrieveWindowContent="true"
    android:description="@string/accessibility_description" />
`,
    },
    {
      path: '03-android-shell/app/src/main/res/values/strings.xml',
      category: 'android',
      content: `<resources>
    <string name="app_name">DigiTwin</string>
    <string name="accessibility_description">DigiTwin accessibility service starter. It does not automatically read or send messages.</string>
</resources>
`,
    },
    {
      path: '03-android-shell/app/src/main/java/com/aplusglobal/digitwin/MainActivity.kt',
      category: 'android',
      content: `package com.aplusglobal.digitwin

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import com.aplusglobal.digitwin.ui.ChatScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { MaterialTheme { Surface { ChatScreen() } } }
    }
}
`,
    },
    {
      path: '03-android-shell/app/src/main/java/com/aplusglobal/digitwin/ui/ChatScreen.kt',
      category: 'android',
      content: `package com.aplusglobal.digitwin.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.aplusglobal.digitwin.net.ChatResult
import com.aplusglobal.digitwin.net.ManusClient
import kotlinx.coroutines.launch

private data class Msg(
    val fromUser: Boolean,
    val text: String,
    val taskId: String? = null,
    val taskStatus: String? = null,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen() {
    val scope = rememberCoroutineScope()
    var input by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    val messages = remember { mutableStateListOf<Msg>() }

    Scaffold(
        topBar = { TopAppBar(title = { Text("DigiTwin") }) },
        bottomBar = {
            Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = input,
                    onValueChange = { input = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Ask DigiTwin to do something…") },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    enabled = !sending,
                )
                Spacer(Modifier.width(8.dp))
                Button(
                    enabled = input.isNotBlank() && !sending,
                    onClick = {
                        val text = input.trim()
                        input = ""
                        messages += Msg(true, text)
                        sending = true
                        scope.launch {
                            try {
                                val res: ChatResult = ManusClient.sendMessage("demo-user", text)
                                messages += Msg(false, res.reply, res.taskId, res.taskStatus)
                            } catch (e: Exception) {
                                messages += Msg(false, "Connection error: \${e.message}")
                            } finally {
                                sending = false
                            }
                        }
                    },
                ) { Text("Send") }
            }
        },
    ) { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding).padding(horizontal = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(messages) { message ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text(message.text, style = MaterialTheme.typography.bodyLarge)
                        if (message.taskId != null) {
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "Task \${message.taskId.take(8)} • \${message.taskStatus ?: "queued"}",
                                style = MaterialTheme.typography.labelSmall,
                            )
                        }
                    }
                }
            }
        }
    }
}
`,
    },
    {
      path: '03-android-shell/app/src/main/java/com/aplusglobal/digitwin/net/ManusClient.kt',
      category: 'android',
      content: `package com.aplusglobal.digitwin.net

import com.aplusglobal.digitwin.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class ChatResult(
    val reply: String,
    val taskId: String?,
    val taskStatus: String?,
)

/** Session token holder; populate after user authentication in production. */
object SessionStore {
    @Volatile
    var bearerToken: String? = null
}

object ManusClient {
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    suspend fun sendMessage(userId: String, text: String): ChatResult = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("user_id", userId)
            .put("text", text)
            .put("channel", "android")
            .toString()
            .toRequestBody("application/json".toMediaType())

        val reqBuilder = Request.Builder()
            .url("\${BuildConfig.WORKER_BASE_URL}/v1/chat")
            .post(body)

        SessionStore.bearerToken?.takeIf { it.isNotBlank() }?.let { token ->
            reqBuilder.addHeader("Authorization", "Bearer $token")
        }

        http.newCall(reqBuilder.build()).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) error("Worker error \${response.code}: $raw")
            val json = JSONObject(raw)
            ChatResult(
                reply = json.optString("reply", "(no reply)"),
                taskId = json.optString("task_id").takeIf { it.isNotEmpty() && it != "null" },
                taskStatus = json.optString("task_status").takeIf { it.isNotEmpty() && it != "null" },
            )
        }
    }
}
`,
    },
    {
      path: '03-android-shell/app/src/main/java/com/aplusglobal/digitwin/DigiTwinAccessibilityService.kt',
      category: 'android',
      content: `package com.aplusglobal.digitwin

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

/** Non-automating skeleton. No message reading or sending is implemented. */
class DigiTwinAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() { /* intentionally empty */ }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) { /* intentionally empty */ }
    override fun onInterrupt() { /* intentionally empty */ }
}
`,
    },
  ];

  if (!config.includeFullStack) {
    return [workflowFile, ...androidFiles];
  }

  const stackFiles: BundleFile[] = [
    {
      path: 'README.md',
      category: 'docs',
      content: `# DigiTwin — Full Implementation Bundle

This archive contains the connected DigiTwin starter stack with automated GitHub Actions APK builds:
- \`.github/workflows/build-android-apk.yml\` — GitHub Actions workflow (\`ubuntu-latest\`, JDK 17, Android SDK 34, Gradle 8.7) that compiles \`app-debug.apk\` and uploads it as an artifact.
- \`01-db-and-scheduler/\` — PostgreSQL 15+ schema and GitHub Actions / Cloudflare cron triggers.
- \`02-manus-worker/\` — Stateless FastAPI worker with \`/v1/chat\`, \`/v1/tasks\`, \`/v1/radar\`, \`/v1/agents\`, \`/internal/find-due-jobs\`, and \`/internal/wake\`.
- \`03-android-shell/\` — Kotlin/Compose mobile app wired to \`/v1/chat\` with \`gradle.properties\` AndroidX configuration and configurable \`WORKER_BASE_URL\`.
- \`04-web-app/\` — Next.js 14 App Router dashboard connected to the FastAPI backend API.
- \`FINAL_HANDOFF.md\` — deployment checklist, security notes, and remaining production considerations.
`,
    },
    {
      path: 'FINAL_HANDOFF.md',
      category: 'docs',
      content: `# DIGITWIN — IMPLEMENTATION & DEPLOYMENT HANDOFF

## What is wired in this bundle
1. **Android CI Build (\`.github/workflows/build-android-apk.yml\`)** — Builds \`03-android-shell\` on \`ubuntu-latest\` with JDK 17, Android SDK 34, and Gradle 8.7, uploading \`app-debug.apk\` (or \`app-release-unsigned.apk\` on manual release dispatch) as an Actions artifact.
2. **DB & Scheduler (\`01-db-and-scheduler/\`)** — PostgreSQL schema and cron runners for GitHub Actions and Cloudflare Workers.
3. **FastAPI Worker (\`02-manus-worker/\`)** — \`/healthz\`, \`/v1/chat\`, \`/v1/tasks\`, \`/v1/agents\`, \`/v1/radar\`, \`/internal/find-due-jobs\`, and \`/internal/wake\`.
4. **Android Shell (\`03-android-shell/\`)** — Jetpack Compose chat UI wired to \`POST /v1/chat\` via \`BuildConfig.WORKER_BASE_URL\`.
5. **Web App (\`04-web-app/\`)** — Next.js dashboard connected to \`/v1/agents\`, \`/v1/radar\`, \`/v1/tasks\`, and \`/v1/chat\`.

## Non-Negotiable Safeguards
- Consequential actions (\`send\`, \`spend\`, \`book\`, \`delete\`) default to \`requires_approval = TRUE\` (\`waiting_for_approval\`).
- Replace static demo client tokens with short-lived per-user JWT/OAuth tokens before public release.
`,
    },
    {
      path: '01-db-and-scheduler/README.md',
      category: 'db',
      content: `# Option 1 — Database & External Scheduler

PostgreSQL schema for user data, messages, tasks, task steps, radar watches, contributions, and audit events, plus scheduler examples that wake the stateless worker.

## Apply
1. Provision PostgreSQL 15 or later.
2. Run \`psql "$DATABASE_URL" -f db/schema.sql\` from this directory.
3. Configure \`MANUS_WORKER_URL\` and \`MANUS_WORKER_TOKEN\` as GitHub Actions secrets.
`,
    },
    {
      path: '01-db-and-scheduler/db/schema.sql',
      category: 'db',
      content: `-- DigiTwin schema (PostgreSQL 15+)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id TEXT UNIQUE,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  locale TEXT NOT NULL DEFAULT 'es-MX',
  timezone TEXT NOT NULL DEFAULT 'America/Mexico_City',
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro','ultra')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  instructions TEXT,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agents_user_idx ON agents(user_id);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('android','whatsapp','web')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS conversations_user_idx ON conversations(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user','assistant','tool','system')),
  content TEXT NOT NULL,
  modality TEXT NOT NULL DEFAULT 'text' CHECK (modality IN ('text','voice','image','pdf','other')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES agents(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','waiting_for_approval','waiting_for_external','completed','failed','cancelled')),
  requires_approval BOOLEAN NOT NULL DEFAULT FALSE,
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_user_status_idx ON tasks(user_id, status);
CREATE INDEX IF NOT EXISTS tasks_status_idx ON tasks(status);

CREATE TABLE IF NOT EXISTS task_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  step_index INT NOT NULL,
  action TEXT NOT NULL,
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  output JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('ok','failed','skipped')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  UNIQUE (task_id, step_index)
);

CREATE TABLE IF NOT EXISTS radar_watches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  target JSONB NOT NULL,
  trigger_rule JSONB NOT NULL,
  cadence_cron TEXT,
  next_run_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  last_result JSONB,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_watches_due_idx ON radar_watches(active, next_run_at);

CREATE TABLE IF NOT EXISTS contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contributor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  moderation_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contributions_status_idx ON contributions(status);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  event TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_updated ON users;
CREATE TRIGGER users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS tasks_updated ON tasks;
CREATE TRIGGER tasks_updated BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
`,
    },
    {
      path: '01-db-and-scheduler/scheduler/radar-cron.ts',
      category: 'db',
      content: `const { MANUS_WORKER_URL, MANUS_WORKER_TOKEN } = process.env;
if (!MANUS_WORKER_URL || !MANUS_WORKER_TOKEN) {
  throw new Error("Missing MANUS_WORKER_URL or MANUS_WORKER_TOKEN");
}

async function main(): Promise<void> {
  const headers = { authorization: \`Bearer \${MANUS_WORKER_TOKEN}\` };
  const due = await fetch(\`\${MANUS_WORKER_URL}/internal/find-due-jobs\`, { headers });
  if (!due.ok) throw new Error(\`find-due-jobs failed: \${due.status} \${await due.text()}\`);
  const data = (await due.json()) as { jobs?: unknown[] };
  const jobs = data.jobs ?? [];
  if (jobs.length === 0) {
    console.log("No due jobs.");
    return;
  }
  const wake = await fetch(\`\${MANUS_WORKER_URL}/internal/wake\`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ jobs }),
  });
  if (!wake.ok) throw new Error(\`wake failed: \${wake.status} \${await wake.text()}\`);
  console.log(\`Worker accepted wake request for \${jobs.length} job(s).\`);
}

main().catch((err) => {
  console.error("radar cron failed:", err);
  process.exitCode = 1;
});
`,
    },
    {
      path: '01-db-and-scheduler/scheduler/package.json',
      category: 'db',
      content: `{
  "name": "digitwin-radar-cron",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": { "start": "tsx radar-cron.ts" },
  "dependencies": { "tsx": "^4.19.2" }
}
`,
    },
    {
      path: '01-db-and-scheduler/scheduler/cloudflare-cron.ts',
      category: 'db',
      content: `export interface Env {
  MANUS_WORKER_URL: string;
  MANUS_WORKER_TOKEN: string;
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    const headers = { authorization: \`Bearer \${env.MANUS_WORKER_TOKEN}\` };
    const due = await fetch(\`\${env.MANUS_WORKER_URL}/internal/find-due-jobs\`, { headers });
    if (!due.ok) throw new Error(\`find-due-jobs failed: \${due.status}\`);
    const data = (await due.json()) as { jobs?: unknown[] };
    const jobs = data.jobs ?? [];
    if (jobs.length === 0) return;
    const wake = await fetch(\`\${env.MANUS_WORKER_URL}/internal/wake\`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ jobs }),
    });
    if (!wake.ok) throw new Error(\`wake failed: \${wake.status}\`);
  },
};
`,
    },
    {
      path: '01-db-and-scheduler/scheduler/wrangler.toml',
      category: 'db',
      content: `name = "digitwin-radar-cron"
main = "cloudflare-cron.ts"
compatibility_date = "2024-06-01"

[triggers]
crons = ["*/5 * * * *"]
`,
    },
    {
      path: '02-manus-worker/README.md',
      category: 'worker',
      content: `# Option 2 — Stateless FastAPI Worker

## Endpoints
- \`GET /healthz\` — Health check.
- \`POST /v1/chat\` — Conversational AI orchestrator, message persistence, and task creation.
- \`GET /v1/tasks\`, \`POST /v1/tasks/{task_id}/approve\`, \`POST /v1/tasks/{task_id}/cancel\`
- \`GET /v1/agents\`, \`POST /v1/agents\`
- \`GET /v1/radar\`, \`POST /v1/radar\`
- \`GET /internal/find-due-jobs\`, \`POST /internal/wake\`
`,
    },
    {
      path: '02-manus-worker/requirements.txt',
      category: 'worker',
      content: `fastapi==0.115.6
uvicorn[standard]==0.34.0
pydantic==2.10.4
pydantic-settings==2.7.0
asyncpg==0.30.0
httpx==0.28.1
`,
    },
    {
      path: '02-manus-worker/.env.example',
      category: 'worker',
      content: `DATABASE_URL=postgresql://digitwin:change-me@localhost:5432/digitwin
MANUS_WORKER_TOKEN=replace-with-a-long-random-internal-secret
CLIENT_API_TOKEN=replace-with-dev-client-token
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
ALLOWED_ORIGINS=http://localhost:3000
PORT=8080
LOG_LEVEL=INFO
`,
    },
    {
      path: '02-manus-worker/Dockerfile',
      category: 'worker',
      content: `FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8080/healthz')" || exit 1
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8080"]
`,
    },
    {
      path: '02-manus-worker/config.py',
      category: 'worker',
      content: `from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str
    manus_worker_token: str
    client_api_token: str = ""
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = "gpt-4o-mini"
    allowed_origins: str = "http://localhost:3000"
    port: int = 8080
    log_level: str = "INFO"

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


settings = Settings()
`,
    },
    {
      path: '02-manus-worker/db.py',
      category: 'worker',
      content: `from __future__ import annotations
import asyncpg
from config import settings

_pool: asyncpg.Pool | None = None


async def get_pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(
            dsn=settings.database_url, min_size=1, max_size=5, command_timeout=30
        )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
`,
    },
    {
      path: '02-manus-worker/models.py',
      category: 'worker',
      content: `from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, Field


class Job(BaseModel):
    kind: Literal["task", "radar"]
    id: UUID
    user_id: UUID


class WakeRequest(BaseModel):
    jobs: list[Job] = Field(max_length=100)


class WakeResponse(BaseModel):
    accepted: int
    rejected: int


class ChatRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=255)
    text: str = Field(min_length=1, max_length=8000)
    channel: Literal["android", "whatsapp", "web"] = "android"
    modality: Literal["text", "voice", "image", "pdf", "other"] = "text"


class ChatResponse(BaseModel):
    reply: str
    conversation_id: str
    task_id: str | None = None
    task_status: str | None = None


class AgentCreateRequest(BaseModel):
    user_id: str = "demo-user"
    kind: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    instructions: str = ""
    permissions: dict[str, Any] = Field(default_factory=dict)


class RadarCreateRequest(BaseModel):
    user_id: str = "demo-user"
    kind: str = Field(min_length=1, max_length=64)
    target: dict[str, Any] = Field(default_factory=dict)
    trigger_rule: dict[str, Any] = Field(default_factory=dict)
    cadence_cron: str = "*/5 * * * *"
`,
    },
    {
      path: '02-manus-worker/llm.py',
      category: 'worker',
      content: `from __future__ import annotations
import json
import logging
from typing import Any

import httpx

from config import settings

log = logging.getLogger("digitwin.llm")

SYSTEM_PROMPT = """You are DigiTwin, a personal AI execution assistant.
Convert user instructions into structured execution plans.
Respond ONLY with valid JSON matching this schema:
{
  "reply": "Conversational response to the user",
  "create_task": null | {
    "title": "Short task title",
    "requires_approval": true | false,
    "run_immediately": true | false,
    "steps": [
      {"action": "echo" | "http_check" | "summarize_text" | "external_action", "input": {}}
    ]
  }
}
Rules:
- Set "requires_approval": true for consequential actions (sending messages/emails, payments, bookings, deletions).
- Set "requires_approval": false and "run_immediately": true for safe read/check/echo tasks.
- If the user is just chatting, set "create_task": null.
"""

CONSEQUENTIAL_KEYWORDS = ("send", "pay", "buy", "book", "purchase", "delete", "transfer", "email", "whatsapp")


def _heuristic_plan(user_text: str) -> dict[str, Any]:
    lower = user_text.lower()
    is_consequential = any(k in lower for k in CONSEQUENTIAL_KEYWORDS)

    if any(w in lower for w in ("task", "remind", "check", "monitor", "run", "test")) or is_consequential:
        requires_approval = is_consequential
        action = "external_action" if is_consequential else "echo"
        status_note = (
            "I created this task in \`waiting_for_approval\` status. Approve it in your dashboard before execution."
            if requires_approval
            else "I queued and executed this task for you."
        )
        return {
            "reply": f"Understood: '{user_text}'. {status_note}",
            "create_task": {
                "title": user_text[:80],
                "requires_approval": requires_approval,
                "run_immediately": not requires_approval,
                "steps": [{"action": action, "input": {"instruction": user_text}}],
            },
        }

    return {
        "reply": f"DigiTwin received: {user_text}. Ask me to create a task, monitor a URL/price, or draft an action requiring your approval.",
        "create_task": None,
    }


async def plan_and_reply(user_text: str, history: list[dict[str, str]]) -> dict[str, Any]:
    if not settings.openai_api_key:
        return _heuristic_plan(user_text)

    messages = [{"role": "system", "content": SYSTEM_PROMPT}] + history[-10:]
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                f"{settings.openai_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {settings.openai_api_key}"},
                json={
                    "model": settings.openai_model,
                    "messages": messages,
                    "response_format": {"type": "json_object"},
                    "temperature": 0.2,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            raw_content = data["choices"][0]["message"]["content"]
            parsed = json.loads(raw_content)
            if "reply" not in parsed:
                parsed["reply"] = "Task processed."
            return parsed
    except Exception:
        log.exception("LLM call failed; falling back to heuristic planner")
        return _heuristic_plan(user_text)
`,
    },
    {
      path: '02-manus-worker/tasks.py',
      category: 'worker',
      content: `from __future__ import annotations
import json
import logging
from typing import Any

import httpx
from asyncpg import Connection

log = logging.getLogger("digitwin.tasks")


async def claim_task(conn: Connection, task_id: str) -> dict[str, Any] | None:
    row = await conn.fetchrow(
        """
        UPDATE tasks
           SET status='processing', started_at=COALESCE(started_at, now())
         WHERE id=$1::uuid AND status='pending' AND requires_approval=FALSE
        RETURNING id, user_id, agent_id, conversation_id, title, payload,
                  status, requires_approval
        """,
        task_id,
    )
    return dict(row) if row else None


async def execute_task(conn: Connection, task: dict[str, Any]) -> None:
    steps = (task.get("payload") or {}).get("steps", [])
    if isinstance(steps, str):
        steps = json.loads(steps)

    try:
        for index, step in enumerate(steps):
            action = step.get("action", "unknown")
            output = await _dispatch(action, step.get("input", {}))
            await conn.execute(
                """
                INSERT INTO task_steps (task_id, step_index, action, input, output, status, finished_at)
                VALUES ($1::uuid, $2, $3, $4::jsonb, $5::jsonb, 'ok', now())
                ON CONFLICT (task_id, step_index) DO NOTHING
                """,
                str(task["id"]),
                index,
                action,
                json.dumps(step.get("input", {})),
                json.dumps(output),
            )
        await conn.execute(
            "UPDATE tasks SET status='completed', finished_at=now() WHERE id=$1::uuid",
            str(task["id"]),
        )
    except Exception as exc:
        log.exception("task %s failed", task["id"])
        await conn.execute(
            "UPDATE tasks SET status='failed', error=$2, finished_at=now() WHERE id=$1::uuid",
            str(task["id"]),
            str(exc)[:4000],
        )


async def _dispatch(action: str, inputs: dict[str, Any]) -> dict[str, Any]:
    if action in ("echo", "noop"):
        return {"echo": inputs}
    if action == "summarize_text":
        text = str(inputs.get("text", ""))
        return {"summary": text[:280], "char_count": len(text)}
    if action == "http_check":
        url = inputs.get("url")
        if not url or not str(url).startswith(("http://", "https://")):
            raise ValueError("http_check requires a valid http(s) url")
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
            resp = await client.get(str(url))
            return {"url": str(url), "status_code": resp.status_code, "ok": resp.is_success}
    if action == "external_action":
        return {"status": "approved_and_recorded", "details": inputs}
    raise ValueError(f"unknown action: {action}")


async def execute_radar(conn: Connection, watch: dict[str, Any]) -> None:
    target = watch.get("target") or {}
    if isinstance(target, str):
        target = json.loads(target)
    trigger_rule = watch.get("trigger_rule") or {}
    if isinstance(trigger_rule, str):
        trigger_rule = json.loads(trigger_rule)

    result: dict[str, Any] = {"evaluated": True, "triggered": False}
    url = target.get("url")
    if url and str(url).startswith(("http://", "https://")):
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
                resp = await client.get(str(url))
                body = resp.text
                contains_keyword = trigger_rule.get("contains")
                triggered = bool(contains_keyword and str(contains_keyword).lower() in body.lower())
                result = {
                    "evaluated": True,
                    "url": str(url),
                    "status_code": resp.status_code,
                    "triggered": triggered,
                }
                if triggered:
                    await conn.execute(
                        """
                        INSERT INTO tasks (user_id, title, payload, status, requires_approval)
                        VALUES ($1, $2, $3::jsonb, 'pending', FALSE)
                        """,
                        watch["user_id"],
                        f"Radar Alert: {watch['kind']}",
                        json.dumps({"steps": [{"action": "echo", "input": result}]}),
                    )
        except Exception as exc:
            result = {"evaluated": False, "error": str(exc)[:500]}

    await conn.execute(
        """
        UPDATE radar_watches
           SET last_run_at=now(),
               next_run_at=now() + interval '5 minutes',
               last_result=$2::jsonb
         WHERE id=$1::uuid
        """,
        str(watch["id"]),
        json.dumps(result),
    )
`,
    },
    {
      path: '02-manus-worker/main.py',
      category: 'worker',
      content: `from __future__ import annotations
import json
import logging
from contextlib import asynccontextmanager
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import settings
from db import close_pool, get_pool
from llm import plan_and_reply
from models import (
    AgentCreateRequest,
    ChatRequest,
    ChatResponse,
    RadarCreateRequest,
    WakeRequest,
    WakeResponse,
)
from tasks import claim_task, execute_radar, execute_task

logging.basicConfig(level=settings.log_level)
log = logging.getLogger("digitwin.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await get_pool()
    yield
    await close_pool()


app = FastAPI(title="DigiTwin Manus Worker", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


async def require_internal_token(authorization: str | None = Header(default=None)) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing bearer token")
    if authorization.removeprefix("Bearer ") != settings.manus_worker_token:
        raise HTTPException(status_code=403, detail="invalid internal token")


async def require_client_token(authorization: str | None = Header(default=None)) -> None:
    if not settings.client_api_token:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing client bearer token")
    if authorization.removeprefix("Bearer ") != settings.client_api_token:
        raise HTTPException(status_code=403, detail="invalid client token")


async def resolve_or_create_user(conn, user_identifier: str) -> UUID:
    try:
        uid = UUID(user_identifier)
        row = await conn.fetchrow("SELECT id FROM users WHERE id=$1", uid)
        if row:
            return row["id"]
    except ValueError:
        pass

    row = await conn.fetchrow(
        "SELECT id FROM users WHERE external_id=$1 OR email=$1",
        user_identifier,
    )
    if row:
        return row["id"]

    safe_email = (
        user_identifier
        if "@" in user_identifier
        else f"{user_identifier.replace(' ', '_').lower()}@local.digitwin"
    )
    created = await conn.fetchrow(
        """
        INSERT INTO users (external_id, email, display_name)
        VALUES ($1, $2, $3)
        ON CONFLICT (email) DO UPDATE SET external_id = EXCLUDED.external_id
        RETURNING id
        """,
        user_identifier,
        safe_email,
        user_identifier,
    )
    return created["id"]


async def get_or_create_conversation(conn, user_id: UUID, channel: str) -> UUID:
    row = await conn.fetchrow(
        """
        SELECT id FROM conversations
         WHERE user_id=$1 AND channel=$2
         ORDER BY created_at DESC LIMIT 1
        """,
        user_id,
        channel,
    )
    if row:
        return row["id"]
    created = await conn.fetchrow(
        "INSERT INTO conversations (user_id, channel) VALUES ($1, $2) RETURNING id",
        user_id,
        channel,
    )
    return created["id"]


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/chat", response_model=ChatResponse, dependencies=[Depends(require_client_token)])
async def chat(req: ChatRequest) -> ChatResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        user_id = await resolve_or_create_user(conn, req.user_id)
        conv_id = await get_or_create_conversation(conn, user_id, req.channel)

        await conn.execute(
            """
            INSERT INTO messages (conversation_id, role, content, modality)
            VALUES ($1, 'user', $2, $3)
            """,
            conv_id,
            req.text,
            req.modality,
        )

        history_rows = await conn.fetch(
            """
            SELECT role, content FROM messages
             WHERE conversation_id=$1
             ORDER BY created_at DESC LIMIT 12
            """,
            conv_id,
        )
        history = [{"role": r["role"], "content": r["content"]} for r in reversed(history_rows)]

        plan_result = await plan_and_reply(req.text, history)

        created_task_id: str | None = None
        task_status: str | None = None

        if plan_result.get("create_task"):
            task_spec = plan_result["create_task"]
            requires_approval = bool(task_spec.get("requires_approval", False))
            status = "waiting_for_approval" if requires_approval else "pending"
            payload = {"steps": task_spec.get("steps", [])}

            task_row = await conn.fetchrow(
                """
                INSERT INTO tasks (user_id, conversation_id, title, payload, status, requires_approval)
                VALUES ($1, $2, $3, $4::jsonb, $5, $6)
                RETURNING id, status
                """,
                user_id,
                conv_id,
                task_spec.get("title", "DigiTwin Task"),
                json.dumps(payload),
                status,
                requires_approval,
            )
            created_task_id = str(task_row["id"])
            task_status = task_row["status"]

            await conn.execute(
                """
                INSERT INTO audit_log (user_id, event, detail)
                VALUES ($1, 'task_created', $2::jsonb)
                """,
                user_id,
                json.dumps({"task_id": created_task_id, "requires_approval": requires_approval}),
            )

            if not requires_approval and task_spec.get("run_immediately", False):
                claimed = await claim_task(conn, created_task_id)
                if claimed:
                    await execute_task(conn, claimed)
                    refreshed = await conn.fetchrow("SELECT status FROM tasks WHERE id=$1", task_row["id"])
                    if refreshed:
                        task_status = refreshed["status"]

        reply_text = plan_result["reply"]
        await conn.execute(
            """
            INSERT INTO messages (conversation_id, role, content, modality, metadata)
            VALUES ($1, 'assistant', $2, 'text', $3::jsonb)
            """,
            conv_id,
            reply_text,
            json.dumps({"task_id": created_task_id, "task_status": task_status}),
        )
        await conn.execute(
            "UPDATE conversations SET last_message_at=now() WHERE id=$1",
            conv_id,
        )

    return ChatResponse(
        reply=reply_text,
        conversation_id=str(conv_id),
        task_id=created_task_id,
        task_status=task_status,
    )


@app.get("/v1/tasks", dependencies=[Depends(require_client_token)])
async def list_tasks(user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        rows = await conn.fetch(
            """
            SELECT id, title, status, requires_approval, payload, error, created_at, finished_at
              FROM tasks
             WHERE user_id=$1
             ORDER BY created_at DESC LIMIT 50
            """,
            uid,
        )
    return JSONResponse(content=jsonable_encoder({"tasks": [dict(r) for r in rows]}))


@app.post("/v1/tasks/{task_id}/approve", dependencies=[Depends(require_client_token)])
async def approve_task(task_id: UUID, user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        row = await conn.fetchrow(
            """
            UPDATE tasks
               SET status='pending',
                   requires_approval=FALSE,
                   approved_at=now(),
                   approved_by=$2
             WHERE id=$1 AND status='waiting_for_approval'
            RETURNING id, status
            """,
            task_id,
            uid,
        )
        if not row:
            raise HTTPException(status_code=404, detail="task not found or not awaiting approval")

        await conn.execute(
            "INSERT INTO audit_log (user_id, event, detail) VALUES ($1, 'task_approved', $2::jsonb)",
            uid,
            json.dumps({"task_id": str(task_id)}),
        )
    return JSONResponse(content=jsonable_encoder({"task": dict(row)}))


@app.post("/v1/tasks/{task_id}/cancel", dependencies=[Depends(require_client_token)])
async def cancel_task(task_id: UUID) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            UPDATE tasks
               SET status='cancelled', finished_at=now()
             WHERE id=$1 AND status IN ('pending', 'waiting_for_approval', 'waiting_for_external')
            RETURNING id, status
            """,
            task_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="task cannot be cancelled")
    return JSONResponse(content=jsonable_encoder({"task": dict(row)}))


@app.get("/v1/agents", dependencies=[Depends(require_client_token)])
async def list_agents(user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        rows = await conn.fetch(
            "SELECT id, kind, name, instructions, enabled, created_at FROM agents WHERE user_id=$1 ORDER BY created_at DESC",
            uid,
        )
    return JSONResponse(content=jsonable_encoder({"agents": [dict(r) for r in rows]}))


@app.post("/v1/agents", dependencies=[Depends(require_client_token)])
async def create_agent(req: AgentCreateRequest) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, req.user_id)
        row = await conn.fetchrow(
            """
            INSERT INTO agents (user_id, kind, name, instructions, permissions)
            VALUES ($1, $2, $3, $4, $5::jsonb)
            RETURNING id, kind, name, instructions, enabled, created_at
            """,
            uid,
            req.kind,
            req.name,
            req.instructions,
            json.dumps(req.permissions),
        )
    return JSONResponse(content=jsonable_encoder({"agent": dict(row)}))


@app.get("/v1/radar", dependencies=[Depends(require_client_token)])
async def list_radar(user_id: str = Query(default="demo-user")) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, user_id)
        rows = await conn.fetch(
            """
            SELECT id, kind, target, trigger_rule, active, next_run_at, last_run_at, last_result
              FROM radar_watches
             WHERE user_id=$1
             ORDER BY created_at DESC
            """,
            uid,
        )
    return JSONResponse(content=jsonable_encoder({"watches": [dict(r) for r in rows]}))


@app.post("/v1/radar", dependencies=[Depends(require_client_token)])
async def create_radar(req: RadarCreateRequest) -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        uid = await resolve_or_create_user(conn, req.user_id)
        row = await conn.fetchrow(
            """
            INSERT INTO radar_watches (user_id, kind, target, trigger_rule, cadence_cron, next_run_at)
            VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, now())
            RETURNING id, kind, target, trigger_rule, active, next_run_at
            """,
            uid,
            req.kind,
            json.dumps(req.target),
            json.dumps(req.trigger_rule),
            req.cadence_cron,
        )
    return JSONResponse(content=jsonable_encoder({"watch": dict(row)}))


@app.post("/internal/wake", response_model=WakeResponse, dependencies=[Depends(require_internal_token)])
async def wake(req: WakeRequest) -> WakeResponse:
    pool = await get_pool()
    accepted = rejected = 0
    for job in req.jobs:
        try:
            async with pool.acquire() as conn:
                if job.kind == "task":
                    task = await claim_task(conn, str(job.id))
                    if task is None:
                        rejected += 1
                        continue
                    await execute_task(conn, task)
                elif job.kind == "radar":
                    watch = await conn.fetchrow(
                        "SELECT id, user_id, kind, target, trigger_rule, cadence_cron, next_run_at "
                        "FROM radar_watches WHERE id=$1::uuid AND active=TRUE AND next_run_at<=now()",
                        str(job.id),
                    )
                    if not watch:
                        rejected += 1
                        continue
                    await execute_radar(conn, dict(watch))
                accepted += 1
        except Exception:
            log.exception("job %s failed", job.id)
            rejected += 1
    return WakeResponse(accepted=accepted, rejected=rejected)


@app.get("/internal/find-due-jobs", dependencies=[Depends(require_internal_token)])
async def find_due_jobs() -> JSONResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT kind, id, user_id FROM (
              (SELECT 'task'::text AS kind, id, user_id, created_at AS due_at
                 FROM tasks
                WHERE status='pending' AND requires_approval=FALSE
                ORDER BY created_at LIMIT 20)
              UNION ALL
              (SELECT 'radar'::text AS kind, id, user_id, next_run_at AS due_at
                 FROM radar_watches
                WHERE active=TRUE AND next_run_at IS NOT NULL AND next_run_at<=now()
                ORDER BY next_run_at LIMIT 20)
            ) AS due_jobs
            ORDER BY due_at
            """
        )
    return JSONResponse(content=jsonable_encoder({"jobs": [dict(row) for row in rows]}))
`,
    },
    {
      path: '04-web-app/README.md',
      category: 'web',
      content: `# Option 4 — Web App Dashboard

Next.js 14 App Router dashboard connected to the FastAPI worker (\`02-manus-worker\`).

## Run
\`\`\`sh
cp .env.local.example .env.local
npm install
npm run dev
\`\`\`
Open http://localhost:3000 to chat with DigiTwin, create agents, configure radar watches, and approve or cancel tasks.
`,
    },
    {
      path: '04-web-app/.env.local.example',
      category: 'web',
      content: `NEXT_PUBLIC_WORKER_URL=http://localhost:8080
NEXT_PUBLIC_CLIENT_TOKEN=replace-with-dev-client-token
`,
    },
    {
      path: '04-web-app/package.json',
      category: 'web',
      content: `{
  "name": "digitwin-web",
  "version": "0.1.0",
  "private": true,
  "scripts": { "dev": "next dev", "build": "next build", "start": "next start", "lint": "next lint" },
  "dependencies": { "next": "14.2.3", "react": "18.3.1", "react-dom": "18.3.1" },
  "devDependencies": {
    "@types/node": "20.14.2",
    "@types/react": "18.3.3",
    "@types/react-dom": "18.3.0",
    "autoprefixer": "10.4.19",
    "postcss": "8.4.38",
    "tailwindcss": "3.4.4",
    "typescript": "5.4.5"
  }
}
`,
    },
    {
      path: '04-web-app/next.config.js',
      category: 'web',
      content: `/** @type {import('next').NextConfig} */
const nextConfig = { reactStrictMode: true };
module.exports = nextConfig;
`,
    },
    {
      path: '04-web-app/tsconfig.json',
      category: 'web',
      content: `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "es2022"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
`,
    },
    {
      path: '04-web-app/tailwind.config.js',
      category: 'web',
      content: `/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: { extend: {} },
  plugins: [],
};
`,
    },
    {
      path: '04-web-app/postcss.config.js',
      category: 'web',
      content: `module.exports = { plugins: { tailwindcss: {}, autoprefixer: {} } };\n`,
    },
    {
      path: '04-web-app/lib/api.ts',
      category: 'web',
      content: `const WORKER_URL = process.env.NEXT_PUBLIC_WORKER_URL || "http://localhost:8080";
const CLIENT_TOKEN = process.env.NEXT_PUBLIC_CLIENT_TOKEN || "";

export async function workerFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (CLIENT_TOKEN) {
    headers["Authorization"] = \`Bearer \${CLIENT_TOKEN}\`;
  }

  const res = await fetch(\`\${WORKER_URL}\${path}\`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(\`API \${res.status}: \${text}\`);
  }
  return res.json() as Promise<T>;
}
`,
    },
    {
      path: '04-web-app/app/globals.css',
      category: 'web',
      content: `@tailwind base;
@tailwind components;
@tailwind utilities;
`,
    },
    {
      path: '04-web-app/app/layout.tsx',
      category: 'web',
      content: `import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "DigiTwin",
  description: "AI personal execution assistant",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <header className="border-b bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
            <a href="/" className="font-bold">DigiTwin</a>
            <nav className="flex gap-4 text-sm">
              <a href="/">Home</a>
              <a href="/agents">Agents</a>
              <a href="/radar">Radar</a>
              <a href="/tasks">Tasks</a>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
`,
    },
    {
      path: '04-web-app/app/page.tsx',
      category: 'web',
      content: `"use client";

import { useState } from "react";
import { workerFetch } from "@/lib/api";

interface ChatEntry {
  role: "user" | "assistant";
  text: string;
  taskId?: string | null;
  taskStatus?: string | null;
}

export default function Home() {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>([]);

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text }]);
    setLoading(true);
    try {
      const res = await workerFetch<{
        reply: string;
        task_id?: string | null;
        task_status?: string | null;
      }>("/v1/chat", {
        method: "POST",
        body: JSON.stringify({ user_id: "demo-user", text, channel: "web" }),
      });
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: res.reply, taskId: res.task_id, taskStatus: res.task_status },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: \`Error: \${(err as Error).message}\` },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">DigiTwin Dashboard</h1>
        <p className="mt-2 text-slate-600">Delegate tasks, configure agents, and approve consequential actions.</p>
      </div>

      <div className="rounded-lg border bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-slate-800">Assistant Console</h2>
        <div className="mt-4 max-h-80 space-y-3 overflow-y-auto">
          {messages.length === 0 && (
            <p className="text-sm text-slate-400">Try: &ldquo;Check https://example.com&rdquo; or &ldquo;Send an email to Carlos&rdquo;</p>
          )}
          {messages.map((m, idx) => (
            <div key={idx} className={\`rounded-md p-3 text-sm \${m.role === "user" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-900"}\`}>
              <p>{m.text}</p>
              {m.taskId && (
                <p className="mt-1 text-xs opacity-75">
                  Task {m.taskId.slice(0, 8)} — Status: {m.taskStatus}
                </p>
              )}
            </div>
          ))}
        </div>
        <form onSubmit={sendMessage} className="mt-4 flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Instruct DigiTwin..."
            className="flex-1 rounded-md border px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {loading ? "Sending..." : "Send"}
          </button>
        </form>
      </div>

      <ul className="grid gap-3 sm:grid-cols-3">
        <li className="rounded-lg border bg-white p-4"><a href="/agents" className="font-medium">Agents →</a><p className="text-sm text-slate-500">Create and configure agents.</p></li>
        <li className="rounded-lg border bg-white p-4"><a href="/radar" className="font-medium">Radar →</a><p className="text-sm text-slate-500">Monitor configured signals.</p></li>
        <li className="rounded-lg border bg-white p-4"><a href="/tasks" className="font-medium">Tasks →</a><p className="text-sm text-slate-500">Approve and inspect tasks.</p></li>
      </ul>
    </section>
  );
}
`,
    },
    {
      path: '04-web-app/app/agents/page.tsx',
      category: 'web',
      content: `"use client";

import { useEffect, useState } from "react";
import { workerFetch } from "@/lib/api";

interface Agent {
  id: string;
  kind: string;
  name: string;
  instructions: string;
  enabled: boolean;
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("personal_assistant");
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const data = await workerFetch<{ agents: Agent[] }>("/v1/agents?user_id=demo-user");
      setAgents(data.agents);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setError("");
    try {
      await workerFetch("/v1/agents", {
        method: "POST",
        body: JSON.stringify({ user_id: "demo-user", kind, name, instructions }),
      });
      setName("");
      setInstructions("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">Specialized Agents</h1>
      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <form onSubmit={handleCreate} className="space-y-3 rounded-lg border bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Agent Name (e.g., Travel Concierge)" className="rounded border px-3 py-2 text-sm" />
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded border px-3 py-2 text-sm">
            <option value="personal_assistant">Personal Assistant</option>
            <option value="finance">Finance Agent</option>
            <option value="travel">Travel Agent</option>
            <option value="shopping">Shopping Agent</option>
            <option value="scheduling">Scheduling Agent</option>
          </select>
        </div>
        <input value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Instructions & approval rules..." className="w-full rounded border px-3 py-2 text-sm" />
        <button type="submit" className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white">Create Agent</button>
      </form>

      <div className="space-y-2">
        {agents.map((a) => (
          <div key={a.id} className="rounded-lg border bg-white p-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{a.name}</span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{a.kind}</span>
            </div>
            {a.instructions && <p className="mt-1 text-sm text-slate-600">{a.instructions}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
`,
    },
    {
      path: '04-web-app/app/radar/page.tsx',
      category: 'web',
      content: `"use client";

import { useEffect, useState } from "react";
import { workerFetch } from "@/lib/api";

interface Watch {
  id: string;
  kind: string;
  target: Record<string, unknown>;
  trigger_rule: Record<string, unknown>;
  active: boolean;
  last_result: Record<string, unknown> | null;
}

export default function RadarPage() {
  const [watches, setWatches] = useState<Watch[]>([]);
  const [url, setUrl] = useState("");
  const [keyword, setKeyword] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const data = await workerFetch<{ watches: Watch[] }>("/v1/radar?user_id=demo-user");
      setWatches(data.watches);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setError("");
    try {
      await workerFetch("/v1/radar", {
        method: "POST",
        body: JSON.stringify({
          user_id: "demo-user",
          kind: "url_keyword_watch",
          target: { url },
          trigger_rule: { contains: keyword },
        }),
      });
      setUrl("");
      setKeyword("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">Proactive Radar</h1>
      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <form onSubmit={handleCreate} className="flex flex-col gap-3 rounded-lg border bg-white p-4 sm:flex-row">
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/product" className="flex-1 rounded border px-3 py-2 text-sm" />
        <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Trigger keyword (e.g., In Stock)" className="rounded border px-3 py-2 text-sm" />
        <button type="submit" className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white">Add Watch</button>
      </form>

      <div className="space-y-2">
        {watches.map((w) => (
          <div key={w.id} className="rounded-lg border bg-white p-4 text-sm">
            <div className="font-semibold">{w.kind}</div>
            <div className="text-slate-600">Target: {JSON.stringify(w.target)} | Rule: {JSON.stringify(w.trigger_rule)}</div>
            {w.last_result && <div className="mt-1 text-xs text-slate-500">Last result: {JSON.stringify(w.last_result)}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}
`,
    },
    {
      path: '04-web-app/app/tasks/page.tsx',
      category: 'web',
      content: `"use client";

import { useEffect, useState } from "react";
import { workerFetch } from "@/lib/api";

interface Task {
  id: string;
  title: string;
  status: string;
  requires_approval: boolean;
  error: string | null;
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState("");

  async function load() {
    try {
      const data = await workerFetch<{ tasks: Task[] }>("/v1/tasks?user_id=demo-user");
      setTasks(data.tasks);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => { load(); }, []);

  async function approve(id: string) {
    await workerFetch(\`/v1/tasks/\${id}/approve?user_id=demo-user\`, { method: "POST" });
    await load();
  }

  async function cancel(id: string) {
    await workerFetch(\`/v1/tasks/\${id}/cancel\`, { method: "POST" });
    await load();
  }

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Tasks & Approvals</h1>
        <button onClick={load} className="rounded border bg-white px-3 py-1.5 text-sm">Refresh</button>
      </div>
      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="space-y-3">
        {tasks.length === 0 && <p className="text-sm text-slate-500">No tasks found.</p>}
        {tasks.map((t) => (
          <div key={t.id} className="flex items-center justify-between rounded-lg border bg-white p-4">
            <div>
              <div className="font-semibold">{t.title}</div>
              <div className="text-xs text-slate-500">Status: {t.status}</div>
              {t.error && <div className="mt-1 text-xs text-red-600">{t.error}</div>}
            </div>
            <div className="flex gap-2">
              {t.status === "waiting_for_approval" && (
                <button onClick={() => approve(t.id)} className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white">
                  Approve
                </button>
              )}
              {(t.status === "pending" || t.status === "waiting_for_approval") && (
                <button onClick={() => cancel(t.id)} className="rounded border px-3 py-1.5 text-xs">
                  Cancel
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
`,
    },
  ];

  return [workflowFile, ...androidFiles, ...stackFiles];
}
