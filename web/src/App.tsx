import { lazy, Suspense, useState } from 'react';
import {
  Navigate,
  Route,
  RouterProvider,
  Routes,
  createBrowserRouter,
  useLocation,
  useParams,
  useRouteError,
} from 'react-router';
import { Toaster } from 'sonner';
import { Layout } from '@/components/layout/Layout';
import { DesktopShell } from '@/components/layout/DesktopShell';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ConfirmProvider } from '@/components/ui/confirm';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useAppLockStore } from '@/store/useAppLockStore';
import { useAutoLock } from '@/hooks/useAutoLock';
import { useAutoHide } from '@/hooks/useAutoHide';
import { UnhidePinDialogs } from '@/components/UnhidePinDialogs';
import { BackupUnlockPrompt } from '@/components/BackupUnlockPrompt';
import { CloudConflictDialog } from '@/components/CloudConflictDialog';
import { StorageFullDialog } from '@/components/StorageFullDialog';
import { useReminderSync } from '@/hooks/useReminderSync';
import { useStoreSync } from '@/hooks/useStoreSync';
import { useUpdatePrompt } from '@/hooks/useUpdatePrompt';
import { useSync } from '@/hooks/useSync';
import { useSessionRefresh } from '@/hooks/useSessionRefresh';
import { SyncDialogs } from '@/components/sync/SyncDialogs';

const Onboarding = lazy(() =>
  import('@/components/onboarding/Onboarding').then((m) => ({ default: m.Onboarding })),
);

const LockScreen = lazy(() =>
  import('@/components/applock/LockScreen').then((m) => ({ default: m.LockScreen })),
);

// Lazy-loaded pages (route-based code splitting)
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Accounts = lazy(() => import('@/pages/Accounts'));
const Transactions = lazy(() => import('@/pages/Transactions'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Settings = lazy(() => import('@/pages/Settings'));
const Tools = lazy(() => import('@/pages/Tools'));
const SettingsCategory = lazy(() => import('@/pages/SettingsCategory'));
const AddTransaction = lazy(() => import('@/pages/AddTransaction'));
const AccountDetail = lazy(() => import('@/pages/AccountDetail'));
const AddAccount = lazy(() => import('@/pages/AddAccount'));
const ManageCategories = lazy(() => import('@/pages/ManageCategories'));
const ManageLabels = lazy(() => import('@/pages/ManageLabels'));
const Budgets = lazy(() => import('@/pages/Budgets'));
const Recurring = lazy(() => import('@/pages/Recurring'));
const Goals = lazy(() => import('@/pages/Goals'));
const Debts = lazy(() => import('@/pages/Debts'));
const Loans = lazy(() => import('@/pages/Loans'));
const AddLoan = lazy(() => import('@/pages/AddLoan'));
const LoanSchedule = lazy(() => import('@/pages/LoanSchedule'));
const Templates = lazy(() => import('@/pages/Templates'));
const Merchants = lazy(() => import('@/pages/Merchants'));
const BillCalendar = lazy(() => import('@/pages/BillCalendar'));
const ImportStatement = lazy(() => import('@/pages/ImportStatement'));
const MatchStatement = lazy(() => import('@/pages/MatchStatement'));
const YearInReview = lazy(() => import('@/pages/YearInReview'));
const Login = lazy(() => import('@/pages/auth/Login'));
const Register = lazy(() => import('@/pages/auth/Register'));
const VerifyOtp = lazy(() => import('@/pages/auth/VerifyOtp'));
const ForgotPassword = lazy(() => import('@/pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/auth/ResetPassword'));
const PrivacyPolicy = lazy(() => import('@/pages/legal/PrivacyPolicy'));
const TermsOfService = lazy(() => import('@/pages/legal/TermsOfService'));

function PageLoader() {
  return (
    <div className="flex h-screen items-center justify-center">
      <div className="border-primary h-8 w-8 animate-spin rounded-full border-4 border-t-transparent" />
    </div>
  );
}

/**
 * Edit routes: a stale or mistyped id redirects to the list instead of rendering a blank "add"
 * form. The check is made once, at mount — an entity deleted from inside its own edit screen
 * must not trigger a redirect that fights that screen's own navigate(-1).
 */
function EditGuard({
  exists,
  fallback,
  children,
}: {
  exists: (id: string) => boolean;
  fallback: string;
  children: React.ReactNode;
}) {
  const { id } = useParams();
  const [found] = useState(() => (id ? exists(id) : false));
  if (!found) return <Navigate to={fallback} replace />;
  return <>{children}</>;
}

const hasAccount = (id: string) => useFinanceStore.getState().accounts.some((a) => a.id === id);
const hasTransaction = (id: string) =>
  useFinanceStore.getState().transactions.some((t) => t.id === id);
const hasTemplate = (id: string) => useFinanceStore.getState().templates.some((t) => t.id === id);
const hasLoan = (id: string) => useFinanceStore.getState().loans.some((l) => l.id === id);

/** Open before setup: the landing page's footer links, and signing in to restore a backup. */
const PRE_ONBOARDING_PATHS = new Set([
  '/privacy',
  '/terms',
  // Restoring a cloud backup is offered on the first step, and needs the account.
  '/login',
  '/register',
  '/verify-otp',
  '/forgot-password',
  '/reset-password',
]);

function AppRoutes() {
  const { pathname } = useLocation();
  const isHydrated = useFinanceStore((s) => s.isHydrated);
  const onboardedAt = useFinanceStore((s) => s.settings.onboardedAt);
  const isLockReady = useAppLockStore((s) => s.isReady);
  const isLocked = useAppLockStore((s) => s.isLocked);

  // Gate on both hydrations so a returning user never sees the wizard — or a flash of their
  // balances — before the persisted state lands.
  //
  // Every gate here renders *instead of* <Routes> and never navigates, which is what lets a
  // share target, a manifest shortcut or a notification click survive them: the URL — query
  // string and all — is untouched, and matches the moment the gates lift. Redirecting to "/"
  // from any of them would silently break every deep-link entry point.
  //
  // Lock before onboarding: in practice the states are disjoint, but if they ever co-occur a
  // locked app must not show a wizard that a stranger could complete.
  if (!isHydrated || !isLockReady) return <PageLoader />;
  if (isLocked) return <LockScreen />;
  if (!onboardedAt && !PRE_ONBOARDING_PATHS.has(pathname)) return <Onboarding />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="tools" element={<Tools />} />
        <Route path="settings" element={<Settings />} />
        <Route path="settings/:category" element={<SettingsCategory />} />
      </Route>
      {/* Full-screen on mobile; on desktop the sidebar stays (DesktopShell). */}
      <Route element={<DesktopShell />}>
        <Route path="add-transaction" element={<AddTransaction />} />
        <Route
          path="edit-transaction/:id"
          element={
            <EditGuard exists={hasTransaction} fallback="/transactions">
              <AddTransaction />
            </EditGuard>
          }
        />
        {/* Web Share Target. Must be an explicit route — the "*" catch-all below redirects to
            "/" and would drop the shared payload's query params on the way. */}
        <Route path="share-target" element={<AddTransaction />} />
        <Route path="add-account" element={<AddAccount />} />
        <Route
          path="account/:id"
          element={
            <EditGuard exists={hasAccount} fallback="/accounts">
              <AccountDetail />
            </EditGuard>
          }
        />
        <Route
          path="account/:id/statement"
          element={
            <EditGuard exists={hasAccount} fallback="/accounts">
              <MatchStatement />
            </EditGuard>
          }
        />
        <Route path="import-statement" element={<ImportStatement />} />
        <Route path="bills" element={<BillCalendar />} />
        <Route
          path="edit-account/:id"
          element={
            <EditGuard exists={hasAccount} fallback="/accounts">
              <AddAccount />
            </EditGuard>
          }
        />
        <Route path="manage-categories" element={<ManageCategories />} />
        <Route path="manage-labels" element={<ManageLabels />} />
        <Route path="budgets" element={<Budgets />} />
        <Route path="recurring" element={<Recurring />} />
        <Route path="goals" element={<Goals />} />
        <Route path="debts" element={<Debts />} />
        <Route path="loans" element={<Loans />} />
        <Route path="add-loan" element={<AddLoan />} />
        <Route
          path="loan-schedule/:id"
          element={
            <EditGuard exists={hasLoan} fallback="/loans">
              <LoanSchedule />
            </EditGuard>
          }
        />
        <Route
          path="edit-loan/:id"
          element={
            <EditGuard exists={hasLoan} fallback="/loans">
              <AddLoan />
            </EditGuard>
          }
        />
        <Route path="templates" element={<Templates />} />
        <Route path="add-template" element={<AddTransaction key="template" asTemplate />} />
        <Route
          path="edit-template/:id"
          element={
            <EditGuard exists={hasTemplate} fallback="/templates">
              <AddTransaction key="template" asTemplate />
            </EditGuard>
          }
        />
        <Route path="merchants" element={<Merchants />} />
        <Route path="year-in-review" element={<YearInReview />} />
      </Route>
      <Route path="login" element={<Login />} />
      <Route path="register" element={<Register />} />
      <Route path="verify-otp" element={<VerifyOtp />} />
      <Route path="forgot-password" element={<ForgotPassword />} />
      <Route path="reset-password" element={<ResetPassword />} />
      <Route path="privacy" element={<PrivacyPolicy />} />
      <Route path="terms" element={<TermsOfService />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

const TOAST_OFFSET = 'calc(env(safe-area-inset-bottom, 0px) + var(--toast-bottom))';

/** Everything that needs the router. It outlives every route change. */
function AppShell() {
  // Sonner renders its own light/dark palette; follow the app's setting (incl. "system").
  const theme = useFinanceStore((s) => s.settings.theme);
  return (
    <ConfirmProvider>
      <Suspense fallback={<PageLoader />}>
        <AppRoutes />
      </Suspense>
      <UnhidePinDialogs />
      <BackupUnlockPrompt />
      <CloudConflictDialog />
      <StorageFullDialog />
      <SyncDialogs />
      <Toaster
        // Above the bottom bar and the + (or a form's save bar), never over a page's title.
        position="bottom-center"
        theme={theme}
        closeButton
        offset={{ bottom: TOAST_OFFSET }}
        mobileOffset={{ bottom: TOAST_OFFSET }}
      />
    </ConfirmProvider>
  );
}

/** The router catches render errors itself; hand them to the app's own `ErrorBoundary`. */
function RethrowRouteError(): never {
  throw useRouteError();
}

/**
 * One catch-all route around `<Routes>`. A data router is what `useBlocker` needs, which is how a
 * half-filled form can ask before the browser's own Back button leaves it.
 */
const router = createBrowserRouter([
  { path: '*', element: <AppShell />, errorElement: <RethrowRouteError /> },
]);

export default function App() {
  // Here rather than in AppRoutes: AppRoutes is inside <Suspense>, and a suspending lazy route
  // would tear down the visibility listener while its chunk loads. App never suspends.
  useAutoLock();
  useAutoHide();
  useStoreSync();
  useReminderSync();
  useSync();
  useSessionRefresh();
  useUpdatePrompt();
  return (
    <ErrorBoundary>
      <RouterProvider router={router} />
    </ErrorBoundary>
  );
}
