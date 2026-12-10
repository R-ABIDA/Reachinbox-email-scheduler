import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { EmptyState } from '../components/EmptyState';
import { Pagination } from '../components/Pagination';
import { useToast } from '../context/ToastContext';
import { extractApiErrorMessage, leadsApi } from '../services/api';
import type { CsvUploadSummary, Lead, PaginationMeta } from '../types';
import { formatDateTime } from '../utils/format';

export function LeadsPage() {
  const { showToast } = useToast();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [totalLeads, setTotalLeads] = useState(0);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSummary, setUploadSummary] = useState<CsvUploadSummary | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Lead | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchLeads = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await leadsApi.list({
        page,
        limit: 25,
        search: search.trim() || undefined,
      });
      setLeads(res.leads);
      setPagination(res.pagination);
      setTotalLeads(res.totalLeads);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to load leads',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setLoadingList(false);
    }
  }, [page, search, showToast]);

  useEffect(() => {
    void fetchLeads();
  }, [fetchLeads]);

  const handleFilePick = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.txt')) {
      setUploadError('Invalid file type. Please choose a .csv or .txt file.');
      setSelectedFile(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('File exceeds 5 MB limit.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setUploading(true);
    setUploadProgress(0);
    setUploadError(null);
    try {
      const summary = await leadsApi.upload(selectedFile, setUploadProgress);
      setUploadSummary(summary);
      setSelectedFile(null);
      showToast({
        type: 'success',
        title: 'Leads uploaded',
        description: `${summary.newlySavedLeads} new leads saved (${summary.validAddresses} valid).`,
      });
      setPage(1);
      await fetchLeads();
    } catch (err) {
      const msg = extractApiErrorMessage(err, 'Lead upload failed');
      setUploadError(msg);
      showToast({ type: 'error', title: 'Upload failed', description: msg });
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteLead = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await leadsApi.remove(deleteTarget.id);
      showToast({ type: 'success', title: 'Lead deleted' });
      setDeleteTarget(null);
      await fetchLeads();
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
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Leads Upload & Directory</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Upload customer email lists in CSV or TXT format. Addresses are normalized, validated, and deduplicated automatically.
        </p>
      </div>

      {/* Upload Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1">
            <label
              htmlFor="lead-file-input"
              className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 hover:border-emerald-400 bg-slate-50/70 px-6 py-8 cursor-pointer transition-colors"
            >
              <Upload className="h-8 w-8 text-emerald-600 mb-2" />
              <span className="text-sm font-semibold text-slate-800">
                {selectedFile ? selectedFile.name : 'Choose a .csv or .txt file to upload'}
              </span>
              <span className="text-xs text-slate-500 mt-1">
                CSV supports headers (email, first_name, last_name, company) and quoted fields. TXT accepts one email per line. Max 5 MB.
              </span>
              <input
                id="lead-file-input"
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                className="sr-only"
                onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        </div>

        {uploading && (
          <div className="mt-4">
            <div className="flex justify-between text-xs text-slate-600 mb-1">
              <span>Uploading and parsing leads...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {uploadError && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-rose-800">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-3">
          {selectedFile && (
            <button
              type="button"
              onClick={() => setSelectedFile(null)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-slate-600 hover:bg-slate-50"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleUpload()}
            disabled={!selectedFile || uploading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            {uploading ? 'Uploading...' : 'Upload & Import Leads'}
          </button>
        </div>

        {uploadSummary && (
          <div className="mt-6 pt-5 border-t border-slate-200 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Upload Results Summary
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              {[
                { label: 'Total Records', val: uploadSummary.totalRecords },
                { label: 'Valid', val: uploadSummary.validAddresses },
                { label: 'Invalid', val: uploadSummary.invalidAddresses },
                { label: 'In-File Duplicates', val: uploadSummary.duplicateAddresses },
                { label: 'Newly Saved', val: uploadSummary.newlySavedLeads },
                { label: 'Already Existing', val: uploadSummary.previouslyExistingLeads },
              ].map((stat) => (
                <div key={stat.label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <span className="text-[11px] text-slate-500 block">{stat.label}</span>
                  <span className="text-lg font-bold text-slate-900">{stat.val}</span>
                </div>
              ))}
            </div>

            {uploadSummary.invalidRows.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                <p className="font-semibold text-amber-900 mb-1.5">
                  Skipped Invalid Rows (showing up to 50)
                </p>
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {uploadSummary.invalidRows.map((row, idx) => (
                    <div key={`${row.line}-${idx}`} className="text-amber-800">
                      Line {row.line}: <code className="font-mono">{row.value || '(empty)'}</code> —{' '}
                      {row.reason}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Leads Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              Saved Leads ({totalLeads.toLocaleString()})
            </h2>
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search leads..."
              className="pl-9 pr-3 py-1.5 w-60 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {loadingList && leads.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading leads...</div>
        ) : leads.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No leads yet"
            description="Upload a CSV or TXT file above to start building your recipient directory."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3 font-semibold">Email</th>
                  <th className="px-5 py-3 font-semibold">Name</th>
                  <th className="px-5 py-3 font-semibold">Company</th>
                  <th className="px-5 py-3 font-semibold">Source</th>
                  <th className="px-5 py-3 font-semibold">Added</th>
                  <th className="px-5 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-medium text-slate-900">{lead.email}</td>
                    <td className="px-5 py-3 text-slate-600">
                      {[lead.firstName, lead.lastName].filter(Boolean).join(' ') || '—'}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{lead.company || '—'}</td>
                    <td className="px-5 py-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-medium">
                        {lead.source}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500">
                      {formatDateTime(lead.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(lead)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Delete lead"
                        aria-label={`Delete lead ${lead.email}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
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
        title="Delete Lead"
        description={`Are you sure you want to remove ${deleteTarget?.email} from your leads directory?`}
        confirmLabel="Delete Lead"
        loading={deleting}
        onConfirm={() => void handleDeleteLead()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

