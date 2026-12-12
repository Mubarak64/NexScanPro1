import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Mail,
  MapPin,
  Menu,
  Moon,
  Phone,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { formatInr } from '../lib/firebase';
import type {
  MembershipPlan,
  ServiceCategory,
  ServiceItem,
  ServiceReview,
  SiteSettings,
} from '../types/domain';

export type PublicPage =
  | 'home'
  | 'about'
  | 'services'
  | 'plans'
  | 'pricing'
  | 'contact'
  | 'faq'
  | 'terms'
  | 'privacy'
  | 'refund'
  | 'login'
  | 'register';

export function PublicWebsite({
  page,
  setPage,
  settings,
  plans,
  categories,
  services,
  reviews,
  theme,
  toggleTheme,
  onSelectPlan,
  onSelectService,
  onGoPortal,
}: {
  page: PublicPage;
  setPage: (p: PublicPage) => void;
  settings: SiteSettings;
  plans: MembershipPlan[];
  categories: ServiceCategory[];
  services: ServiceItem[];
  reviews: ServiceReview[];
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  onSelectPlan: (plan: MembershipPlan) => void;
  onSelectService: (svc: ServiceItem) => void;
  onGoPortal: () => void;
}) {
  const {
    firebaseUser,
    isStaff,
    signInGoogle,
    loginWithEmail,
    registerWithEmail,
    requestPasswordReset,
  } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [serviceQuery, setServiceQuery] = useState('');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [billingFilter, setBillingFilter] = useState<'monthly' | 'yearly'>('monthly');

  // Auth form states
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Contact form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMsg, setContactMsg] = useState('');
  const [contactSent, setContactSent] = useState(false);

  const navigate = (next: PublicPage) => {
    setPage(next);
    setMobileMenuOpen(false);
    setAuthError('');
    setAuthNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filteredServices = services.filter((s) => {
    const matchesCat = selectedCat === 'all' || s.categoryId === selectedCat;
    const matchesQuery =
      !serviceQuery.trim() ||
      s.name.toLowerCase().includes(serviceQuery.toLowerCase()) ||
      s.description.toLowerCase().includes(serviceQuery.toLowerCase());
    return matchesCat && matchesQuery;
  });

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInGoogle();
      onGoPortal();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      await loginWithEmail(authEmail, authPassword);
      onGoPortal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      if (msg.includes('operation-not-allowed')) {
        setAuthError(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password). Use "Continue with Google" below or enable Email/Password in Firebase.'
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!authName.trim() || !authEmail.trim() || authPassword.length < 6) {
      setAuthError('Enter your full name, valid email, and a password of at least 6 characters.');
      return;
    }
    setAuthLoading(true);
    try {
      await registerWithEmail({
        name: authName,
        email: authEmail,
        password: authPassword,
        phone: authPhone,
      });
      setAuthNotice('Account created and verification email sent.');
      onGoPortal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      if (msg.includes('operation-not-allowed')) {
        setAuthError(
          'Email/Password registration requires enabling the Email/Password provider in Firebase Console (Authentication -> Sign-in method). You can sign in immediately with Google below.'
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setAuthError('');
    setAuthNotice('');
    if (!authEmail.trim()) {
      setAuthError('Enter your email address first to receive a password reset link.');
      return;
    }
    try {
      await requestPasswordReset(authEmail);
      setAuthNotice('Password reset link sent to your email address.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not send reset email.');
    }
  };

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactEmail.includes('@') || !contactMsg.trim()) return;
    setContactSent(true);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#030712] dark:text-[#F9FAFB]">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#030712]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <button
            type="button"
            onClick={() => navigate('home')}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 text-left"
          >
            {settings.siteName || 'Mubarak Digital Club'}
          </button>

          {/* Zone 2: 5 clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <button
              type="button"
              onClick={() => navigate('services')}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 dark:hover:text-white transition-colors ${
                page === 'services' ? 'text-blue-600 dark:text-cyan-400 underline underline-offset-4' : ''
              }`}
            >
              Services
            </button>
            <button
              type="button"
              onClick={() => navigate('plans')}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 dark:hover:text-white transition-colors ${
                page === 'plans' ? 'text-blue-600 dark:text-cyan-400 underline underline-offset-4' : ''
              }`}
            >
              Memberships
            </button>
            <button
              type="button"
              onClick={() => navigate('pricing')}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 dark:hover:text-white transition-colors ${
                page === 'pricing' ? 'text-blue-600 dark:text-cyan-400 underline underline-offset-4' : ''
              }`}
            >
              Pricing
            </button>
            <button
              type="button"
              onClick={() => navigate('about')}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 dark:hover:text-white transition-colors ${
                page === 'about' ? 'text-blue-600 dark:text-cyan-400 underline underline-offset-4' : ''
              }`}
            >
              About
            </button>
            <button
              type="button"
              onClick={() => navigate('contact')}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 dark:hover:text-white transition-colors ${
                page === 'contact' ? 'text-blue-600 dark:text-cyan-400 underline underline-offset-4' : ''
              }`}
            >
              Contact
            </button>
          </nav>

          {/* Zone 3: 1 primary action (plus mobile menu trigger on small screens) */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => (firebaseUser ? onGoPortal() : navigate('login'))}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0 transition-colors"
            >
              {firebaseUser ? (isStaff ? 'Open Workspace' : 'Member Portal') : 'Member Login'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] px-4 py-4 space-y-2">
            {(
              [
                ['home', 'Home'],
                ['services', 'Services'],
                ['plans', 'Membership Plans'],
                ['pricing', 'Pricing'],
                ['about', 'About Us'],
                ['faq', 'FAQ'],
                ['contact', 'Contact'],
                ['login', 'Login'],
                ['register', 'Register'],
              ] as [PublicPage, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => navigate(key)}
                className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Main Public Content */}
      <main className="flex-1">
        {page === 'home' && (
          <>
            {/* Hero Section */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-14 pb-16 lg:pt-20 lg:pb-24">
              <div className="grid lg:grid-cols-12 gap-10 items-stretch">
                <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
                  <p className="text-sm font-medium text-blue-600 dark:text-cyan-400">
                    Membership-Based Creative &amp; Software Studio
                  </p>
                  <h1
                    className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.12]"
                    style={{ textWrap: 'balance' }}
                  >
                    {settings.heroTitle}
                  </h1>
                  <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                    {settings.heroSubtitle}
                  </p>
                  <div className="flex flex-wrap items-center gap-4 pt-2">
                    <button
                      type="button"
                      onClick={() => navigate('plans')}
                      className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      Explore Membership Plans
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('services')}
                      className="px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      Browse Service Catalog
                    </button>
                  </div>
                </div>

                {/* Right Operational Summary Visual */}
                <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 sm:p-8 flex flex-col justify-between space-y-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>Platform Operations</span>
                      <span>INR Billing · Verified Delivery</span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                      Three Specialized Service Tracks
                    </h2>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      <div className="py-3.5 flex items-start justify-between gap-4">
                        <div>
                          <p className="font-semibold text-sm text-slate-900 dark:text-white">
                            01. Digital Design &amp; Collateral
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Logos, banners, thumbnails, posters, PDF formatting
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                          From ₹249
                        </span>
                      </div>
                      <div className="py-3.5 flex items-start justify-between gap-4">
                        <div>
                          <p className="font-semibold text-sm text-slate-900 dark:text-white">
                            02. Website &amp; Android Engineering
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Landing pages, business &amp; e-commerce sites, Android apps
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                          Quoted &amp; Tracked
                        </span>
                      </div>
                      <div className="py-3.5 flex items-start justify-between gap-4">
                        <div>
                          <p className="font-semibold text-sm text-slate-900 dark:text-white">
                            03. Social Media Workflows
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Post packs, captions, content calendar, monthly reports
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                          Approval Ready
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Razorpay Verified Checkout</span>
                    <span>Immutable Credit Ledger</span>
                  </div>
                </div>
              </div>

              {/* 4-column workflow KPI strip below hero split */}
              <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Starting Plan</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1">₹199/mo</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">100 service credits included</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Order Tracking</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1">11 Stages</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Brief to final deliverable</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Payment Security</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1">HMAC-256</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Server-verified Razorpay</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Credit Balance</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1">Zero Debt</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Permanent ledger audit trail</p>
                </div>
              </div>
            </section>

            {/* How It Works */}
            <section className="border-t border-slate-200 dark:border-slate-800/80 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
                <div className="max-w-2xl">
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                    How Mubarak Digital Club Works
                  </h2>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-2">
                    A single workspace for selecting memberships, submitting briefs, approving milestones, and downloading verified deliverables.
                  </p>
                </div>
                <div className="grid md:grid-cols-3 gap-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-2">
                    <span className="text-xs font-mono text-blue-600 dark:text-cyan-400">01</span>
                    <h3 className="text-lg font-bold">Activate Membership</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      Choose Starter, Pro, Business, or Premium. Upon verified payment, your service credits are credited directly to your wallet.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-2">
                    <span className="text-xs font-mono text-blue-600 dark:text-cyan-400">02</span>
                    <h3 className="text-lg font-bold">Submit Service or Project Brief</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      Pick from fixed-credit digital services or request a custom quotation for websites and Android applications with file attachments.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-2">
                    <span className="text-xs font-mono text-blue-600 dark:text-cyan-400">03</span>
                    <h3 className="text-lg font-bold">Track Progress &amp; Receive Files</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      Monitor status updates, request revisions within plan limits, communicate via support tickets, and confirm completion.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Membership Plans Preview */}
            <section className="border-t border-slate-200 dark:border-slate-800/80 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                      Transparent Membership Tiers
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Every plan defines clear credit allowances, revision limits, and support response priority.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('pricing')}
                    className="text-sm font-semibold text-blue-600 dark:text-cyan-400 hover:underline whitespace-nowrap"
                  >
                    Compare full plan matrix
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {plans.map((plan) => (
                    <div
                      key={plan.id}
                      className={`rounded-2xl border p-6 flex flex-col justify-between space-y-6 ${
                        plan.id === 'business'
                          ? 'border-blue-600 dark:border-cyan-500/70 bg-white dark:bg-[#0B132B]'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B]'
                      }`}
                    >
                      <div className="space-y-4">
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-bold tracking-wide text-slate-900 dark:text-white">
                            {plan.name}
                          </span>
                          <span>{plan.supportPriority}</span>
                        </div>
                        <div>
                          <span className="text-3xl font-extrabold font-mono tabular-nums">
                            {formatInr(plan.priceInr)}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {' '}
                            / {plan.billingCycle === 'yearly' ? 'year' : 'month'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {plan.description}
                        </p>
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                          <div className="flex justify-between">
                            <span className="text-slate-500 dark:text-slate-400">Service Credits</span>
                            <span className="font-mono font-semibold tabular-nums">
                              {plan.creditsIncluded} CR
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-500 dark:text-slate-400">Revisions</span>
                            <span className="font-mono font-semibold tabular-nums">
                              Up to {plan.revisionLimit}
                            </span>
                          </div>
                          {plan.usageLimit && (
                            <p className="text-slate-600 dark:text-slate-300 pt-1">{plan.usageLimit}</p>
                          )}
                        </div>
                        {plan.includedServices && plan.includedServices.length > 0 && (
                          <ul className="space-y-1.5 pt-2 text-xs text-slate-600 dark:text-slate-300">
                            {plan.includedServices.map((item) => (
                              <li key={item} className="flex items-start gap-2">
                                <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectPlan(plan)}
                        className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                      >
                        Subscribe to {plan.name}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Verified Customer Reviews (if any exist in Firestore) */}
            {reviews.length > 0 && (
              <section className="border-t border-slate-200 dark:border-slate-800/80 py-14">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
                  <h2 className="text-2xl font-bold">Member Feedback</h2>
                  <div className="grid md:grid-cols-3 gap-5">
                    {reviews.slice(0, 6).map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {rev.userName}
                          </span>
                          <span className="font-mono tabular-nums">{rev.rating}/5</span>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-300">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        {/* Services Marketplace Page */}
        {page === 'services' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold tracking-tight">Services Marketplace</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Order fixed-credit digital services or request custom web and Android engineering quotes.
                </p>
              </div>
              <input
                type="search"
                value={serviceQuery}
                onChange={(e) => setServiceQuery(e.target.value)}
                placeholder="Search services..."
                className="w-full md:w-72 px-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B]"
              />
            </div>

            {/* Category Segmented Tabs */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedCat('all')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  selectedCat === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                All Categories
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCat(cat.id)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    selectedCat === cat.id
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredServices.map((svc) => (
                <div
                  key={svc.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 flex flex-col justify-between space-y-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>{svc.categoryName}</span>
                      <span className="font-mono tabular-nums">{svc.deliveryDays}d delivery</span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{svc.name}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {svc.description}
                    </p>
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
                      <p>
                        Fulfillment:{' '}
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {svc.fulfillmentMode === 'managed_custom' || svc.creditCost === 0
                            ? 'Managed / Custom Project Fulfillment'
                            : 'Online Digital Delivery'}
                        </span>
                      </p>
                      <p>
                        Revisions: <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{svc.revisionLimit}</span>
                      </p>
                      {svc.requiredInfo && <p className="line-clamp-2">Brief needed: {svc.requiredInfo}</p>}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatInr(svc.priceInr)}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-blue-600 dark:text-cyan-400">
                        {svc.creditCost > 0 ? `${svc.creditCost} Credits` : 'Custom Quote'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectService(svc)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
                    >
                      Request Service
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Membership Plans / Pricing Pages */}
        {(page === 'plans' || page === 'pricing') && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold tracking-tight">
                  {page === 'pricing' ? 'Membership Pricing & Limits' : 'Membership Plans'}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  All prices in {settings.currency} (+ {settings.taxPercent}% GST at checkout). Upgrade, downgrade, or cancel anytime.
                </p>
              </div>
              <div className="inline-flex p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B]">
                <button
                  type="button"
                  onClick={() => setBillingFilter('monthly')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                    billingFilter === 'monthly'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Monthly Plans
                </button>
                <button
                  type="button"
                  onClick={() => setBillingFilter('yearly')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg ${
                    billingFilter === 'yearly'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Yearly Plans
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {plans
                .filter((p) =>
                  plans.some((pl) => pl.billingCycle === billingFilter)
                    ? p.billingCycle === billingFilter
                    : true
                )
                .map((plan) => (
                  <div
                    key={plan.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 flex flex-col justify-between space-y-6"
                  >
                    <div className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-bold text-slate-900 dark:text-white">{plan.name}</span>
                        <span>{plan.durationDays} days</span>
                      </div>
                      <div className="text-3xl font-extrabold font-mono tabular-nums">
                        {formatInr(plan.priceInr)}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{plan.description}</p>
                      <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Credits</span>
                          <span className="font-mono font-semibold tabular-nums">{plan.creditsIncluded} CR</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Revisions</span>
                          <span className="font-mono font-semibold tabular-nums">{plan.revisionLimit}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Support</span>
                          <span className="font-semibold">{plan.supportPriority}</span>
                        </div>
                      </div>
                      {plan.includedServices && (
                        <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                          {plan.includedServices.map((s) => (
                            <li key={s} className="flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                              <span>{s}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectPlan(plan)}
                      className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      Choose {plan.name}
                    </button>
                  </div>
                ))}
            </div>
          </section>
        )}

        {/* About Page */}
        {page === 'about' && (
          <section className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-8">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">About {settings.siteName}</h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {settings.aboutContent}
            </p>
            <div className="grid sm:grid-cols-3 gap-5 pt-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2">
                <Layers className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
                <h3 className="font-bold text-sm">Structured Delivery</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Every service order and web/app project follows verified milestones and revision limits.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2">
                <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
                <h3 className="font-bold text-sm">Verified Billing</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Razorpay cryptographic verification and immutable credit wallet ledgers protect every rupee.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-5 space-y-2">
                <Smartphone className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
                <h3 className="font-bold text-sm">Mobile-First Portal</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage orders, credits, and support tickets seamlessly from Android phones, tablets, or desktop.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Contact Page */}
        {page === 'contact' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 py-14 grid md:grid-cols-2 gap-10">
            <div className="space-y-5">
              <h1 className="text-3xl font-bold tracking-tight">Contact Us</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Have questions about enterprise memberships, custom Android apps, or agency partnerships? Reach our support desk directly.
              </p>
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-3">
                  <Mail className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span>{settings.contactEmail}</span>
                </div>
                <div className="flex items-center gap-3">
                  <Phone className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span>{settings.supportPhone}</span>
                </div>
                <div className="flex items-center gap-3">
                  <MapPin className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span>WhatsApp Business: {settings.whatsappNumber}</span>
                </div>
              </div>
            </div>

            <form
              onSubmit={handleContactSubmit}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4"
            >
              <h2 className="text-lg font-bold">Send an Inquiry</h2>
              {contactSent ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-600 dark:text-emerald-300">
                  Thank you, {contactName}. Your inquiry has been logged—for tracked support tickets, please sign in to the Member Portal.
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                  />
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                  />
                  <textarea
                    required
                    rows={4}
                    value={contactMsg}
                    onChange={(e) => setContactMsg(e.target.value)}
                    placeholder="Tell us about your project or membership question..."
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                  >
                    Send Message
                  </button>
                </>
              )}
            </form>
          </section>
        )}

        {/* FAQ Page */}
        {page === 'faq' && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold tracking-tight">Frequently Asked Questions</h1>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {(settings.faqItems || []).map((item, idx) => (
                <div key={item.question} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(openFaqIdx === idx ? null : idx)}
                    className="w-full flex items-center justify-between text-left font-semibold text-sm sm:text-base py-1"
                  >
                    <span>{item.question}</span>
                    {openFaqIdx === idx ? (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>
                  {openFaqIdx === idx && (
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {item.answer}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Legal Pages (Terms, Privacy, Refund) */}
        {(page === 'terms' || page === 'privacy' || page === 'refund') && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 py-14 space-y-6">
            <h1 className="text-3xl font-bold tracking-tight">
              {page === 'terms'
                ? 'Terms and Conditions'
                : page === 'privacy'
                ? 'Privacy Policy'
                : 'Refund Policy'}
            </h1>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 sm:p-8 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {page === 'terms'
                ? settings.termsContent
                : page === 'privacy'
                ? settings.privacyContent
                : settings.refundContent}
            </div>
          </section>
        )}

        {/* Login & Register Pages */}
        {(page === 'login' || page === 'register') && (
          <section className="max-w-md mx-auto px-4 py-14">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 sm:p-8 space-y-6">
              <div className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight">
                  {page === 'login' ? 'Sign In to Your Account' : 'Create Member Account'}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Access memberships, service credits, orders, and support tickets.
                </p>
              </div>

              <button
                type="button"
                disabled={authLoading}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                Continue with Google
              </button>

              <div className="relative flex items-center justify-center text-xs text-slate-400">
                <span className="px-3 bg-white dark:bg-[#0B132B]">or use email &amp; password</span>
              </div>

              <form
                onSubmit={page === 'login' ? handleEmailLogin : handleEmailRegister}
                className="space-y-3"
              >
                {page === 'register' && (
                  <>
                    <input
                      type="text"
                      required
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      placeholder="Full name"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                    <input
                      type="tel"
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                      placeholder="WhatsApp / Phone (+91...)"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                    />
                  </>
                )}
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                />
                <input
                  type="password"
                  required
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Password (min 6 characters)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#030712]"
                />

                {authError && (
                  <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg p-2.5">
                    {authError}
                  </p>
                )}
                {authNotice && (
                  <p className="text-xs text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-2.5">
                    {authNotice}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {authLoading
                    ? 'Authenticating...'
                    : page === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
                </button>
              </form>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                {page === 'login' ? (
                  <>
                    <button
                      type="button"
                      onClick={handlePasswordReset}
                      className="hover:text-blue-600 dark:hover:text-cyan-400"
                    >
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('register')}
                      className="font-semibold text-blue-600 dark:text-cyan-400"
                    >
                      Create account
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('login')}
                    className="font-semibold text-blue-600 dark:text-cyan-400"
                  >
                    Already have an account? Sign in
                  </button>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#030712] py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-white">{settings.siteName}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{settings.tagline}</p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-500 dark:text-slate-400">
            <button type="button" onClick={() => navigate('faq')} className="hover:text-slate-900 dark:hover:text-white">
              FAQ
            </button>
            <button type="button" onClick={() => navigate('terms')} className="hover:text-slate-900 dark:hover:text-white">
              Terms
            </button>
            <button type="button" onClick={() => navigate('privacy')} className="hover:text-slate-900 dark:hover:text-white">
              Privacy
            </button>
            <button type="button" onClick={() => navigate('refund')} className="hover:text-slate-900 dark:hover:text-white">
              Refund Policy
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
