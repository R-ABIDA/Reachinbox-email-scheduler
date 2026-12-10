import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Edit3, RefreshCw, Send } from 'lucide-react';
import { EmailDetailPane } from '../components/EmailDetailPane';
import { Pagination } from '../components/Pagination';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../context/ToastContext';
import { campaignsApi, emailsApi, extractApiErrorMessage } from '../services/api';
import type { EmailCampaign, EmailRecord, PaginationMeta } from '../types';
import { formatDateTime, formatShortTime } from '../utils/format';

export function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [campaign, setCampaign] = useState<EmailCampaign | null>(null);
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [scheduling, setScheduling] = useState(false);

  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadCampaign = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await campaignsApi.getById(id, {
        page,
        limit: 25,
        status: statusFilter || undefined,
      });
      setCampaign(res.campaign);
      setEmails(res.emails);
      setPagination(res.pagination);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to load campaign',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setLoading(false);
    }
  }, [id, page, statusFilter, showToast]);

  useEffect(() => {
    void loadCampaign();
  }, [loadCampaign]);

  const handleSchedule = async () => {
    if (!id) return;
    setScheduling(true);
    try {
      await campaignsApi.schedule(id);
      showToast({
        type: 'success',
        title: 'Campaign scheduled',
        description: 'Individual email jobs published to BullMQ.',
      });
      await loadCampaign();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Scheduling failed',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setScheduling(false);
    }
  };

  const openEmailDetail = async (emailId: string) => {
    setDetailLoading(true);
    try {
      const detail = await emailsApi.getById(emailId);
      setSelectedEmail(detail);
    } catch {
      setSelectedEmail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  if (loading && !campaign) {
    return <div className="p-8 text-sm text-slate-500">Loading campaign details...</div>;
  }

  if (!campaign) {
    return (
      <div className="p-8 text-sm text-slate-600">
        Campaign not found.{' '}
        <Link to="/campaigns" className="text-emerald-700 underline">
          Back to Campaigns
        </Link>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="bg-white border-b border-slate-200 px-6 py-4 space-y-4 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to="/campaigns"
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold text-slate-900">{campaign.name}</h1>
                <StatusBadge status={campaign.status} />
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Subject: {campaign.subject}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadCampaign()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {campaign.status === 'DRAFT' && (
              <>
                <button
                  type="button"
                  onClick={() => navigate(`/campaigns/${campaign.id}/edit`)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit Draft
                </button>
                <button
                  type="button"
                  disabled={scheduling}
                  onClick={() => void handleSchedule()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {scheduling ? 'Scheduling...' : 'Schedule Now'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
            <span className="text-slate-500 block">Start Time</span>
            <span className="font-semibold text-slate-800">{formatDateTime(campaign.startTime)}</span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
            <span className="text-slate-500 block">Delay / Hourly Limit</span>
            <span className="font-semibold text-slate-800">
              {campaign.delaySeconds}s · {campaign.hourlyLimit}/hr
            </span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
            <span className="text-slate-500 block">Total Recipients</span>
            <span className="font-semibold text-slate-900">{campaign.totalRecipients}</span>
          </div>
          <div className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2">
            <span className="text-sky-700 block">Queued</span>
            <span className="font-semibold text-sky-900">
              {(campaign.emailCounts?.SCHEDULED ?? 0) + (campaign.emailCounts?.PENDING ?? 0)}
            </span>
          </div>
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2">
            <span className="text-emerald-700 block">Sent</span>
            <span className="font-semibold text-emerald-900">{campaign.emailCounts?.SENT ?? 0}</span>
          </div>
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2">
            <span className="text-rose-700 block">Failed</span>
            <span className="font-semibold text-rose-900">{campaign.emailCounts?.FAILED ?? 0}</span>
          </div>
        </div>
      </div>

      {/* Split view of campaign emails */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="w-full md:w-[420px] border-r border-slate-200 bg-white flex flex-col min-h-0">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">Campaign Emails</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter campaign emails by status"
              className="px-2 py-1 rounded border border-slate-200 text-xs bg-white"
            >
              <option value="">All</option>
              <option value="PENDING">Pending</option>
              <option value="SCHEDULED">Scheduled</option>
              <option value="PROCESSING">Processing</option>
              <option value="SENT">Sent</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {emails.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void openEmailDetail(item.id)}
                className={`w-full text-left px-4 py-3 hover:bg-slate-50 ${
                  selectedEmail?.id === item.id
                    ? 'bg-emerald-50/70 border-l-2 border-l-emerald-600'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-900 truncate">
                    #{item.sequenceNumber + 1} {item.recipientEmail}
                  </span>
                  <StatusBadge status={item.status} />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Scheduled: {formatShortTime(item.scheduledFor)}
                </p>
              </button>
            ))}
          </div>
          <Pagination pagination={pagination} onPageChange={setPage} />
        </div>

        <div className="hidden md:block flex-1 min-w-0 bg-white">
          <EmailDetailPane
            email={selectedEmail}
            loading={detailLoading}
            onRefresh={selectedEmail ? () => void openEmailDetail(selectedEmail.id) : undefined}
          />
        </div>
      </div>
    </div>
  );
}

