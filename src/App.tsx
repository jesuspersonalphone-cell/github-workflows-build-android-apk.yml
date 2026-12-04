import { useMemo, useState } from 'react';
import JSZip from 'jszip';
import { Check, Copy, Download, FileCode2, FolderArchive, Search } from 'lucide-react';
import {
  AndroidBuildConfig,
  BundleFile,
  buildBundleFiles,
} from './data/bundleFiles';

type CategoryFilter = 'all' | BundleFile['category'];

const CATEGORY_LABELS: Record<BundleFile['category'], string> = {
  workflow: 'CI Workflow',
  android: 'Android Shell',
  worker: 'FastAPI Worker',
  db: 'DB & Scheduler',
  web: 'Web App',
  docs: 'Docs',
};

const QUICK_TABS = [
  '.github/workflows/build-android-apk.yml',
  '03-android-shell/gradle.properties',
  '03-android-shell/app/build.gradle.kts',
  '03-android-shell/gradle/wrapper/gradle-wrapper.properties',
  '03-android-shell/app/src/main/AndroidManifest.xml',
];

function formatBytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

export default function App() {
  const [config, setConfig] = useState<AndroidBuildConfig>({
    workerBaseUrl: 'http://10.0.2.2:8080',
    applicationId: 'com.aplusglobal.digitwin',
    versionName: '0.1.0',
    versionCode: 1,
    defaultBuildType: 'debug',
    allowCleartext: true,
    includeFullStack: true,
  });

  const [selectedPath, setSelectedPath] = useState<string>(
    '.github/workflows/build-android-apk.yml'
  );
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const files = useMemo(() => buildBundleFiles(config), [config]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0],
    [files, selectedPath]
  );

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      const matchesCategory = categoryFilter === 'all' || f.category === categoryFilter;
      const matchesQuery = !q || f.path.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [files, categoryFilter, searchQuery]);

  const totalBytes = useMemo(
    () => files.reduce((acc, file) => acc + formatBytes(file.content), 0),
    [files]
  );

  const urlUsesHttp = config.workerBaseUrl.trim().toLowerCase().startsWith('http://');
  const urlValid = /^https?:\/\/.+/.test(config.workerBaseUrl.trim());

  async function handleCopy(path: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPath(path);
      setTimeout(() => {
        setCopiedPath((prev) => (prev === path ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }

  function handleDownloadSingleFile(filename: string, content: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleDownloadBundleZip() {
    if (downloadingZip) return;
    setDownloadingZip(true);
    try {
      const zip = new JSZip();
      for (const file of files) {
        zip.file(file.path, file.content.endsWith('\n') ? file.content : `${file.content}\n`);
      }
      const blob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = config.includeFullStack
        ? 'digitwin-full-implementation-apk-ci.zip'
        : 'digitwin-android-apk-ci.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingZip(false);
    }
  }

  const workflowContent =
    files.find((f) => f.path === '.github/workflows/build-android-apk.yml')?.content ?? '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-3.5">
          <a
            href="#configure"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            DigiTwin
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#configure"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Configure
            </a>
            <a
              href="#inspector"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              CI Workflow
            </a>
            <a
              href="#manifest"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Manifest
            </a>
            <a
              href="#guide"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Push Guide
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleDownloadBundleZip}
              disabled={downloadingZip}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <FolderArchive className="h-4 w-4" aria-hidden="true" />
              <span>{downloadingZip ? 'Packaging…' : 'Download Bundle (.zip)'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-10 px-6 py-8">
        <section className="flex flex-col gap-4 border-b border-slate-200 pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-medium text-slate-500">
              GitHub Actions Android CI · ubuntu-latest · JDK 17 · Android SDK 34 · Gradle 8.7
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 text-balance">
              DigiTwin Android APK Build Pipeline
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              Configure your worker endpoint and Android build settings, then download the updated bundle or copy the GitHub Actions workflow to compile <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800">app-debug.apk</code> automatically on every push.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-6 border border-slate-200 bg-white px-5 py-3.5 rounded-xl shrink-0">
            <div>
              <div className="text-xs text-slate-500">Files in Bundle</div>
              <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                {files.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Target SDK</div>
              <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                API 34
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Bundle Size</div>
              <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
                {(totalBytes / 1024).toFixed(1)} KB
              </div>
            </div>
          </div>
        </section>

        <section id="configure" className="grid gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Android &amp; CI Configuration
              </h2>
              <p className="text-xs text-slate-500">
                Applied directly to <code className="font-mono">app/build.gradle.kts</code>, <code className="font-mono">AndroidManifest.xml</code>, and the workflow file.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="worker-url"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Worker Base URL
                </label>
                <input
                  id="worker-url"
                  type="url"
                  value={config.workerBaseUrl}
                  onChange={(e) => {
                    const nextUrl = e.target.value;
                    setConfig((prev) => ({
                      ...prev,
                      workerBaseUrl: nextUrl,
                      allowCleartext: nextUrl.trim().toLowerCase().startsWith('http://')
                        ? true
                        : prev.allowCleartext,
                    }));
                  }}
                  placeholder="https://worker.example.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                {!urlValid && (
                  <p className="mt-1 text-xs text-red-600">
                    Enter a valid http:// or https:// worker URL.
                  </p>
                )}
                {urlValid && urlUsesHttp && (
                  <p className="mt-1 text-xs text-amber-700">
                    HTTP URL detected (10.0.2.2 works on Android Emulator; use HTTPS for physical devices).
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="app-id"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Application ID
                </label>
                <input
                  id="app-id"
                  type="text"
                  value={config.applicationId}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, applicationId: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="version-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Version Name
                  </label>
                  <input
                    id="version-name"
                    type="text"
                    value={config.versionName}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, versionName: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="version-code"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Version Code
                  </label>
                  <input
                    id="version-code"
                    type="number"
                    min={1}
                    value={config.versionCode}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        versionCode: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Default CI Build Variant
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, defaultBuildType: 'debug' }))
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      config.defaultBuildType === 'debug'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Debug APK
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, defaultBuildType: 'release' }))
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      config.defaultBuildType === 'release'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Release Unsigned
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Archive Contents
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, includeFullStack: true }))
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      config.includeFullStack
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Full Stack + CI
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, includeFullStack: false }))
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      !config.includeFullStack
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Android + CI Only
                  </button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.allowCleartext}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, allowCleartext: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span className="text-xs leading-relaxed text-slate-600">
                  Enable <code className="font-mono text-slate-800">usesCleartextTraffic</code> in AndroidManifest (required for local <code className="font-mono text-slate-800">http://10.0.2.2</code>)
                </span>
              </label>
            </div>

            <div className="border-t border-slate-200 pt-4 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleDownloadBundleZip}
                disabled={downloadingZip}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
              >
                <FolderArchive className="h-4 w-4" aria-hidden="true" />
                <span>
                  {downloadingZip
                    ? 'Building Archive…'
                    : `Download Updated Bundle (${files.length} files)`}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleDownloadSingleFile('build-android-apk.yml', workflowContent)
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download build-android-apk.yml</span>
              </button>
            </div>
          </div>

          <div
            id="inspector"
            className="lg:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2 min-w-0">
                <FileCode2 className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
                <span className="truncate font-mono text-xs font-medium text-slate-900">
                  {activeFile.path}
                </span>
                <span className="text-xs text-slate-400 shrink-0" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                  {activeFile.content.split('\n').length} lines
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopy(activeFile.path, activeFile.content)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  {copiedPath === activeFile.path ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadSingleFile(
                      activeFile.path.split('/').pop() || 'file.txt',
                      activeFile.content
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save File</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2">
              {QUICK_TABS.map((path) => {
                const label = path.split('/').pop() ?? path;
                const isActive = activeFile.path === path;
                return (
                  <button
                    key={path}
                    type="button"
                    onClick={() => setSelectedPath(path)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="max-h-[540px] overflow-auto bg-slate-950 p-5 text-slate-100">
              <pre className="text-xs leading-relaxed font-mono">
                <code>{activeFile.content}</code>
              </pre>
            </div>
          </div>
        </section>

        <section
          id="manifest"
          className="rounded-xl border border-slate-200 bg-white overflow-hidden"
        >
          <div className="flex flex-col gap-4 border-b border-slate-200 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Bundle File Manifest
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Includes AndroidX <code className="font-mono">gradle.properties</code> fix, Gradle 8.7 wrapper properties, and root GitHub Actions APK workflow.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter paths…"
                  aria-label="Filter bundle paths"
                  className="w-52 rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 overflow-x-auto">
                {(
                  ['all', 'workflow', 'android', 'worker', 'db', 'web'] as CategoryFilter[]
                ).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      categoryFilter === cat
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-medium">File Path</th>
                  <th className="px-6 py-3 font-medium">Module</th>
                  <th className="px-6 py-3 font-medium text-right">Lines</th>
                  <th className="px-6 py-3 font-medium text-right">Size</th>
                  <th className="px-6 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFiles.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-slate-500">
                      No bundle files match your current filter.
                    </td>
                  </tr>
                ) : (
                  filteredFiles.map((file) => {
                    const isSelected = file.path === activeFile.path;
                    const lines = file.content.split('\n').length;
                    const bytes = formatBytes(file.content);
                    return (
                      <tr
                        key={file.path}
                        className={`transition-colors ${
                          isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="px-6 py-2.5 font-mono text-slate-900">
                          <button
                            type="button"
                            onClick={() => setSelectedPath(file.path)}
                            className="text-left hover:underline focus-visible:outline-none"
                          >
                            {file.path}
                          </button>
                        </td>
                        <td className="px-6 py-2.5 text-slate-600 whitespace-nowrap">
                          {CATEGORY_LABELS[file.category]}
                        </td>
                        <td className="px-6 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {lines}
                        </td>
                        <td className="px-6 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {bytes.toLocaleString()} B
                        </td>
                        <td className="px-6 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPath(file.path)}
                            className="font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
                          >
                            {isSelected ? 'Viewing' : 'Inspect'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section id="guide" className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              How to Produce &amp; Install the APK via GitHub Actions
            </h2>
            <p className="text-xs text-slate-500">
              No local Android Studio or JDK installation required—GitHub&apos;s <code className="font-mono">ubuntu-latest</code> runner builds and signs the debug APK.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-4 pt-1">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">
                01. Download &amp; Extract
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Click <strong>Download Bundle (.zip)</strong> and extract it into your GitHub repository root so <code className="font-mono">.github/workflows/build-android-apk.yml</code> sits at the top level.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">
                02. Commit &amp; Push
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Push to <code className="font-mono">main</code> or <code className="font-mono">master</code>. GitHub automatically starts the workflow using JDK 17, Android SDK 34, and Gradle 8.7.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">
                03. Optional URL Override
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Set a repository variable <code className="font-mono">WORKER_BASE_URL</code> or pass a custom URL from <strong>Actions &gt; Run workflow</strong> without editing Gradle files.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">
                04. Download APK Artifact
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Open the finished workflow run and download <code className="font-mono">digitwin-apk-debug</code> containing <code className="font-mono">app-debug.apk</code> ready to install on Android 8.0+ (API 26+).
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
