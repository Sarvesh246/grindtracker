'use client'
import GarminPersonalSettings from './GarminPersonalSettings'
import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createClient, getClientUser } from '@/lib/supabase/client'
import { useDemoMode } from '@/lib/contexts/DemoModeContext'
import type { GarminPreview, GarminWorkerMessage } from '@/lib/health/garminExport'
import { dateLabel, durationShort } from '@/lib/health/model'
import { sourceLabel } from '@/lib/health/reconcile'
import './health-import.css'

type Summary = { source: string; nights: number; latest: string }
const ENDPOINT_PATH = '/api/watch/v1/health-import'

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function CopyBlock({ text, label }: { text: string; label: string }) {
  const [feedback, setFeedback] = useState('')
  return (
    <div className="hi-code">
      <div className="hi-code-head">
        <span>{label}</span>
        <button type="button" className="hi-secondary press" data-haptic="light"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={async () => setFeedback(await copy(text) ? 'Copied' : 'Select the text to copy it manually.')}>
          Copy
        </button>
      </div>
      <pre tabIndex={0} aria-label={label}>{text}</pre>
      <p className="hi-feedback" role="status">{feedback}</p>
    </div>
  )
}

function ImportMethod({ title, hint, icon, children }: {
  title: string
  hint: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <details className="hi-method">
      <summary>
        <span className="hi-icon" aria-hidden="true">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
        </span>
        <span className="hi-method-label"><strong>{title}</strong><small>{hint}</small></span>
      </summary>
      <div className="hi-method-body">{children}</div>
    </details>
  )
}

/** Mints a device token (shown once) for the Shortcut or script; revoke it under Watch below. */
function TokenMaker({ name, onToken }: { name: string; onToken: (token: string) => void }) {
  const client = useMemo(() => createClient(), [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [token, setToken] = useState('')
  async function create() {
    setBusy(true)
    setError('')
    const { data, error: err } = await client.rpc('create_watch_device', { p_name: name })
    setBusy(false)
    const made = (data as { token?: string } | null)?.token
    if (err || !made) {
      setError(
        /LIMIT/.test(err?.message ?? '')
          ? 'You have 10 active devices. Revoke one in Devices on this tab.'
          : 'Couldn’t create a token. Try again.'
      )
      return
    }
    setToken(made)
    onToken(made)
    window.dispatchEvent(new CustomEvent('grind:watch-devices-changed', { detail: 'created' }))
  }
  // A revoke anywhere else may have killed the token on screen, so never keep showing it.
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent).detail === 'revoked') {
        setToken('')
        onToken('')
      }
    }
    window.addEventListener('grind:watch-devices-changed', onChange)
    return () => window.removeEventListener('grind:watch-devices-changed', onChange)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (token)
    return (
      <div className="hi-token">
        <p>
          <strong>Copy this token now.</strong> It is shown once and stored only as a hash. Revoke
          it any time in Devices on this tab.
        </p>
        <CopyBlock text={token} label="Device token" />
        <button
          type="button"
          className="hi-secondary press"
          data-haptic="light"
          onClick={() => {
            setToken('')
            onToken('')
          }}
        >
          Create another token
        </button>
      </div>
    )
  return (
    <div>
      <button
        type="button"
        className="hi-primary press"
        data-haptic="light"
        disabled={busy}
        onClick={create}
      >
        {busy ? 'Creating…' : `Create “${name}” token`}
      </button>
      {error && (
        <p role="alert" className="hi-error">
          {error}
        </p>
      )}
    </div>
  )
}

export default function HealthImportSettings({ garminPersonalAvailable }: { garminPersonalAvailable?: boolean } = {}) {
  const client = useMemo(() => createClient(), [])
  const { demoMode } = useDemoMode()
  const [sources, setSources] = useState<Summary[]>([])
  const [preview, setPreview] = useState<GarminPreview | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [token, setToken] = useState('')
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => 'https://YOUR-GRIND-DOMAIN'
  )
  // Null on the server and first client render, so the markup matches; the
  // real zone fills in after hydration.
  const zone = useSyncExternalStore(
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null
  )

  const workerRef = useRef<Worker | null>(null)
  const importAbortRef = useRef<AbortController | null>(null)
  useEffect(() => () => {
    workerRef.current?.terminate()
    importAbortRef.current?.abort()
  }, [])

  const [reload, setReload] = useState(0)
  useEffect(() => {
    let disposed = false
    void (async () => {
      if (demoMode) return
      const user = await getClientUser(client)
      if (!user || disposed) return
      const { data, error } = await client
        .from('sleep_sessions')
        .select('source,wake_date')
        .eq('user_id', user.id)
        .eq('kind', 'main')
        .order('wake_date', { ascending: false })
        .limit(1500)
      if (error || !data || disposed) return
      const map = new Map<string, Summary>()
      for (const row of data as { source: string; wake_date: string }[]) {
        const cur = map.get(row.source)
        if (cur) cur.nights++
        else map.set(row.source, { source: row.source, nights: 1, latest: row.wake_date })
      }
      setSources([...map.values()])
    })()
    return () => {
      disposed = true
    }
  }, [client, demoMode, reload])
  useEffect(() => {
    const again = () => setReload((n) => n + 1)
    window.addEventListener('grind:health-updated', again)
    return () => window.removeEventListener('grind:health-updated', again)
  }, [])

  function onFiles(files: FileList | null) {
    if (!files?.length || busy || demoMode) return
    setBusy(true)
    setPreview(null)
    setStatus('Reading your export…')
    try {
      const worker = new Worker(new URL('../../lib/health/garminExport.worker.ts', import.meta.url))
      workerRef.current = worker
      function finish() {
        worker.terminate()
        workerRef.current = null
        setBusy(false)
      }
      worker.onmessage = ({ data }: MessageEvent<GarminWorkerMessage>) => {
        if (workerRef.current !== worker) return
        if (data.type === 'progress') {
          setStatus(data.text)
          return
        }
        if (data.type === 'done') setPreview(data.preview)
        setStatus(data.type === 'error' ? data.text : '')
        finish()
      }
      worker.onerror = () => {
        if (workerRef.current !== worker) return
        setStatus('Could not read that export. Try the sleepData.json files.')
        finish()
      }
      worker.postMessage({ files: Array.from(files), zone: zone ?? undefined })
    } catch {
      setStatus('Could not start the file reader. Try again.')
      setBusy(false)
    }
  }

  function cancelFileImport() {
    if (workerRef.current) {
      workerRef.current.terminate()
      workerRef.current = null
      setBusy(false)
      setStatus('File inspection canceled.')
    }
    importAbortRef.current?.abort()
  }

  async function runImport() {
    if (!preview || busy || demoMode) return
    setBusy(true)
    const abort = new AbortController()
    importAbortRef.current = abort
    try {
      for (let i = 0; i < preview.batches.length; i++) {
        if (abort.signal.aborted) return
        setStatus(`Importing ${i + 1} of ${preview.batches.length}…`)
        const { error } = await client.rpc('import_health_batch', {
          p_source: 'garmin_export',
          p_batch: preview.batches[i]
        }).abortSignal(abort.signal)
        if (abort.signal.aborted) {
          setStatus(`Import canceled after ${i} confirmed batches. You can safely import again.`)
          return
        }
        if (error) {
          setStatus(
            /PAUSED/.test(error.message)
              ? 'Health collection is paused. Resume it under Watch → Privacy, then import again.'
              : `Stopped after ${i} of ${preview.batches.length} batches. Nothing is duplicated if you try again.`
          )
          return
        }
      }
      setStatus(`Imported ${preview.accepted} nights.`)
      setPreview(null)
      window.dispatchEvent(new Event('grind:health-updated'))
    } finally {
      importAbortRef.current = null
      setBusy(false)
    }
  }

  const shortcutJson = `{
  "kind": "apple_health",
  "timezone": "${zone ?? 'Area/City'}",
  "token": "gwt_…",
  "samples": "2026-11-15T23:40:00-06:00 | 2026-11-16T01:10:00-06:00 | Core\\n2026-11-16T01:10:00-06:00 | 2026-11-16T02:10:00-06:00 | Deep"
}`
  const scriptEnv = `pip install "garminconnect>=0.3,<0.4"
export GRIND_URL="${origin}"
export GRIND_TOKEN="${token || 'gwt_… (create a token above)'}"
python3 garmin-sleep-sync.py --days 7 --require-hrv`
  const windowsScriptEnv = `py -m pip install "garminconnect>=0.3,<0.4"
$env:GRIND_URL = "${origin}"
$env:GRIND_TOKEN = "${token || "gwt_… (create a token above)"}"
py .\\garmin-sleep-sync.py --days 7 --require-hrv`

  return (
    <section id="health-import" className="hi" aria-labelledby="health-import-title">
      <header className="hi-head">
        <span className="hi-icon hi-icon-hero" aria-hidden="true">
          <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12.4 3a8.8 8.8 0 1 0 8.6 10.6A7.1 7.1 0 0 1 12.4 3ZM18 3v6m-3-3h6" />
          </svg>
        </span>
        <div>
          <h3 id="health-import-title">Sleep &amp; health sources</h3>
          <p>GRIND combines your sources each night, using the most detailed record first and filling in any gaps.</p>
        </div>
      </header>

      <div className="hi-body">
        {garminPersonalAvailable && !demoMode && <GarminPersonalSettings />}

        {sources.length > 0 && (
          <div className="hi-group">
            <h4 id="health-import-history">Sleep history by source</h4>
            <ul className="hi-sources" role="list" aria-labelledby="health-import-history">
              {sources.map((s) => (
                <li key={s.source}>
                  <span><strong>{sourceLabel(s.source)}</strong><small>Latest {dateLabel(s.latest)}</small></span>
                  <span className="hi-night-count"><b>{s.nights}</b> {s.nights === 1 ? 'night' : 'nights'}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="hi-group">
          <h4>Import methods</h4>
          <div className="hi-methods">
            <div className="hi-file-method">
              <ImportMethod title="Garmin data export" hint="Upload a ZIP or sleep data files"
                icon={<path d="M4 7h16v13H4zM3 3h18v4H3zM12 10v6m-3-3 3 3 3-3" />}>
                <p>In Garmin Connect on the web, go to <b>Account → Data Management → Export Your Data</b>.
                  Garmin emails a download link, usually within a day or two.</p>
                <p>
                  Choose the ZIP or the <code>*_sleepData.json</code> and <code>*_healthStatusData.json</code>{' '}
                  files from <code>DI_CONNECT/DI-Connect-Wellness</code>. The health status file adds overnight HRV.
                </p>
                <p className="hi-note">Files are read on this device. GRIND receives sleep nights and naps, with stage totals.</p>
                <div className="hi-actions">
                  <label className="hi-primary hi-file press" aria-disabled={busy || demoMode}>
                    Choose export file…
                    <input
                      type="file"
                      accept=".json,.zip,application/json,application/zip"
                      multiple
                      disabled={busy || demoMode}
                      onChange={(e) => {
                        void onFiles(e.target.files)
                        e.target.value = ''
                      }}
                    />
                  </label>
                  {busy && (
                    <button type="button" className="hi-secondary press" data-haptic="light" onClick={cancelFileImport}>Cancel</button>
                  )}
                </div>
                {preview && (
                  <div className="hi-preview">
                    <p>
                      <strong>{preview.found} nights</strong> found, {dateLabel(preview.from)} to{' '}
                      {dateLabel(preview.to)}. <strong>{preview.accepted}</strong> can be imported (GRIND
                      keeps the last 180 days).
                      {preview.skipped.length > 0 && ` ${preview.skipped.length} skipped.`}
                    </p>
                    <table>
                      <caption>Most recent nights in this file</caption>
                      <thead>
                        <tr>
                          <th scope="col">Wake date</th>
                          <th scope="col">Sleep</th>
                          <th scope="col">Score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.recent.map((n) => (
                          <tr key={n.provider_id}>
                            <th scope="row">{dateLabel(n.wake_date)}</th>
                            <td>{durationShort(n.duration_seconds)}</td>
                            <td>{n.score ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="hi-note">
                      Check these against Garmin Connect before importing. Re-importing is safe: nights are
                      matched, not duplicated.
                    </p>
                    <button
                      type="button"
                      className="hi-primary press"
                      data-haptic="medium"
                      disabled={busy || preview.accepted === 0}
                      onClick={runImport}
                    >
                      Import {preview.accepted} nights
                    </button>
                  </div>
                )}
              </ImportMethod>
              <p role="status" className="hi-feedback">{status}</p>
            </div>

            <ImportMethod title="Apple Health" hint="Send sleep with an iPhone Shortcut"
              icon={<path d="M20.8 5.8a4.6 4.6 0 0 0-6.5 0L12 8.1 9.7 5.8a4.6 4.6 0 0 0-6.5 6.5l8.8 8.8 8.8-8.8a4.6 4.6 0 0 0 0-6.5Z" />}>
              <p>
                GRIND is a web app, so it can’t read Apple Health itself, but the iPhone Shortcuts app
                can, and it can send what it reads to GRIND. First check that your Garmin nights are in
                Apple Health: Health → Browse → Sleep → Data Sources. If only Apple Watch or iPhone
                entries appear, this route won’t help; use the export or the script.
              </p>
              <TokenMaker name="Apple Health Shortcut" onToken={() => {}} />
              <ol className="hi-steps">
                <li>
                  In Shortcuts, create a shortcut. Add <b>Find Health Samples</b>: Type = Sleep Analysis,
                  Start Date is in the last 3 days, sort by Start Date (oldest first).
                </li>
                <li>
                  Add <b>Repeat with Each</b> over the samples. Inside it: <b>Format Date</b> (Start Date,
                  ISO 8601), <b>Format Date</b> (End Date, ISO 8601), then a <b>Text</b> action with{' '}
                  <code>start | end | value</code> built from those two results and the sample’s Value,
                  then <b>Add to Variable</b> named lines.
                </li>
                <li>
                  After the loop, <b>Combine Text</b> (lines, New Lines).
                </li>
                <li>
                  Add <b>Get Contents of URL</b>: URL <code>{origin + ENDPOINT_PATH}</code>, method POST,
                  request body JSON with <code>kind</code> = apple_health, <code>timezone</code> = {zone ?? 'your time zone'},{' '}
                  <code>token</code> = your token, and <code>samples</code> = the combined text. A header
                  is optional.
                </li>
                <li>
                  Add <b>Show Result</b>. A reply starting {'{"imported": 1'} means it worked.
                </li>
                <li>
                  Optional: Automation → Sleep Focus turns off (or a time each morning) → Run Shortcut,
                  “Run Immediately”. Manual runs work any time.
                </li>
              </ol>
              <CopyBlock text={shortcutJson} label="Example request body" />
              <p className="hi-note">
                Apple Health sleep gives times and stages only. GRIND ignores Apple’s HRV, which is measured
                differently from Garmin’s, and doesn’t infer stages from untyped “Asleep” entries. Action
                names can differ between iOS versions; use the closest match.
              </p>
            </ImportMethod>

            <ImportMethod title="Garmin sync script" hint="Unofficial · your account only"
              icon={<path d="M3 5h18v14H3zM7 9l3 3-3 3m6 0h4" />}>
              <p className="hi-warn">
                This logs in to Garmin’s private web API using a community library. That is against
                Garmin’s terms, can break without notice, and should only ever be used for your own
                account. Your Garmin password is typed on your computer and never sent to GRIND; only
                sleep nights are uploaded with the token below.
              </p>
              <TokenMaker name="Garmin sync script" onToken={setToken} />
              <p>
                <a href="/tools/garmin-sleep-sync.py" download>
                  Download garmin-sleep-sync.py
                </a>{' '}
                then run it where Python 3 is installed (a Mac, PC or a small always-on box). Schedule it
                each morning with Windows Task Scheduler, cron or launchd. Add{' '}
                <code>--non-interactive</code> to scheduled runs after the first sign-in.
              </p>
              <CopyBlock text={scriptEnv} label="macOS or Linux commands" />
              <CopyBlock text={windowsScriptEnv} label="Windows PowerShell commands" />
              <p className="hi-note">
                Use <code>--dry-run --require-hrv</code> to check Garmin first without a GRIND token or an upload.
                The script prints which dates have overnight HRV.
              </p>
            </ImportMethod>
          </div>
        </div>
        {demoMode && <p className="hi-note">File imports are disabled in Demo Mode.</p>}
      </div>
    </section>
  )
}
