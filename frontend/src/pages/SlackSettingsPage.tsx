import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Lock, Slack, Unplug } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { useToast } from '../context/ToastContext';
import { extractApiErrorMessage, slackApi } from '../services/api';
import type { SlackStatus } from '../types';
import { formatDateTime } from '../utils/format';

export function SlackSettingsPage() {
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();

  const [status, setStatus] = useState<SlackStatus | null>(null);
  const [channels, setChannels] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const s = await slackApi.getStatus();
      setStatus(s);
      setSelectedChannelId(s.channelId ?? '');
      if (s.connected) {
        const ch = await slackApi.listChannels().catch(() => []);
        setChannels(ch);
      } else {
        setChannels([]);
      }
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to load Slack status',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const err = searchParams.get('error');
    const connected = searchParams.get('connected');
    if (err) {
      showToast({ type: 'error', title: 'Slack Connection Error', description: err });
    } else if (connected === 'true') {
      showToast({ type: 'success', title: 'Slack workspace connected' });
    }
  }, [searchParams, showToast]);

  const handleConnect = async () => {
    try {
      const url = await slackApi.getConnectUrl();
      window.location.href = url;
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Slack OAuth unavailable',
        description: extractApiErrorMessage(err),
      });
    }
  };

  const handleChannelSave = async () => {
    if (!selectedChannelId) return;
    const matched = channels.find((c) => c.id === selectedChannelId);
    try {
      await slackApi.updateChannel(
        selectedChannelId,
        matched ? `#${matched.name}` : undefined
      );
      showToast({ type: 'success', title: 'Notification channel updated' });
      await loadStatus();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to update channel',
        description: extractApiErrorMessage(err),
      });
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await slackApi.disconnect();
      setConfirmDisconnect(false);
      showToast({ type: 'info', title: 'Slack disconnected' });
      await loadStatus();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Disconnect failed',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Slack Rate-Limit Alerts</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Receive automatic Slack notifications whenever an active campaign hits your hourly sending limit.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
        {loading ? (
          <p className="text-sm text-slate-500">Checking Slack integration status...</p>
        ) : !status?.configured ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-900">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-sm">Slack OAuth Setup Required</p>
              <p className="mt-1 leading-relaxed">
                Configure <code className="font-mono bg-amber-100 px-1 rounded">SLACK_CLIENT_ID</code>,{' '}
                <code className="font-mono bg-amber-100 px-1 rounded">SLACK_CLIENT_SECRET</code>, and a
                64-character hex{' '}
                <code className="font-mono bg-amber-100 px-1 rounded">SLACK_TOKEN_ENCRYPTION_KEY</code>{' '}
                in your backend <code className="font-mono bg-amber-100 px-1 rounded">.env</code> file.
              </p>
            </div>
          </div>
        ) : status.connected ? (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Connected to {status.teamName || status.teamId}
                  </p>
                  <p className="text-xs text-slate-500">
                    Channel ID: <code className="font-mono">{status.channelId}</code>{' '}
                    {status.channelName ? `(${status.channelName})` : ''}
                  </p>
                  {status.lastNotifiedAt && (
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Last alert sent: {formatDateTime(status.lastNotifiedAt)}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setConfirmDisconnect(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>

            {channels.length > 0 && (
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Notification Channel
                  </label>
                  <select
                    value={selectedChannelId}
                    onChange={(e) => setSelectedChannelId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name} ({ch.id})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void handleChannelSave()}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  Save Channel
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">Connect Slack Workspace</p>
              <p className="text-xs text-slate-500 mt-1">
                Authorize ReachInbox to post deduplicated rate-limit notifications to a Slack channel.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleConnect()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
            >
              <Slack className="h-4 w-4" />
              Connect Slack
            </button>
          </div>
        )}

        <div className="pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
          <Lock className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>
            Bot tokens are encrypted at rest with AES-256-GCM before being persisted to PostgreSQL.
          </span>
        </div>
      </div>

      <ConfirmModal
        open={confirmDisconnect}
        title="Disconnect Slack"
        description="Disconnect your Slack workspace? Rate-limit notifications will no longer be sent to Slack."
        confirmLabel="Disconnect"
        loading={disconnecting}
        onConfirm={() => void handleDisconnect()}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </div>
  );
}

