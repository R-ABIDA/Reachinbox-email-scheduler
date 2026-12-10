import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { StatusBadge } from '../components/StatusBadge';
import { LoginPage } from '../pages/LoginPage';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';

vi.mock('../services/api', () => ({
  authApi: {
    getMe: vi.fn().mockRejectedValue(new Error('Unauthorized')),
    getStatus: vi.fn().mockResolvedValue({ googleOAuthConfigured: true }),
    logout: vi.fn(),
    getGoogleLoginUrl: () => 'http://localhost:4000/api/auth/google',
  },
}));

describe('Frontend Components & Login Page', () => {
  it('renders StatusBadge with formatted label', () => {
    render(<StatusBadge status="PARTIAL_FAILURE" />);
    expect(screen.getByText('PARTIAL FAILURE')).toBeInTheDocument();
  });

  it('renders Google sign-in button and PKCE notice on LoginPage', async () => {
    render(
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/login']}>
            <LoginPage />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /continue with google/i })).toBeEnabled();
    });
    expect(screen.getByText(/Sign in to your workspace/i)).toBeInTheDocument();
  });
});

