import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AppLayout } from './layouts/AppLayout';
import { CampaignDetailPage } from './pages/CampaignDetailPage';
import { CampaignsListPage } from './pages/CampaignsListPage';
import { ComposeCampaignPage } from './pages/ComposeCampaignPage';
import { DashboardPage } from './pages/DashboardPage';
import { EmailListPage } from './pages/EmailListPage';
import { LeadsPage } from './pages/LeadsPage';
import { LoginPage } from './pages/LoginPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { SlackSettingsPage } from './pages/SlackSettingsPage';

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />

            <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route
                  path="/inbox"
                  element={
                    <EmailListPage
                      title="Inbox"
                      subtitle="All campaign emails across scheduled, processing, sent, and failed states."
                    />
                  }
                />
                <Route
                  path="/scheduled"
                  element={
                    <EmailListPage
                      title="Scheduled Emails"
                      subtitle="Emails queued in BullMQ waiting for their scheduled window."
                      fixedStatus="SCHEDULED"
                    />
                  }
                />
                <Route
                  path="/sent"
                  element={
                    <EmailListPage
                      title="Sent Emails"
                      subtitle="Emails delivered via Nodemailer SMTP with message IDs and previews."
                      fixedStatus="SENT"
                    />
                  }
                />
                <Route
                  path="/failed"
                  element={
                    <EmailListPage
                      title="Failed Emails"
                      subtitle="Emails that encountered permanent SMTP errors or exhausted retries."
                      fixedStatus="FAILED"
                    />
                  }
                />
                <Route path="/compose" element={<ComposeCampaignPage mode="compose" />} />
                <Route path="/campaigns" element={<CampaignsListPage />} />
                <Route path="/campaigns/new" element={<ComposeCampaignPage mode="campaign" />} />
                <Route
                  path="/campaigns/:id/edit"
                  element={<ComposeCampaignPage mode="campaign" />}
                />
                <Route path="/campaigns/:id" element={<CampaignDetailPage />} />
                <Route path="/leads" element={<LeadsPage />} />
                <Route path="/search" element={<SearchPage />} />
                <Route path="/settings/slack" element={<SlackSettingsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;

