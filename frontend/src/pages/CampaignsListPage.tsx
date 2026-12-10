import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Calendar, Plus, RefreshCw, Search, Send, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { Pagination } from '../components/Pagination';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../context/ToastContext';
import { campaignsApi, extractApiErrorMessage } from '../services/api';
import type { EmailCampaign, PaginationMeta } from '../types';
import { formatDateTime } from '../utils/format';

export function CampaignsListPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<EmailCampaign | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await campaignsApi.list({
        page,
        limit: 20,
        status: status || undefined,
        search: search.trim() || undefined,
      });
      setCampaigns(res.campaigns);
      setPagination(res.pagination);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to load campaigns',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setLoading(false);
    }
  }, [page, status, search, showToast]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const handleSchedule = async (campaignId: string) => {
    try {
      await campaignsApi.schedule(campaignId);
      showToast({
        type: 'success',
        title: 'Campaign scheduled',
        description: 'Email jobs have been queued for background delivery.',
      });
      await loadCampaigns();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Scheduling failed',
        description: extractApiErrorMessage(err),
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await campaignsApi.remove(deleteTarget.id);
      showToast({ type: 'success', title: 'Campaign deleted' });
      setDeleteTarget(null);
      await loadCampaigns();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Delete failed',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Email Campaigns</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Create, review, schedule, and monitor multi-recipient email campaigns.
          </p>
        </div>

        <Link
          to="/campaigns/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm"
        >
          <Plus className="h-4 w-4" />
          New Campaign
        </Link>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search campaigns..."
              className="pl-9 pr-3 py-1.5 w-64 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter campaigns by status"
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="PROCESSING">Processing</option>
            <option value="COMPLETED">Completed</option>
            <option value="PARTIAL_FAILURE">Partial Failure</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadCampaigns()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading && campaigns.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading campaigns...</div>
        ) : campaigns.length === 0 ? (
          <EmptyState
            icon={Send}
            title="No campaigns created"
            description="Create your first email campaign to schedule deliveries with BullMQ."
            action={
              <Link
                to="/campaigns/new"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold"
              >
                <Plus className="h-4 w-4" />
                Create Campaign
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3 font-semibold">Campaign</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Recipients</th>
                  <th className="px-5 py-3 font-semibold">Delivery Breakdown</th>
                  <th className="px-5 py-3 font-semibold">Start Time</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3.5">
                      <Link
                        to={`/campaigns/${c.id}`}
                        className="font-semibold text-slate-900 hover:text-emerald-700 block"
                      >
                        {c.name}
                      </Link>
                      <span className="text-xs text-slate-500 truncate block max-w-xs">
                        {c.subject}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 font-medium">
                      {c.totalRecipients}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      <span className="text-emerald-700 font-medium">
                        {c.emailCounts?.SENT ?? 0} sent
                      </span>{' '}
                      ·{' '}
                      <span className="text-sky-700">
                        {(c.emailCounts?.SCHEDULED ?? 0) + (c.emailCounts?.PENDING ?? 0)} queued
                      </span>{' '}
                      ·{' '}
                      <span className="text-rose-700">
                        {c.emailCounts?.FAILED ?? 0} failed
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                        {formatDateTime(c.startTime)}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                      {c.status === 'DRAFT' && (
                        <>
                          <button
                            type="button"
                            onClick={() => navigate(`/campaigns/${c.id}/edit`)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSchedule(c.id)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white"
                          >
                            Schedule
                          </button>
                        </>
                      )}
                      <Link
                        to={`/campaigns/${c.id}`}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 inline-block"
                      >
                        Details
                      </Link>
                      {c.status !== 'PROCESSING' && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 inline-flex align-middle"
                          aria-label={`Delete campaign ${c.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pagination={pagination} onPageChange={setPage} />
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Campaign"
        description={`Delete campaign "${deleteTarget?.name}" and its email records?`}
        confirmLabel="Delete Campaign"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

