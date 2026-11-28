import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SignalShell } from '../src/components/SignalShell';

afterEach(cleanup);

describe('SignalShell', () => {
  it('renders the cinematic heading with an honest empty state', async () => {
    render(<SignalShell surface="dashboard" />);
    expect(screen.getByRole('heading', { name: /There is a signal/ })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Your matrix is still quiet' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add your first node/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resync news' })).toBeInTheDocument();
  });

  it('keeps feed and sidebar selection in sync for assistive technology', () => {
    render(<SignalShell surface="dashboard" />);
    const navigation = within(screen.getByRole('navigation', { name: 'Reading views' }));
    fireEvent.click(navigation.getByRole('button', { name: /^Saved/ }));
    expect(screen.getAllByRole('button', { name: /^Saved/ })[1]).toHaveAttribute('aria-pressed', 'true');
    expect(navigation.getByRole('button', { name: /^Your feed/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'For you' }));
    expect(navigation.getByRole('button', { name: /^Your feed/ })).toHaveAttribute('aria-pressed', 'true');
    expect(navigation.getByRole('button', { name: /^Saved/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('opens the Opportunities workspace from dashboard navigation', async () => {
    render(<SignalShell surface="dashboard" />);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Reading views' })).getByRole('button', { name: 'Opportunities' }));
    expect(await screen.findByRole('heading', { name: 'Find your next move.' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Egypt' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Opportunity sources' })).toBeInTheDocument();
  });

  it('opens Product Hunting, adds a keyword with its Chinese translation, and lists the stores', async () => {
    render(<SignalShell surface="dashboard" />);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Reading views' })).getByRole('button', { name: 'Product Hunting' }));
    expect(await screen.findByRole('heading', { name: 'Product Hunting' })).toBeInTheDocument();
    expect(await screen.findByText('Made-in-China')).toBeInTheDocument();
    expect(screen.getByText(/^DHgate/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Product keyword' }), { target: { value: 'magnetic phone holder' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/Chinese stores will search "磁吸手机支架"/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /magnetic phone holder/ })).toBeInTheDocument();
  });

  it('focuses search with slash without hijacking selects or modifier shortcuts', () => {
    render(<SignalShell surface="dashboard" />);
    const select = screen.getByRole('combobox', { name: 'Filter by website' });
    select.focus();
    expect(fireEvent.keyDown(select, { key: '/' })).toBe(true);
    expect(select).toHaveFocus();
    const sync = screen.getByRole('button', { name: 'Resync news' });
    sync.focus();
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      expect(fireEvent.keyDown(sync, { key: '/', [modifier]: true })).toBe(true);
      expect(sync).toHaveFocus();
    }
    fireEvent.keyDown(sync, { key: '/' });
    expect(screen.getByRole('textbox', { name: 'Search stored signals' })).toHaveFocus();
  });
});
