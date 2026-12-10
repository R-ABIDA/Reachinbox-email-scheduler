import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calendar, Check, Eye, Mail, Plus, Send, Upload, Users } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { campaignsApi, extractApiErrorMessage, leadsApi, sendersApi } from '../services/api';
import type { CsvUploadSummary, Lead, SenderAccount } from '../types';

const campaignFormSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required').max(150),
  subject: z.string().trim().min(1, 'Email subject is required').max(300),
  body: z.string().trim().min(1, 'Email message is required'),
  startDate: z.string().min(1, 'Start date is required'),
  startTime: z.string().min(1, 'Start time is required'),
  delaySeconds: z.coerce.number().int().min(1, 'Minimum delay is 1 second').max(86400),
  hourlyLimit: z.coerce.number().int().min(1, 'Hourly limit must be at least 1').max(50000),
  manualRecipients: z.string().optional(),
});

type CampaignFormValues = z.infer<typeof campaignFormSchema>;

function defaultDateAndTime() {
  const now = new Date(Date.now() + 2 * 60_000);
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${min}` };
}

export function ComposeCampaignPage({ mode = 'compose' }: { mode?: 'compose' | 'campaign' }) {
  const { id: editCampaignId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [senders, setSenders] = useState<SenderAccount[]>([]);
  const [selectedSenderId, setSelectedSenderId] = useState<string>('');
  const [showAddSender, setShowAddSender] = useState(false);
  const [newSenderEmail, setNewSenderEmail] = useState('');
  const [newSenderName, setNewSenderName] = useState('');
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [inlineUploadSummary, setInlineUploadSummary] = useState<CsvUploadSummary | null>(null);
  const [leadSearch, setLeadSearch] = useState('');
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [loadingLeads, setLoadingLeads] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<'draft' | 'schedule' | null>(null);

  const defaults = useMemo(() => defaultDateAndTime(), []);

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<CampaignFormValues>({
    resolver: zodResolver(campaignFormSchema),
    defaultValues: {
      name: '',
      subject: '',
      body: '',
      startDate: defaults.date,
      startTime: defaults.time,
      delaySeconds: 2,
      hourlyLimit: 100,
      manualRecipients: '',
    },
  });

  const watchedSubject = watch('subject');
  const watchedBody = watch('body');
  const watchedManual = watch('manualRecipients');

  const loadLeads = useCallback(async () => {
    setLoadingLeads(true);
    try {
      const [leadsRes, sendersList] = await Promise.all([
        leadsApi.list({ page: 1, limit: 200 }),
        sendersApi.list().catch(() => [] as SenderAccount[]),
      ]);
      setLeads(leadsRes.leads);
      setSenders(sendersList);
      if (sendersList.length > 0) {
        const def = sendersList.find((s) => s.isDefault) ?? sendersList[0];
        setSelectedSenderId((prev) => prev || def.id);
      }
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not load leads',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setLoadingLeads(false);
    }
  }, [showToast]);

  const handleInlineFileUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingCsv(true);
    try {
      const summary = await leadsApi.upload(file);
      setInlineUploadSummary(summary);
      const updatedLeads = await leadsApi.list({ page: 1, limit: 200 });
      setLeads(updatedLeads.leads);
      setSelectedLeadIds(new Set(updatedLeads.leads.map((l) => l.id)));
      showToast({
        type: 'success',
        title: `Detected ${summary.validAddresses} valid email(s)`,
        description: `${summary.newlySavedLeads} newly saved, ${summary.previouslyExistingLeads} existing.`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'CSV/TXT parse failed',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setUploadingCsv(false);
    }
  };

  const handleAddSender = async () => {
    if (!newSenderEmail.trim()) return;
    try {
      const created = await sendersApi.create({
        email: newSenderEmail.trim(),
        name: newSenderName.trim() || undefined,
      });
      setSenders((prev) => [...prev, created]);
      setSelectedSenderId(created.id);
      setNewSenderEmail('');
      setNewSenderName('');
      setShowAddSender(false);
      showToast({ type: 'success', title: 'Sender added' });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not add sender',
        description: extractApiErrorMessage(err),
      });
    }
  };

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useEffect(() => {
    if (!editCampaignId) return;
    campaignsApi
      .getById(editCampaignId, { page: 1, limit: 100 })
      .then((res) => {
        const c = res.campaign;
        const dt = new Date(c.startTime);
        const yyyy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const dd = String(dt.getDate()).padStart(2, '0');
        const hh = String(dt.getHours()).padStart(2, '0');
        const min = String(dt.getMinutes()).padStart(2, '0');

        const manualEmails = res.emails.map((e) => e.recipientEmail).join(', ');
        reset({
          name: c.name,
          subject: c.subject,
          body: c.body,
          startDate: `${yyyy}-${mm}-${dd}`,
          startTime: `${hh}:${min}`,
          delaySeconds: c.delaySeconds,
          hourlyLimit: c.hourlyLimit,
          manualRecipients: manualEmails,
        });
      })
      .catch((err) => {
        showToast({
          type: 'error',
          title: 'Failed to load draft campaign',
          description: extractApiErrorMessage(err),
        });
      });
  }, [editCampaignId, reset, showToast]);

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter(
      (l) =>
        l.email.toLowerCase().includes(q) ||
        (l.firstName?.toLowerCase().includes(q) ?? false) ||
        (l.company?.toLowerCase().includes(q) ?? false)
    );
  }, [leads, leadSearch]);

  const toggleLead = (id: string) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      for (const l of filteredLeads) next.add(l.id);
      return next;
    });
  };

  const clearLeadSelection = () => {
    setSelectedLeadIds(new Set());
  };

  const parsedManualEmails = useMemo(() => {
    if (!watchedManual) return [];
    return watchedManual
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [watchedManual]);

  const totalSelectedCount = selectedLeadIds.size + parsedManualEmails.length;

  const submitForm = async (values: CampaignFormValues, scheduleImmediately: boolean) => {
    if (selectedLeadIds.size === 0 && parsedManualEmails.length === 0) {
      showToast({
        type: 'error',
        title: 'Recipients required',
        description: 'Select at least one lead or enter a recipient email address.',
      });
      return;
    }

    const combinedDate = new Date(`${values.startDate}T${values.startTime}:00`);
    if (Number.isNaN(combinedDate.getTime())) {
      showToast({ type: 'error', title: 'Invalid start date or time' });
      return;
    }

    setSubmittingAction(scheduleImmediately ? 'schedule' : 'draft');
    try {
      const payload = {
        name: values.name,
        subject: values.subject,
        body: values.body,
        leadIds: Array.from(selectedLeadIds),
        recipientEmails: parsedManualEmails,
        senderAccountId: selectedSenderId || undefined,
        startTime: combinedDate.toISOString(),
        delaySeconds: values.delaySeconds,
        hourlyLimit: values.hourlyLimit,
      };

      let campaignId = editCampaignId;
      if (editCampaignId) {
        await campaignsApi.update(editCampaignId, payload);
        if (scheduleImmediately) {
          await campaignsApi.schedule(editCampaignId);
        }
      } else {
        const res = await campaignsApi.create({
          ...payload,
          scheduleImmediately,
        });
        campaignId = res.campaign.id;
      }

      showToast({
        type: 'success',
        title: scheduleImmediately ? 'Campaign scheduled' : 'Campaign saved as draft',
        description: scheduleImmediately
          ? 'Individual email jobs have been queued in BullMQ.'
          : 'You can review and schedule it anytime from Campaign Details.',
      });

      navigate(`/campaigns/${campaignId}`);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Campaign save failed',
        description: extractApiErrorMessage(err),
      });
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {editCampaignId
              ? 'Edit Draft Campaign'
              : mode === 'compose'
                ? 'Compose & Schedule Email'
                : 'Create Email Campaign'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Configure message content, select leads or manual recipients, and set BullMQ pacing limits.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <Eye className="h-4 w-4" />
          {showPreview ? 'Hide Preview' : 'Preview Message'}
        </button>
      </div>

      {showPreview && (
        <div className="bg-white rounded-xl border border-emerald-200 shadow-sm p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 uppercase">
              <Mail className="h-4 w-4" />
              Message Preview
            </div>
            <span className="text-xs text-slate-500">
              {totalSelectedCount} recipient{totalSelectedCount === 1 ? '' : 's'} selected
            </span>
          </div>
          <p className="mt-3 text-base font-semibold text-slate-900">
            {watchedSubject || '(No subject)'}
          </p>
          <div className="mt-2 text-sm text-slate-700 whitespace-pre-wrap leading-relaxed bg-slate-50 rounded-lg p-4 border border-slate-200">
            {watchedBody || '(No message body yet)'}
          </div>
        </div>
      )}

      <form className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 columns: Campaign details + message */}
        <div className="lg:col-span-2 space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700">
                From Sender Account
              </label>
              <button
                type="button"
                onClick={() => setShowAddSender((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Sender
              </button>
            </div>

            <select
              value={selectedSenderId}
              onChange={(e) => setSelectedSenderId(e.target.value)}
              aria-label="Select sender account"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {senders.length === 0 ? (
                <option value="">Default SMTP Sender</option>
              ) : (
                senders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name ? `${s.name} <${s.email}>` : s.email} {s.isDefault ? '(Default)' : ''}
                  </option>
                ))
              )}
            </select>

            {showAddSender && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="email"
                    value={newSenderEmail}
                    onChange={(e) => setNewSenderEmail(e.target.value)}
                    placeholder="sender@domain.com"
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                  <input
                    type="text"
                    value={newSenderName}
                    onChange={(e) => setNewSenderName(e.target.value)}
                    placeholder="Sender Display Name (optional)"
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddSender(false)}
                    className="px-2.5 py-1 text-xs text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAddSender()}
                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Save Sender
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Campaign Name *
              </label>
              <input
                type="text"
                {...register('name')}
                placeholder="e.g. Q4 Product Launch Outreach"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {errors.name && (
                <p className="mt-1 text-xs text-rose-600">{errors.name.message}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Subject *
              </label>
              <input
                type="text"
                {...register('subject')}
                placeholder="Write a clear, concise subject line"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {errors.subject && (
                <p className="mt-1 text-xs text-rose-600">{errors.subject.message}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Body *
              </label>
              <textarea
                rows={10}
                {...register('body')}
                placeholder="Write your email message here (supports plain text or HTML)..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 font-sans"
              />
              {errors.body && (
                <p className="mt-1 text-xs text-rose-600">{errors.body.message}</p>
              )}
            </div>
          </div>

          {/* Scheduling & Pacing Configuration */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Calendar className="h-4 w-4 text-emerald-600" />
              Scheduling & Distributed Rate Limits
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Start Date *
                </label>
                <input
                  type="date"
                  {...register('startDate')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {errors.startDate && (
                  <p className="mt-1 text-xs text-rose-600">{errors.startDate.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Start Time *
                </label>
                <input
                  type="time"
                  {...register('startTime')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {errors.startTime && (
                  <p className="mt-1 text-xs text-rose-600">{errors.startTime.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Delay Between Emails (seconds) *
                </label>
                <input
                  type="number"
                  min={1}
                  {...register('delaySeconds')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {errors.delaySeconds && (
                  <p className="mt-1 text-xs text-rose-600">{errors.delaySeconds.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Max Emails Per Hour *
                </label>
                <input
                  type="number"
                  min={1}
                  {...register('hourlyLimit')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {errors.hourlyLimit && (
                  <p className="mt-1 text-xs text-rose-600">{errors.hourlyLimit.message}</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right column: Recipient selection */}
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Users className="h-4 w-4 text-emerald-600" />
                Recipients ({totalSelectedCount})
              </div>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="text-emerald-700 hover:underline font-medium"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={clearLeadSelection}
                  className="text-slate-500 hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Inline CSV / TXT Upload inside Compose */}
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
              <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <Upload className="h-3.5 w-3.5 text-emerald-600" />
                  {uploadingCsv ? 'Parsing file...' : 'Upload CSV / TXT leads file'}
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-600">
                  Browse
                </span>
                <input
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  className="sr-only"
                  disabled={uploadingCsv}
                  onChange={(e) => void handleInlineFileUpload(e.target.files?.[0] ?? null)}
                />
              </label>
              {inlineUploadSummary && (
                <p className="mt-1.5 text-[11px] text-emerald-700 font-medium">
                  Detected {inlineUploadSummary.validAddresses} valid address(es) out of{' '}
                  {inlineUploadSummary.totalRecords} record(s) ({inlineUploadSummary.invalidAddresses}{' '}
                  invalid, {inlineUploadSummary.duplicateAddresses} duplicate).
                </p>
              )}
            </div>

            <input
              type="text"
              value={leadSearch}
              onChange={(e) => setLeadSearch(e.target.value)}
              placeholder="Filter uploaded leads..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />

            <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {loadingLeads ? (
                <div className="p-4 text-xs text-slate-500 text-center">Loading leads...</div>
              ) : filteredLeads.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">
                  No uploaded leads found. Enter manual emails below or upload a CSV/TXT file.
                </div>
              ) : (
                filteredLeads.map((lead) => {
                  const checked = selectedLeadIds.has(lead.id);
                  return (
                    <button
                      key={lead.id}
                      type="button"
                      onClick={() => toggleLead(lead.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50 ${
                        checked ? 'bg-emerald-50/70' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 truncate">{lead.email}</p>
                        {(lead.firstName || lead.company) && (
                          <p className="text-[11px] text-slate-500 truncate">
                            {[lead.firstName, lead.lastName, lead.company].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                      <span
                        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Additional Recipient Emails (comma or newline separated)
              </label>
              <textarea
                rows={4}
                {...register('manualRecipients')}
                placeholder="alice@example.com, bob@company.io"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <button
              type="button"
              disabled={submittingAction !== null}
              onClick={handleSubmit((vals) => submitForm(vals, true))}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {submittingAction === 'schedule' ? 'Scheduling...' : 'Schedule Campaign'}
            </button>

            <button
              type="button"
              disabled={submittingAction !== null}
              onClick={handleSubmit((vals) => submitForm(vals, false))}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium disabled:opacity-50"
            >
              {submittingAction === 'draft' ? 'Saving...' : 'Save as Draft'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

