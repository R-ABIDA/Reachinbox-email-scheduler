import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Clock,
  Mail,
  PenSquare,
  RefreshCw,
  Send,
  Upload,
  Users,
} from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { emailsApi, extractApiErrorMessage, systemApi } from '../services/api';
import type { DashboardStats, EmailRecord, QueueStats } from '../types';
import { formatDateTime } from '../utils/format';

export function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [queueStats, setQueueStats] = useState<QueueStats | null>(null);
  const [activeTab, setActiveTab] = useState<'SCHEDULED' | 'SENT'>('SCHEDULED');
  const [tabEmails, setTabEmails] = useState<EmailRecord[]>([]);
  const [tabLoading, setTabLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTabEmails = useCallback(async (tab: 'SCHEDULED' | 'SENT') => {
    setTabLoading(true);
    try {
      const res = await emailsApi.list({
        page: 1,
        limit: 10,
        status: tab,
        sortBy: tab === 'SENT' ? 'sentAt' : 'scheduledFor',
        sortOrder: tab === 'SENT' ? 'desc' : 'asc',
      });
      setTabEmails(res.emails);
    } catch {
      setTabEmails([]);
    } finally {
      setTabLoading(false);
    }
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashboardData, qStats] = await Promise.all([
        emailsApi.getDashboardStats(),
        systemApi.getQueueStats().catch(() => null),
      ]);
      setStats(dashboardData);
      setQueueStats(qStats);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load dashboard metrics'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    void loadTabEmails(activeTab);
  }, [activeTab, loadTabEmails]);

  const metricCards = [
    {
      label: 'Total Emails',
      value: stats?.totalEmails ?? 0,
      icon: Mail,
      color: 'text-slate-700 bg-slate-100',
      to: '/inbox',
    },
    {
      label: 'Scheduled Emails',
      value: stats?.scheduledEmails ?? 0,
      icon: Clock,
      color: 'text-sky-700 bg-sky-50',
      to: '/scheduled',
    },
    {
      label: 'Sent Emails',
      value: stats?.sentEmails ?? 0,
      icon: CheckCircle2,
      color: 'text-emerald-700 bg-emerald-50',
      to: '/sent',
    },
    {
      label: 'Failed Emails',
      value: stats?.failedEmails ?? 0,
      icon: AlertOctagon,
      color: 'text-rose-700 bg-rose-50',
      to: '/failed',
    },
    {
      label: 'Total Campaigns',
      value: stats?.totalCampaigns ?? 0,
      icon: Send,
      color: 'text-indigo-700 bg-indigo-50',
      to: '/campaigns',
    },
    {
      label: 'Total Leads',
      value: stats?.totalLeads ?? 0,
      icon: Users,
      color: 'text-amber-700 bg-amber-50',
      to: '/leads',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Scheduler Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live email delivery totals, campaign throughput, and BullMQ worker queue health.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              void loadData();
              void loadTabEmails(activeTab);
            }}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <Link
            to="/leads"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" />
            Upload Leads
          </Link>
          <Link
            to="/compose"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-sm font-semibold text-white shadow-sm"
          >
            <PenSquare className="h-4 w-4" />
            Compose New Email
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="bg-white rounded-xl border border-slate-200 p-5 hover:border-emerald-300 transition-colors flex items-center justify-between"
            >
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                  {card.label}
                </p>
                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {loading && !stats ? '—' : card.value.toLocaleString()}
                </p>
              </div>
              <div className={`p-3 rounded-xl ${card.color}`}>
                <Icon className="h-5 w-5" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* BullMQ Queue Status + Rate Limit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-semibold text-slate-900">BullMQ Queue Status</h2>
            </div>
            {queueStats && (
              <span
                className={`text-xs font-medium px-2 py-0.5 rounded-full border ${
                  queueStats.paused
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {queueStats.paused ? 'Paused' : 'Active'}
              </span>
            )}
          </div>

          {queueStats ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: 'Waiting', val: queueStats.waiting },
                { label: 'Delayed', val: queueStats.delayed },
                { label: 'Active', val: queueStats.active },
                { label: 'Completed', val: queueStats.completed },
                { label: 'Failed', val: queueStats.failed },
              ].map((q) => (
                <div key={q.label} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <span className="text-xs text-slate-500 block">{q.label}</span>
                  <span className="text-lg font-bold text-slate-900">{q.val}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Queue statistics unavailable (check Redis connection in App Settings).
            </p>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Recent Rate Limit Events</h2>
          {!stats?.recentRateLimitEvents || stats.recentRateLimitEvents.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No rate-limit deferrals or Slack alerts triggered yet.
            </p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {stats.recentRateLimitEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs flex items-start justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-slate-800">
                      {evt.eventType.replace(/_/g, ' ')}
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      {evt.details || `Window ${evt.windowKey} (${evt.currentCount}/${evt.limitValue})`}
                    </p>
                  </div>
                  <span className="text-slate-400 shrink-0">{formatDateTime(evt.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Scheduled & Sent Emails Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 pt-3 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('SCHEDULED')}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'SCHEDULED'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Scheduled Emails ({stats?.scheduledEmails ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('SENT')}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'SENT'
                  ? 'border-emerald-600 text-emerald-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Sent Emails ({stats?.sentEmails ?? 0})
            </button>
          </div>
          <Link
            to={activeTab === 'SCHEDULED' ? '/scheduled' : '/sent'}
            className="pb-2 text-xs font-medium text-emerald-700 hover:underline"
          >
            View all →
          </Link>
        </div>

        {tabLoading ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Loading {activeTab.toLowerCase()} emails...
          </div>
        ) : tabEmails.length === 0 ? (
          <EmptyState
            icon={Mail}
            title={`No ${activeTab.toLowerCase()} emails`}
            description={
              activeTab === 'SCHEDULED'
                ? 'Schedule a new campaign to see upcoming email deliveries here.'
                : 'Delivered emails will appear here with timestamps and status.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Email</th>
                  <th className="px-5 py-2.5 font-semibold">Subject</th>
                  <th className="px-5 py-2.5 font-semibold">
                    {activeTab === 'SENT' ? 'Sent Time' : 'Scheduled Time'}
                  </th>
                  <th className="px-5 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tabEmails.map((em) => (
                  <tr key={em.id} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 font-medium text-slate-900">{em.recipientEmail}</td>
                    <td className="px-5 py-2.5 text-slate-700 truncate max-w-xs">{em.subject}</td>
                    <td className="px-5 py-2.5 text-xs text-slate-500">
                      {formatDateTime(activeTab === 'SENT' ? em.sentAt : em.scheduledFor)}
                    </td>
                    <td className="px-5 py-2.5">
                      <StatusBadge status={em.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

