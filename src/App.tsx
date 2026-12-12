/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthProvider, useAuth } from './components/AuthContext';
import { CustomerPortal } from './components/CustomerPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicWebsite, type PublicPage } from './components/PublicWebsite';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLANS,
  DEFAULT_SERVICES,
  DEFAULT_SITE_SETTINGS,
} from './lib/defaults';
import {
  fetchApprovedReviews,
  fetchCategories,
  fetchPlans,
  fetchServices,
  fetchSiteSettings,
} from './lib/store';
import type {
  MembershipPlan,
  ServiceCategory,
  ServiceItem,
  ServiceReview,
  SiteSettings,
} from './types/domain';

type AppView = 'public' | 'customer' | 'admin';

function AppShell() {
  const { authReady, firebaseUser, isStaff } = useAuth();

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('mdc_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  const [view, setView] = useState<AppView>('public');
  const [publicPage, setPublicPage] = useState<PublicPage>('home');
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [plans, setPlans] = useState<MembershipPlan[]>(DEFAULT_PLANS);
  const [categories, setCategories] = useState<ServiceCategory[]>(DEFAULT_CATEGORIES);
  const [services, setServices] = useState<ServiceItem[]>(DEFAULT_SERVICES);
  const [reviews, setReviews] = useState<ServiceReview[]>([]);
  const [preselectedPlan, setPreselectedPlan] = useState<MembershipPlan | null>(null);
  const [preselectedService, setPreselectedService] = useState<ServiceItem | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('mdc_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const reloadCatalog = useCallback(async () => {
    const [st, pl, cat, svc, rev] = await Promise.all([
      fetchSiteSettings(),
      fetchPlans(isStaff),
      fetchCategories(isStaff),
      fetchServices(isStaff),
      fetchApprovedReviews(),
    ]);
    setSettings(st);
    setPlans(pl);
    setCategories(cat);
    setServices(svc);
    setReviews(rev);
    if (st.siteName) {
      document.title = `${st.siteName} — Digital Membership & Services Platform`;
    }
  }, [isStaff]);

  useEffect(() => {
    reloadCatalog();
  }, [reloadCatalog]);

  // If user signs out while in protected views, return to public login
  useEffect(() => {
    if (authReady && !firebaseUser && view !== 'public') {
      setView('public');
      setPublicPage('login');
    }
  }, [authReady, firebaseUser, view]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#030712] text-slate-900 dark:text-white">
        <div className="text-center space-y-2">
          <p className="text-sm font-semibold tracking-tight">{settings.siteName}</p>
          <p className="text-xs text-slate-500">Loading secure workspace...</p>
        </div>
      </div>
    );
  }

  if (view === 'admin') {
    if (!firebaseUser || !isStaff) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#030712] p-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B132B] p-6 space-y-4 text-center">
            <h2 className="text-lg font-bold">Unauthorized Access</h2>
            <p className="text-xs text-slate-500">
              Admin Workspace access requires a verified Staff or Administrator account.
            </p>
            <button
              type="button"
              onClick={() => setView(firebaseUser ? 'customer' : 'public')}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
            >
              Return Safely
            </button>
          </div>
        </div>
      );
    }

    return (
      <AdminDashboard
        settings={settings}
        plans={plans}
        categories={categories}
        services={services}
        theme={theme}
        toggleTheme={toggleTheme}
        onReloadCatalog={reloadCatalog}
        onGoCustomer={() => setView('customer')}
        onGoPublic={() => setView('public')}
      />
    );
  }

  if (view === 'customer' && firebaseUser) {
    return (
      <CustomerPortal
        settings={settings}
        plans={plans}
        categories={categories}
        services={services}
        theme={theme}
        toggleTheme={toggleTheme}
        preselectedPlan={preselectedPlan}
        preselectedService={preselectedService}
        onClearPreselection={() => {
          setPreselectedPlan(null);
          setPreselectedService(null);
        }}
        onGoPublic={() => setView('public')}
        onGoAdmin={isStaff ? () => setView('admin') : undefined}
      />
    );
  }

  return (
    <PublicWebsite
      page={publicPage}
      setPage={setPublicPage}
      settings={settings}
      plans={plans}
      categories={categories}
      services={services}
      reviews={reviews}
      theme={theme}
      toggleTheme={toggleTheme}
      onSelectPlan={(plan) => {
        setPreselectedPlan(plan);
        if (firebaseUser) {
          setView('customer');
        } else {
          setPublicPage('login');
        }
      }}
      onSelectService={(svc) => {
        setPreselectedService(svc);
        if (firebaseUser) {
          setView('customer');
        } else {
          setPublicPage('login');
        }
      }}
      onGoPortal={() => {
        if (firebaseUser) {
          setView(isStaff ? 'admin' : 'customer');
        } else {
          setPublicPage('login');
        }
      }}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
