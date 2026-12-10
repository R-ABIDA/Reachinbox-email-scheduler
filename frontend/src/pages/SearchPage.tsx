import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Search } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { Pagination } from '../components/Pagination';
import { StatusBadge } from '../components/StatusBadge';
import { extractApiErrorMessage, searchApi } from '../services/api';
import type { EmailStatus, PaginationMeta, SearchEmailHit } from '../types';
import { formatDateTime } from '../utils/format';

export function SearchPage() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<EmailStatus | ''>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);

  const [hits, setHits] = useState<SearchEmailHit[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);

  const runSearch = useCallback(async () => {
    setLoading(true);
    setServiceError(null);
    try {
      const res = await searchApi.searchEmails({
        q: query.trim() || undefined,
        status: status || undefined,
        page,
        limit: 25,
        sortBy: 'scheduledFor',
        sortOrder,
      });
      setHits(res.hits);
      setPagination({
        page: res.page,
        limit: res.limit,
        total: res.total,
        totalPages: res.totalPages,
      });
    } catch (err) {
      setHits([]);
      setServiceError(extractApiErrorMessage(err, 'Elasticsearch search unavailable'));
    } finally {
      setLoading(false);
    }
  }, [query, status, page, sortOrder]);

  useEffect(() => {
    void runSearch();
  }, [runSearch]);

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Elasticsearch Email Search</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Full-text search across recipients, subjects, and campaigns backed by Elasticsearch.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          void runSearch();
        }}
        className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-3"
      >
        <div className="relative flex-1 min-w-[240px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by recipient email, subject, or campaign name..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as EmailStatus | '');
            setPage(1);
          }}
          aria-label="Filter by status"
          className="px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="SCHEDULED">Scheduled</option>
          <option value="PROCESSING">Processing</option>
          <option value="SENT">Sent</option>
          <option value="FAILED">Failed</option>
        </select>

        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as 'asc' | 'desc')}
          aria-label="Sort order"
          className="px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
        >
          <option value="desc">Newest First</option>
          <option value="asc">Oldest First</option>
        </select>

        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
        >
          {loading ? 'Searching...' : 'Search'}
        </button>
      </form>

      {serviceError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-900">
          <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Elasticsearch Service Unavailable</p>
            <p className="text-xs mt-1">{serviceError}</p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {!serviceError && hits.length === 0 && !loading ? (
          <EmptyState
            icon={Search}
            title="No matching indexed emails"
            description="No indexed documents matched your query. Schedule a campaign or check outbox sync status."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3 font-semibold">Recipient</th>
                  <th className="px-5 py-3 font-semibold">Subject</th>
                  <th className="px-5 py-3 font-semibold">Campaign</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Scheduled For</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hits.map((hit) => (
                  <tr key={hit.emailId} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-medium text-slate-900">{hit.recipientEmail}</td>
                    <td className="px-5 py-3 text-slate-700">{hit.subject}</td>
                    <td className="px-5 py-3">
                      <Link
                        to={`/campaigns/${hit.campaignId}`}
                        className="text-emerald-700 hover:underline font-medium text-xs"
                      >
                        {hit.campaignName}
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={hit.status} />
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500">
                      {formatDateTime(hit.scheduledFor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination pagination={pagination} onPageChange={setPage} />
      </div>
    </div>
  );
}

