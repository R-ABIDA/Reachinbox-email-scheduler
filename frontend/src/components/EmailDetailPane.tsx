import { ExternalLink, Mail, RefreshCw, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import type { EmailRecord } from '../types';
import { formatDateTime } from '../utils/format';
import { StatusBadge } from './StatusBadge';
import { Link } from 'react-router-dom';

interface EmailDetailPaneProps {
  email: EmailRecord | null;
  loading?: boolean;
  onRefresh?: () => void;
}

export function EmailDetailPane({ email, loading = false, onRefresh }: EmailDetailPaneProps) {
  if (loading) {
    return (
      <div className="h-full flex items-center justify-center p-8 text-sm text-slate-500">
        Loading email details...
      </div>
    );
  }

  if (!email) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <div className="h-12 w-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
          <Mail className="h-6 w-6" />
        </div>
        <p className="text-sm font-medium text-slate-800">Select an email to preview</p>
        <p className="text-xs text-slate-500 mt-1 max-w-xs">
          Inspect full message content, scheduled time, provider message ID, Ethereal preview link, and attempt history.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-white overflow-y-auto">
      <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-semibold text-slate-900 truncate">{email.subject}</h2>
            <StatusBadge status={email.status} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>
              To: <strong className="text-slate-800 font-medium">{email.recipientEmail}</strong>
            </span>
            {email.campaign && (
              <span>
                Campaign:{' '}
                <Link
                  to={`/campaigns/${email.campaign.id}`}
                  className="text-emerald-700 hover:underline font-medium"
                >
                  {email.campaign.name}
                </Link>
              </span>
            )}
          </div>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50"
            title="Refresh email details"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Delivery metadata grid */}
      <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <span className="text-slate-500 block">Scheduled For</span>
          <span className="font-medium text-slate-800">{formatDateTime(email.scheduledFor)}</span>
        </div>
        <div>
          <span className="text-slate-500 block">Sent At</span>
          <span className="font-medium text-slate-800">{formatDateTime(email.sentAt)}</span>
        </div>
        <div>
          <span className="text-slate-500 block">Attempts</span>
          <span className="font-medium text-slate-800">
            {email.attemptCount} / {email.maxAttempts}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">Job ID</span>
          <span className="font-mono text-[11px] text-slate-700 truncate block" title={email.bullmqJobId ?? ''}>
            {email.bullmqJobId ?? '—'}
          </span>
        </div>
      </div>

      {email.errorMessage && (
        <div className="mx-6 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-800">
          <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold">Delivery Error</p>
            <p className="mt-0.5 break-words">{email.errorMessage}</p>
          </div>
        </div>
      )}

      {email.etherealPreviewUrl && (
        <div className="mx-6 mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
          <span className="text-emerald-900 font-medium">
            Ethereal SMTP Preview Available
          </span>
          <a
            href={email.etherealPreviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
          >
            Open Preview <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {/* Email Body */}
      <div className="p-6 border-b border-slate-200">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
          Message Content
        </h3>
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
          {email.body}
        </div>
      </div>

      {/* Delivery Attempt Timeline */}
      <div className="p-6">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
          Delivery Attempt History
        </h3>
        {!email.attempts || email.attempts.length === 0 ? (
          <p className="text-xs text-slate-500">No delivery attempts recorded yet.</p>
        ) : (
          <div className="space-y-2.5">
            {email.attempts.map((attempt) => (
              <div
                key={attempt.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {attempt.status === 'SENT' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : attempt.status === 'DEFERRED_RATE_LIMIT' ? (
                    <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      Attempt #{attempt.attemptNumber} · {attempt.status.replace(/_/g, ' ')}
                    </p>
                    {attempt.errorMessage && (
                      <p className="text-slate-600 mt-0.5 break-words">{attempt.errorMessage}</p>
                    )}
                    {attempt.providerMessageId && (
                      <p className="text-slate-500 font-mono text-[11px] mt-0.5 truncate">
                        Message-ID: {attempt.providerMessageId}
                      </p>
                    )}
                  </div>
                </div>
                <span className="text-slate-400 shrink-0">
                  {formatDateTime(attempt.startedAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

