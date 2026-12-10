import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search, Mail, Filter } from 'lucide-react';
import { EmailDetailPane } from '../components/EmailDetailPane';
import { EmptyState } from '../components/EmptyState';
import { Pagination } from '../components/Pagination';
import { StatusBadge } from '../components/StatusBadge';
import { emailsApi, extractApiErrorMessage } from '../services/api';
import type { EmailRecord, EmailStatus, PaginationMeta } from '../types';
import { formatShortTime } from '../utils/format';

interface EmailListPageProps {
  title: string;
  subtitle: string;
  fixedStatus?: EmailStatus;
}

export function EmailListPage({ title, subtitle, fixedStatus }: EmailListPageProps) {
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [globalCounts, setGlobalCounts] = useState<Record<string, number>>({});
  const [statusFilter, setStatusFilter] = useState<EmailStatus | ''>(fixedStatus ?? '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    setStatusFilter(fixedStatus ?? '');
    setPage(1);
    setSelectedId(null);
    setSelectedEmail(null);
  }, [fixedStatus]);

  const fetchEmails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await emailsApi.list({
        page,
        limit: 25,
        status: fixedStatus ?? (statusFilter || undefined),
        search: search.trim() || undefined,
      });
      setEmails(res.emails);
      setPagination(res.pagination);
      setGlobalCounts(res.globalCounts);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to fetch emails'));
    } finally {
      setLoading(false);
    }
  }, [page, fixedStatus, statusFilter, search]);

  useEffect(() => {
    void fetchEmails();
  }, [fetchEmails]);

  const loadEmailDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    try {
      const detail = await emailsApi.getById(id);
      setSelectedEmail(detail);
    } catch {
      setSelectedEmail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  return (
    <div className="h-full flex flex-col">
      {/* Top toolbar */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-900">{title}</h1>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>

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
              placeholder="Filter recipient, subject, campaign..."
              className="pl-9 pr-3 py-1.5 w-64 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {!fixedStatus && (
            <div className="relative flex items-center">
              <Filter className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as EmailStatus | '');
                  setPage(1);
                }}
                aria-label="Filter by status"
                className="pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">All ({globalCounts.total ?? 0})</option>
                <option value="SCHEDULED">Scheduled ({globalCounts.SCHEDULED ?? 0})</option>
                <option value="PENDING">Pending ({globalCounts.PENDING ?? 0})</option>
                <option value="PROCESSING">Processing ({globalCounts.PROCESSING ?? 0})</option>
                <option value="SENT">Sent ({globalCounts.SENT ?? 0})</option>
                <option value="FAILED">Failed ({globalCounts.FAILED ?? 0})</option>
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchEmails()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-6 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Split email client layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Email list column */}
        <div className="w-full md:w-[420px] lg:w-[460px] border-r border-slate-200 bg-white flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading && emails.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading emails...</div>
            ) : emails.length === 0 ? (
              <EmptyState
                icon={Mail}
                title="No emails found"
                description="No email records match the current filter. Create or schedule a campaign to populate this view."
              />
            ) : (
              emails.map((item) => {
                const isSelected = selectedId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void loadEmailDetail(item.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors hover:bg-slate-50 ${
                      isSelected ? 'bg-emerald-50/70 border-l-2 border-l-emerald-600' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {item.recipientEmail}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {formatShortTime(item.sentAt ?? item.scheduledFor)}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-700 truncate mt-0.5">
                      {item.subject}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 truncate">
                        {item.campaign?.name ?? 'Campaign'}
                      </span>
                      <StatusBadge status={item.status} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
          <Pagination pagination={pagination} onPageChange={setPage} />
        </div>

        {/* Right preview pane */}
        <div className="hidden md:block flex-1 min-w-0 bg-white">
          <EmailDetailPane
            email={selectedEmail}
            loading={detailLoading}
            onRefresh={selectedId ? () => void loadEmailDetail(selectedId) : undefined}
          />
        </div>
      </div>
    </div>
  );
}

