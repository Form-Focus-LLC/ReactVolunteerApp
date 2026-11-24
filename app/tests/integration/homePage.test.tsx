import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Activity cards have their own integration coverage, including data loading and actions.
vi.mock('../../src/components/user/HomeActivity', () => ({ default: () => <section aria-label="Home activity" /> }));
vi.mock('../../src/services/publicUpdates', () => ({
  listPublicUpdates: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
}));

const mocks = vi.hoisted(() => ({
  state: {
    siteContent: {
      mission: '',
      goals: '',
      about: { name: '', bio: '', imageUrl: '', imagePath: '' },
    },
    overlayGroups: [],
    publishedOverlayGroups: [],
    effectiveVisibleIds: [],
    submitted: false,
    signupNotice: '',
    newsletterRetryEmail: '',
    newsletterRetryBusy: false,
    signupError: '',
  },
  handleSignup: vi.fn(),
  handleNewsletterRetry: vi.fn(),
  setSignupError: vi.fn(),
  setPage: vi.fn(),
  toggleOverlayGroup: vi.fn(),
  mapProps: [] as any[],
}));

vi.mock('../../src/context/AppContext', async () => {
  const React = await import('react');
  return {
    useApp: () => {
      const [form, setForm] = React.useState({ name: '', email: '', phone: '', newsletterOptIn: false });
      const [openFaq, setOpenFaq] = React.useState(null);
      const [effectiveVisibleIds, setEffectiveVisibleIds] = React.useState(mocks.state.effectiveVisibleIds);

      return {
        siteContent: mocks.state.siteContent,
        overlayGroups: mocks.state.overlayGroups,
        publishedOverlayGroups: mocks.state.publishedOverlayGroups,
        effectiveVisibleIds,
        toggleOverlayGroup: (id) => {
          mocks.toggleOverlayGroup(id);
          setEffectiveVisibleIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
        },
        submitted: mocks.state.submitted,
        signupNotice: mocks.state.signupNotice,
        newsletterRetryEmail: mocks.state.newsletterRetryEmail,
        newsletterRetryBusy: mocks.state.newsletterRetryBusy,
        signupError: mocks.state.signupError,
        form,
        setForm,
        setSignupError: mocks.setSignupError,
        handleSignup: (event) => {
          event.preventDefault();
          mocks.handleSignup({ ...form });
        },
        handleNewsletterRetry: mocks.handleNewsletterRetry,
        openFaq,
        setOpenFaq,
        setPage: mocks.setPage,
      };
    },
  };
});

vi.mock('../../src/components/Map', () => ({
  default: (props) => {
    mocks.mapProps.push(props);
    return <div data-testid="map-view" data-visible-groups={props.visibleGroupIds.join(',')} />;
  },
}));

vi.mock('lucide-react', async () => {
  const React = await import('react');
  const Icon = React.forwardRef((props, ref) => React.createElement('svg', { ...props, ref }));
  const icons = [
    'Check', 'ChevronDown', 'Droplets', 'HelpCircle', 'Leaf', 'Mail', 'MapPin', 'Target', 'Users',
  ];
  return Object.fromEntries([['__esModule', true], ...icons.map(name => [name, Icon])]);
});

import HomePage from '../../src/components/user/pages/HomePage';

beforeEach(() => {
  mocks.state.siteContent = {
    mission: '',
    goals: '',
    about: { name: '', bio: '', imageUrl: '', imagePath: '' },
  };
  mocks.state.overlayGroups = [];
  mocks.state.publishedOverlayGroups = [];
  mocks.state.effectiveVisibleIds = [];
  mocks.state.submitted = false;
  mocks.state.signupNotice = '';
  mocks.state.newsletterRetryEmail = '';
  mocks.state.newsletterRetryBusy = false;
  mocks.state.signupError = '';
  mocks.handleSignup.mockClear();
  mocks.handleNewsletterRetry.mockClear();
  mocks.setSignupError.mockClear();
  mocks.setPage.mockClear();
  mocks.toggleOverlayGroup.mockClear();
  mocks.mapProps = [];
});

describe('HomePage landing content', () => {
  it('renders the full public landing page with safe fallback content', async () => {
    render(<HomePage />);

    expect(screen.getByRole('heading', { name: 'Friends of Tillery Fields' })).toBeInTheDocument();
    expect(screen.getByText(/restore tillery fields/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /service area/i })).toBeInTheDocument();
    expect(await screen.findByTestId('map-view')).toHaveAttribute('data-visible-groups', '');
    expect(screen.getByText(/restoration plan priorities/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /remove invasive flora/i })).toHaveAttribute('href', '/plants');
    expect(screen.getByRole('heading', { name: /volunteer/i })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /email me friends of tillery fields newsletters/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /faq/i })).toBeInTheDocument();
  });

  it('puts announcements above the combined volunteer and newsletter signup', () => {
    render(<HomePage />);
    const mission = screen.getByRole('region', { name: 'Our Mission' });
    const activity = screen.getByRole('region', { name: 'Home activity' });
    const join = screen.getByRole('region', { name: 'Join the effort' });
    const updates = screen.getByRole('region', { name: 'Announcements & newsletters' });
    const faq = screen.getByRole('heading', { name: 'FAQ' });
    const goals = screen.getByRole('region', { name: 'Our Goals' });
    const area = screen.getByRole('region', { name: 'Service Area' });

    expect(mission.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(activity.compareDocumentPosition(area) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(area.compareDocumentPosition(goals) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(goals.compareDocumentPosition(updates) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(updates.compareDocumentPosition(join) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(join.compareDocumentPosition(faq) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(join.querySelectorAll('form')).toHaveLength(1);
    expect(within(join).getByRole('heading', { name: 'Volunteer' })).toBeInTheDocument();
    expect(within(join).getByRole('checkbox', { name: /newsletters/i })).not.toBeChecked();
  });

  it('renders CMS-supplied mission and goals as the current editable content', () => {
    mocks.state.siteContent = {
      mission: '## Community Mission\n\nKeep **waterways** clean with [neighbors](https://example.test).',
      goals: '- Host monthly cleanups\n- Share accessible maps',
      about: { name: '', bio: '', imageUrl: '', imagePath: '' },
    };

    const { container } = render(<HomePage />);

    expect(screen.getByRole('heading', { name: /community mission/i })).toBeInTheDocument();
    expect(screen.getByText('waterways')).toBeInTheDocument();
    expect(screen.queryByText(/restore tillery fields/i)).not.toBeInTheDocument();
    expect(screen.getByText(/host monthly cleanups/i)).toBeInTheDocument();
    expect(screen.getByText(/restoration plan priorities/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /remove invasive flora/i })).not.toBeInTheDocument();

    const link = container.querySelector('a[href="https://example.test"]');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('only shows published overlay groups and wires the legend toggle back to the page state', async () => {
    mocks.state.overlayGroups = [
      { id: 'public-boundary', name: 'Public creek boundary', color: '#047857', published: true, geojson: { features: [] } },
      { id: 'draft-boundary', name: 'Draft staging area', color: '#dc2626', published: false, geojson: { features: [] } },
    ];
    mocks.state.publishedOverlayGroups = [mocks.state.overlayGroups[0]];
    mocks.state.effectiveVisibleIds = ['public-boundary'];

    render(<HomePage />);
    const user = userEvent.setup();

    expect(screen.getByRole('button', { name: /public creek boundary/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /draft staging area/i })).not.toBeInTheDocument();
    expect(await screen.findByTestId('map-view')).toHaveAttribute('data-visible-groups', 'public-boundary');

    await user.click(screen.getByRole('button', { name: /public creek boundary/i }));

    expect(mocks.toggleOverlayGroup).toHaveBeenCalledWith('public-boundary');
    await waitFor(() => expect(screen.getByTestId('map-view')).toHaveAttribute('data-visible-groups', ''));
  });

  it('opens and closes FAQ answers without disturbing the rest of the page', async () => {
    render(<HomePage />);
    const user = userEvent.setup();

    expect(screen.getByText(/organizes volunteers to help beautify and enrich tillery fields/i)).not.toBeVisible();

    await user.click(screen.getByRole('button', { name: /what is the purpose of this group/i }));
    expect(screen.getByText(/organizes volunteers to help beautify and enrich tillery fields/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /what is the purpose of this group/i }));
    expect(screen.getByText(/organizes volunteers to help beautify and enrich tillery fields/i)).not.toBeVisible();
    expect(screen.getByRole('heading', { name: /volunteer/i })).toBeInTheDocument();
  });
});

describe('HomePage public forms', () => {
  it('submits volunteer signup values through the landing form', async () => {
    render(<HomePage />);
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText('Name'), 'Jane Walker');
    await user.type(screen.getByPlaceholderText('Email'), 'jane@example.com');
    await user.type(screen.getByPlaceholderText(/phone/i), '512-555-0110');
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    expect(mocks.setSignupError).toHaveBeenCalledWith('');
    await waitFor(() => expect(mocks.handleSignup).toHaveBeenCalledWith({
      name: 'Jane Walker',
      email: 'jane@example.com',
      phone: '512-555-0110',
      newsletterOptIn: false,
    }));
  });

  it('sends newsletter opt-in with the same volunteer email', async () => {
    render(<HomePage />);
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText('Name'), 'Jane Walker');
    await user.type(screen.getByPlaceholderText('Email'), 'updates@example.com');
    await user.click(screen.getByRole('checkbox', { name: /newsletters/i }));
    await user.click(screen.getByRole('button', { name: /sign up/i }));

    await waitFor(() => expect(mocks.handleSignup).toHaveBeenCalledWith({
      name: 'Jane Walker', email: 'updates@example.com', phone: '', newsletterOptIn: true,
    }));
  });

  it('surfaces provider success and error states on the landing page', async () => {
    mocks.state.signupError = 'Please enter a valid email address.';
    const { rerender } = render(<HomePage />);
    expect(await screen.findByText(/No announcements yet/)).toBeInTheDocument();

    expect(screen.getByText(/please enter a valid email address/i)).toBeInTheDocument();
    mocks.state.submitted = true;
    mocks.state.signupNotice = 'Thanks for volunteering! Your newsletter request was received.';
    mocks.state.signupError = '';
    rerender(<HomePage />);

    expect(screen.getByRole('status')).toHaveTextContent('Your newsletter request was received');
  });
});
