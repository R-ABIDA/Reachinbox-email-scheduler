import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  MailCheck,
  RefreshCw,
  Send,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { extractApiErrorMessage, systemApi } from '../services/api';
import type { QueueStats, SystemHealth } from '../types';

export function SettingsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [queueStats, setQueueStats] = useState<QueueStats | null>(null);
  const [loading, setLoading] = useState(true);

  const [testRecipient, setTestRecipient] = useState(user?.email ?? '');
  const [sendingTest, setSendingTest] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const [h, q] = await Promise.all([
        systemApi.getHealth(),
        systemApi.getQueueStats().catch(() => null),
      ]);
      setHealth(h);
      setQueueStats(q);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to load system health',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTest(true);
    setPreviewUrl(null);
    try {
      const res = await systemApi.sendTestEmail(testRecipient.trim() || undefined);
      setPreviewUrl(res.etherealPreviewUrl);
      showToast({
        type: 'success',
        title: 'Test email dispatched',
        description: `Message-ID: ${res.messageId}`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'SMTP test send failed',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleReconcile = async () => {
    setReconciling(true);
    try {
      await systemApi.reconcileQueue();
      showToast({
        type: 'success',
        title: 'Outbox & BullMQ reconciliation complete',
      });
      await loadDiagnostics();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Reconciliation failed',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setReconciling(false);
    }
  };

  const ServiceBadge = ({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) => (
    <div className="rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-3">
      <div>
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        {detail && <p className="text-xs text-slate-500 mt-0.5 break-all">{detail}</p>}
      </div>
      {ok ? (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
          <CheckCircle2 className="h-3.5 w-3.5" /> Healthy
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-full">
          <XCircle className="h-3.5 w-3.5" /> Unavailable
        </span>
      )}
    </div>
  );

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Application Settings & Diagnostics</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Inspect live infrastructure health, test SMTP delivery, and run outbox recovery.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDiagnostics()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Health
        </button>
      </div>

      {/* Infrastructure Health */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Activity className="h-4 w-4 text-emerald-600" />
          Infrastructure Connections
        </div>

        {health ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ServiceBadge
              ok={health.services.database.ok}
              label="PostgreSQL (Prisma)"
              detail={
                health.services.database.ok
                  ? `Connected (${health.services.database.latencyMs}ms)`
                  : health.services.database.error
              }
            />
            <ServiceBadge
              ok={health.services.redis.ok}
              label="Redis (BullMQ & Rate Limiter)"
              detail={
                health.services.redis.ok
                  ? `PONG (${health.services.redis.latencyMs}ms)`
                  : health.services.redis.error
              }
            />
            <ServiceBadge
              ok={health.services.elasticsearch.ok}
              label="Elasticsearch"
              detail={
                health.services.elasticsearch.ok
                  ? `Cluster status: ${health.services.elasticsearch.status}`
                  : health.services.elasticsearch.error
              }
            />
            <ServiceBadge
              ok={health.services.smtp.ok}
              label="Nodemailer SMTP"
              detail={
                health.services.smtp.ok
                  ? `${health.services.smtp.host}:${health.services.smtp.port} verified`
                  : health.services.smtp.error
              }
            />
          </div>
        ) : (
          <p className="text-xs text-slate-500">Loading health diagnostics...</p>
        )}
      </div>

      {/* SMTP Test Delivery */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <MailCheck className="h-4 w-4 text-emerald-600" />
          SMTP Verification & Test Email
        </div>
        <form onSubmit={handleSendTest} className="flex flex-wrap items-center gap-3">
          <input
            type="email"
            value={testRecipient}
            onChange={(e) => setTestRecipient(e.target.value)}
            placeholder="Recipient email for test..."
            required
            className="flex-1 min-w-[240px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={sendingTest}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {sendingTest ? 'Sending...' : 'Send Test Email'}
          </button>
        </form>

        {previewUrl && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 flex items-center justify-between text-xs">
            <span className="font-medium text-emerald-900">Ethereal Test Preview Ready</span>
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
            >
              View in Ethereal <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </div>

      {/* Outbox & Recovery */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Wrench className="h-4 w-4 text-emerald-600" />
            Outbox & BullMQ Job Recovery
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Reconcile PostgreSQL email & outbox records with active BullMQ jobs in Redis.
            {queueStats ? ` Currently ${queueStats.waiting} waiting, ${queueStats.delayed} delayed.` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleReconcile()}
          disabled={reconciling}
          className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 disabled:opacity-50"
        >
          {reconciling ? 'Reconciling...' : 'Run Reconciliation'}
        </button>
      </div>
    </div>
  );
}

