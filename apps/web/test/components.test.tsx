import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Badge, Empty, ErrorBox, Table } from '@/components/ui';
import { LoginForm } from '@/components/login-form';
import { NAV } from '@/components/app-shell';
import { ApiError } from '@/lib/api';

describe('UI primitives', () => {
  it('renders status badges with readable labels', () => {
    render(<Badge value="PENDING_SIGNATURE" />);
    expect(screen.getByText('PENDING SIGNATURE')).toBeInTheDocument();
  });
  it('shows an empty state instead of an empty table', () => {
    render(<Table rows={[]} columns={[]} empty={<Empty title="No leases" />} />);
    expect(screen.getByText('No leases')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
  it('renders table rows', () => {
    render(<Table rows={[{ id: '1', name: 'Sunrise' }]} columns={[{ key: 'n', header: 'Name', render: (r) => r.name }]} />);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Sunrise' })).toBeInTheDocument();
  });
  it('shows safe API errors with the request reference and a friendly 403', () => {
    const { rerender } = render(<ErrorBox error={new ApiError(409, 'LEASE_OVERLAP', 'Unit already has an overlapping active lease', undefined, 'req-123')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('overlapping active lease');
    expect(screen.getByText(/req-123/)).toBeInTheDocument();
    rerender(<ErrorBox error={new ApiError(403, 'FORBIDDEN', 'x')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('You do not have access');
  });
});

describe('role navigation', () => {
  it('gives each role only its workflows', () => {
    const paths = (r: keyof typeof NAV) => NAV[r].map(([h]) => h);
    expect(paths('FACILITY_MANAGER')).toEqual(['/dashboard', '/maintenance']);
    expect(paths('PROSPECTIVE_TENANT')).not.toContain('/rent');
    expect(paths('ACTIVE_TENANT')).toContain('/rent');
    expect(paths('BROKER')).not.toContain('/deposits');
    expect(paths('ADMIN')).toContain('/admin');
    expect(paths('OWNER')).not.toContain('/admin');
  });
});

describe('LoginForm', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
  it('validates input before calling the API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LoginForm onDone={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('shows the server error on bad credentials', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } }), { status: 401, headers: { 'content-type': 'application/json' } }));
    render(<LoginForm onDone={() => undefined} />);
    await userEvent.type(screen.getByLabelText('Email'), 'owner@propertysphere.demo');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });
  it('stores the session and completes on success', async () => {
    const done = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ accessToken: 'a', refreshToken: 'r', user: { id: '1', name: 'Rohan', email: 'o@x', role: 'OWNER' } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    render(<LoginForm onDone={done} />);
    await userEvent.type(screen.getByLabelText('Email'), 'owner@propertysphere.demo');
    await userEvent.type(screen.getByLabelText('Password'), 'Demo@1234');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(JSON.parse(localStorage.getItem('ps.session')!).user.role).toBe('OWNER');
  });
});
