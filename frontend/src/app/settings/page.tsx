'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  ExternalLink,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { PageHeader } from '@/components/ui/PageHeader';
import { disconnectGoogle, getGoogleAuthUrl, getHealthStatus } from '@/lib/api';
import { HealthResponse } from '@/types';

export default function SettingsPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [alert, setAlert] = useState<{ variant: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  const checkHealth = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getHealthStatus();
      setHealth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach backend API');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gmailStatus = params.get('gmail');
    const gmailEmail = params.get('email');
    const gmailError = params.get('gmail_error');

    if (gmailStatus === 'connected') {
      setAlert({
        variant: 'success',
        message: gmailEmail
          ? `Connected Gmail account (${gmailEmail}) via OAuth 2.0.`
          : 'Connected Gmail account via OAuth 2.0.',
      });
      window.history.replaceState({}, '', '/settings');
    } else if (gmailError) {
      setAlert({
        variant: 'error',
        message: gmailError,
      });
      window.history.replaceState({}, '', '/settings');
    }

    void checkHealth();
  }, []);

  const handleConnectGmail = async () => {
    setOauthBusy(true);
    setAlert(null);
    try {
      const authUrl = await getGoogleAuthUrl();
      window.location.href = authUrl;
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Unable to start Google OAuth flow.',
      });
      setOauthBusy(false);
    }
  };

  const handleDisconnectGmail = async () => {
    setOauthBusy(true);
    setAlert(null);
    try {
      await disconnectGoogle();
      await checkHealth();
      setAlert({
        variant: 'info',
        message: 'Disconnected Gmail account.',
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to disconnect Gmail.',
      });
    } finally {
      setOauthBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage MySQL database health, Gemini Flash configuration, and your Gmail OAuth 2.0 connection."
        actions={
          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Test Connections
          </button>
        }
      />

      {alert ? (
        <AlertBanner
          variant={alert.variant}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        {/* MySQL Status */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Database className="h-5 w-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">MySQL Database</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                health?.database.connected
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {loading ? 'Checking...' : health?.database.connected ? 'Connected' : 'Not Connected'}
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {error
              ? error
              : health?.database.connected
                ? `Connected to ${health.database.host}:${health.database.port} (${health.database.database}).`
                : health?.database.error ||
                  'Configure DB_* variables in backend/.env and run npm run db:init.'}
          </p>
        </div>

        {/* Review & Send Policy */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-semibold text-slate-900">Email Sending Mode</h2>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              Review &amp; Send
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            Strictly enforced. Every email draft requires explicit individual approval before Gmail
            delivery.
          </p>
        </div>

        {/* Gemini AI Status */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">Gemini AI</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                health?.gemini?.configured
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {loading
                ? 'Checking...'
                : health?.gemini?.configured
                  ? 'Configured'
                  : 'Missing Key'}
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {health?.gemini?.configured
              ? `Using official @google/genai SDK with model "${health.gemini.model}". API key stays private on the backend.`
              : 'Set GEMINI_API_KEY and GEMINI_MODEL in backend/.env and restart the backend.'}
          </p>
        </div>

        {/* Gmail OAuth 2.0 */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Mail className="h-5 w-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">Gmail OAuth 2.0</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                health?.gmail?.connected && !health?.gmail?.hasSendScope
                  ? 'bg-rose-50 text-rose-700'
                  : health?.gmail?.connected
                    ? 'bg-emerald-50 text-emerald-700'
                    : health?.gmail?.oauthConfigured
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-600'
              }`}
            >
              {loading
                ? 'Checking...'
                : health?.gmail?.connected && !health?.gmail?.hasSendScope
                  ? 'Send Scope Missing'
                  : health?.gmail?.connected
                    ? 'Connected'
                    : health?.gmail?.oauthConfigured
                      ? 'Ready to Connect'
                      : 'Not Configured'}
            </span>
          </div>

          {health?.gmail?.connected ? (
            <div className="mt-3 space-y-3">
              <p className="flex items-center gap-1.5 text-sm text-slate-700">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Signed in as{' '}
                <span className="font-semibold">
                  {health.gmail.emailAddress || 'Connected Google Account'}
                </span>
              </p>

              {/* Warn when the stored token is missing the gmail.send scope */}
              {health.gmail.connected && !health.gmail.hasSendScope ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  <span className="mt-0.5 shrink-0 text-rose-500">⚠</span>
                  <div>
                    <p className="font-semibold">Send permission not granted</p>
                    <p className="mt-0.5">
                      This connection is missing the <code className="rounded bg-rose-100 px-1">gmail.send</code> scope.
                      Emails cannot be delivered until you reconnect and approve send access.
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleConnectGmail()}
                  disabled={oauthBusy}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-60 ${
                    health.gmail.connected && !health.gmail.hasSendScope
                      ? 'border-rose-300 bg-rose-600 text-white hover:bg-rose-700'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {health.gmail.connected && !health.gmail.hasSendScope
                    ? 'Reconnect & Grant Send Access'
                    : 'Reconnect'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnectGmail()}
                  disabled={oauthBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </div>
            </div>
          ) : health?.gmail?.oauthConfigured ? (
            <div className="mt-3 space-y-3">
              <p className="text-sm text-slate-600">
                Google OAuth credentials are configured. Connect your Gmail account to send approved
                emails with PDF resume attachments.
              </p>
              <button
                type="button"
                onClick={() => void handleConnectGmail()}
                disabled={oauthBusy}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {oauthBusy ? 'Redirecting to Google...' : 'Connect Gmail Account'}
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2 text-xs text-slate-600">
              <p>
                To enable Gmail sending, create a free Google Cloud OAuth 2.0 Web Client and add
                these variables to <code className="rounded bg-slate-100 px-1 py-0.5">backend/.env</code>:
              </p>
              <ul className="list-disc space-y-1 pl-4 text-slate-700">
                <li>
                  <code>GOOGLE_CLIENT_ID</code> &amp; <code>GOOGLE_CLIENT_SECRET</code>
                </li>
                <li>
                  <code>GOOGLE_REDIRECT_URI=http://localhost:5000/api/auth/google/callback</code>
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
