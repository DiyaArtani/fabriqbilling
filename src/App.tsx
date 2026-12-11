import React, { useCallback, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  ChevronDown,
  ChevronRight,
  Database,
  FilePlus2,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  BusinessSettings,
  Challan,
  DashboardStats,
  MastersCollection,
  MasterType,
  RegisteredBusiness,
  SequenceState,
  UserSession,
} from './types/challan';
import { api, DEFAULT_BUSINESS_SETTINGS, DEFAULT_SEQUENCE_STATE } from './services/api';
import {
  auth,
  googleProvider,
  isAdminEmail,
  isFirebaseConfigured,
  missingFirebaseEnvKeys,
  requireAuth,
} from './services/firebase';
import { DashboardPage, challanToExportInput } from './pages/DashboardPage';
import { ChallanFormPage } from './pages/ChallanFormPage';
import { AllChallansPage } from './pages/AllChallansPage';
import { InventoryPage } from './pages/InventoryPage';
import { MastersPage } from './pages/MastersPage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminPage } from './pages/AdminPage';
import { ChallanPreviewModal } from './components/ChallanPreviewModal';
import { useBusiness } from './context/BusinessContext';

type NavView = 'dashboard' | 'create' | 'challans' | 'inventory' | 'masters' | 'settings';

interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error';
}

function mapFirebaseUserToSession(user: FirebaseUser): UserSession {
  const email = user.email || '';
  const fallbackName = email ? email.split('@')[0] : 'Operator';
  return {
    uid: user.uid,
    email,
    displayName: user.displayName?.trim() || fallbackName,
    role: isAdminEmail(email) ? 'admin' : 'operator',
  };
}

function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled in Firebase Authentication Console.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

const MASTER_SUB_LINKS: Array<{ key: MasterType; label: string }> = [
  { key: 'customers', label: 'Customers' },
  { key: 'makers', label: 'Makers' },
  { key: 'packaging', label: 'Packaging' },
];

export default function App() {
  const {
    businessId,
    businessLoading,
    businessError,
    needsBusinessSetup,
    resolveBusinessForUser,
    createBusinessForCurrentUser,
    setActiveBusiness,
    clearBusiness,
  } = useBusiness();

  const [session, setSession] = useState<UserSession | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(() => !isFirebaseConfigured);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginName, setLoginName] = useState('');
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regBusinessAddress, setRegBusinessAddress] = useState('');
  const [regTagline, setRegTagline] = useState('');
  const [regProprietorName, setRegProprietorName] = useState('');
  const [regSignatoryTitle, setRegSignatoryTitle] = useState('');
  const [regStartingNumber, setRegStartingNumber] = useState('');
  const [regDefaultItemRows, setRegDefaultItemRows] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');

  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [masterCategory, setMasterCategory] = useState<MasterType>('customers');
  const [mastersOpen, setMastersOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [settings, setSettings] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS);
  const [sequence, setSequence] = useState<SequenceState>(DEFAULT_SEQUENCE_STATE);

  const [masters, setMasters] = useState<MastersCollection>({
    customers: [],
    makers: [],
    packaging: [],
    items: [],
  });

  const [challans, setChallans] = useState<Challan[]>([]);
  const [stats, setStats] = useState<DashboardStats>({
    totalChallans: 0,
    challansToday: 0,
    totalQuantity: 0,
    totalAmount: 0,
    totalCustomers: 0,
    totalItems: 0,
  });

  const [editingChallan, setEditingChallan] = useState<Challan | null>(null);
  const [viewingChallan, setViewingChallan] = useState<Challan | null>(null);
  const [impersonatedBusiness, setImpersonatedBusiness] = useState<RegisteredBusiness | null>(null);
  const [baseSettings, setBaseSettings] = useState<BusinessSettings | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const loadBootstrap = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    setLoadError('');
    try {
      const data = await api.bootstrap(businessId);
      setBaseSettings(data.settings);
      setSettings(
        impersonatedBusiness
          ? {
              ...data.settings,
              businessName: impersonatedBusiness.businessName,
              tagline: impersonatedBusiness.tagline,
              address: impersonatedBusiness.address,
              proprietorName: impersonatedBusiness.proprietorName,
              signatoryTitle: impersonatedBusiness.signatoryTitle || data.settings.signatoryTitle,
              logoDataUrl: impersonatedBusiness.logoDataUrl ?? data.settings.logoDataUrl,
            }
          : data.settings
      );
      setSequence(data.sequence);
      setMasters(data.masters);
      setChallans(data.challans);
      setStats(data.stats);
      if (session && session.role !== 'admin' && !impersonatedBusiness) {
        api.syncBusinessUsage(businessId, data.settings, data.stats).catch(() => {
          // Non-blocking sync for usage metrics
        });
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to connect to database');
    } finally {
      setLoading(false);
    }
  }, [businessId, impersonatedBusiness, session]);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setSession(mapFirebaseUserToSession(user));
      } else {
        setSession(null);
        clearBusiness();
        setChallans([]);
        setMasters({ customers: [], makers: [], packaging: [], items: [] });
        setStats({
          totalChallans: 0,
          challansToday: 0,
          totalQuantity: 0,
          totalAmount: 0,
          totalCustomers: 0,
          totalItems: 0,
        });
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, [clearBusiness]);

  const isAdmin = session?.role === 'admin';
  const sessionUid = session?.uid || null;

  useEffect(() => {
    if (!session || !sessionUid) return;
    if (!isAdmin) {
      resolveBusinessForUser(session);
    }
  }, [session, sessionUid, isAdmin, resolveBusinessForUser]);

  useEffect(() => {
    if (!sessionUid || !businessId) return;
    if (!isAdmin || impersonatedBusiness) {
      loadBootstrap();
    }
  }, [sessionUid, businessId, isAdmin, impersonatedBusiness, loadBootstrap]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthSubmitting(true);
    try {
      const firebaseAuth = requireAuth();
      const email = loginEmail.trim();
      if (authMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(firebaseAuth, email, loginPassword);
        const displayName = loginName.trim();
        if (displayName) {
          await updateProfile(cred.user, { displayName });
        }
        const newSession = mapFirebaseUserToSession(cred.user);
        setSession(displayName ? { ...newSession, displayName } : newSession);
      } else {
        await signInWithEmailAndPassword(firebaseAuth, email, loginPassword);
      }
      setLoginPassword('');
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthNotice('');
    setAuthSubmitting(true);
    try {
      const firebaseAuth = requireAuth();
      await signInWithPopup(firebaseAuth, googleProvider);
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    setAuthError('');
    setAuthNotice('');
    const email = loginEmail.trim();
    if (!email) {
      setAuthError('Enter your account email first to receive a password reset link.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const firebaseAuth = requireAuth();
      await sendPasswordResetEmail(firebaseAuth, email);
      setAuthNotice(`Password reset email sent to ${email}.`);
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      if (auth) {
        await signOut(auth);
      }
    } catch (err) {
      pushToast(formatFirebaseAuthError(err), 'error');
    } finally {
      setSession(null);
      clearBusiness();
      setImpersonatedBusiness(null);
      setBaseSettings(null);
      setEditingChallan(null);
      setViewingChallan(null);
      setLoadError('');
      setAuthError('');
      setAuthNotice('');
      setAuthMode('signin');
      setActiveView('dashboard');
    }
  };

  const handleLoginAsBusiness = (business: RegisteredBusiness) => {
    if (!baseSettings) {
      setBaseSettings(settings);
    }
    setImpersonatedBusiness(business);
    setActiveBusiness(business);
    setSettings((prev) => ({
      ...prev,
      businessName: business.businessName,
      tagline: business.tagline,
      address: business.address,
      proprietorName: business.proprietorName,
      signatoryTitle: business.signatoryTitle || prev.signatoryTitle,
      logoDataUrl: business.logoDataUrl ?? prev.logoDataUrl,
    }));
    setActiveView('dashboard');
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    setMobileMenuOpen(false);
    pushToast(
      `Logged in as ${business.businessName} (${business.ownerEmail || business.ownerName})`,
      'success'
    );
  };

  const handleExitImpersonation = () => {
    setImpersonatedBusiness(null);
    clearBusiness();
    if (baseSettings) {
      setSettings(baseSettings);
    }
    if (typeof window !== 'undefined' && window.location.pathname !== '/admin') {
      window.history.replaceState(null, '', '/admin');
    }
    setMobileMenuOpen(false);
    pushToast('Returned to Admin Portal.', 'success');
  };

  const navigateTo = (view: NavView, category?: MasterType) => {
    if (view !== 'create') {
      setEditingChallan(null);
    }
    if (category) {
      setMasterCategory(category);
    }
    setActiveView(view);
    setMobileMenuOpen(false);
  };

  const handleCreateNewChallan = () => {
    setEditingChallan(null);
    setActiveView('create');
    setMobileMenuOpen(false);
  };

  const handleEditChallan = (ch: Challan) => {
    setEditingChallan(ch);
    setActiveView('create');
    setMobileMenuOpen(false);
  };

  const handleChallanSaved = async () => {
    // Reload full bootstrap state so stats, challan list, and sequence counter are 100% synced
    await loadBootstrap();
  };

  const handleDeleteChallan = async (id: string) => {
    if (!businessId) throw new Error('Business context is not ready.');
    await api.deleteChallan(businessId, id);
    await loadBootstrap();
  };

  const handleMastersUpdated = (updatedMasters: MastersCollection) => {
    setMasters(updatedMasters);
    setStats((prev) => ({
      ...prev,
      totalCustomers: updatedMasters.customers.filter((c) => c.active !== false).length,
      totalItems: updatedMasters.items.filter((i) => i.active !== false).length,
    }));
  };

  const pageTitle = (() => {
    if (activeView === 'dashboard') return 'Dashboard';
    if (activeView === 'create')
      return editingChallan ? `Edit Challan #${editingChallan.challanNumber}` : 'Create New Challan';
    if (activeView === 'challans') return 'All Challans';
    if (activeView === 'inventory') return 'Inventory';
    if (activeView === 'masters') {
      const match = MASTER_SUB_LINKS.find((m) => m.key === masterCategory);
      return `Masters · ${match?.label || 'Data'}`;
    }
    return 'Settings';
  })();

  if (!isFirebaseConfigured) {
    return (
      <div className="login-page">
        <div className="login-card" style={{ maxWidth: 500 }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
              FIREBASE SETUP REQUIRED
            </div>
            <div
              style={{
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: 28,
                fontWeight: 700,
                color: '#40372f',
                lineHeight: 1.2,
                marginTop: 4,
              }}
            >
              Fabriq Billing
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
              Add your Firebase Web App credentials in <code>.env.local</code> to enable login and
              Cloud Firestore storage.
            </div>
          </div>

          <div className="alert-banner alert-error" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
            <strong>Missing environment variables:</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
              {missingFirebaseEnvKeys.map((key) => (
                <li key={key}>
                  <code>{key}</code>
                </li>
              ))}
            </ul>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            1. Open Firebase Console → Project Settings → Your apps (Web app).
            <br />
            2. Copy the config values into <code>.env.local</code> in the project root.
            <br />
            3. Restart the dev server (<code>npm run dev</code>).
          </div>
        </div>
      </div>
    );
  }

  if (!authReady) {
    return (
      <div className="login-page">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <div
            style={{
              fontFamily: "Georgia, 'Times New Roman', serif",
              fontSize: 30,
              fontWeight: 700,
              color: '#40372f',
              lineHeight: 1.15,
            }}
          >
            Fabriq Billing
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Checking authentication session...
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="login-page">
        <form className="login-card" onSubmit={handleAuthSubmit}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
              WORKSPACE SIGN IN
            </div>
            <div
              style={{
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: 32,
                fontWeight: 700,
                color: '#40372f',
                lineHeight: 1.15,
                marginTop: 4,
              }}
            >
              Fabriq Billing
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
              Digital Challan &amp; Billing System
            </div>
          </div>

          {authError && <div className="alert-banner alert-error">{authError}</div>}
          {authNotice && (
            <div
              className="alert-banner"
              style={{ backgroundColor: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0' }}
            >
              {authNotice}
            </div>
          )}

          {authMode === 'signup' && (
            <div className="field">
              <label className="field-label">Your Name</label>
              <input
                className="input"
                placeholder="e.g. Rajesh Patel"
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                disabled={authSubmitting}
              />
            </div>
          )}

          <div className="field">
            <label className="field-label">Account Email</label>
            <input
              type="email"
              className="input"
              required
              placeholder="operator@fabriqbilling.in"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              disabled={authSubmitting}
            />
          </div>

          <div className="field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="field-label">Password</label>
              {authMode === 'signin' && (
                <button
                  type="button"
                  onClick={handlePasswordReset}
                  disabled={authSubmitting}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-primary)',
                    fontSize: 12,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Forgot password?
                </button>
              )}
            </div>
            <input
              type="password"
              className="input"
              required
              minLength={6}
              placeholder="Enter password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              disabled={authSubmitting}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={authSubmitting}
          >
            {authSubmitting
              ? 'Please wait...'
              : authMode === 'signin'
                ? 'Sign In to Workspace'
                : 'Create Operator Account'}
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={handleGoogleSignIn}
            disabled={authSubmitting}
          >
            Continue with Google
          </button>

          <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
            {authMode === 'signin' ? (
              <>
                Need a new operator account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setAuthError('');
                    setAuthNotice('');
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-primary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Create account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setAuthError('');
                    setAuthNotice('');
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-primary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    );
  }

  if (!isAdmin && businessLoading && !businessId) {
    return (
      <div className="login-page">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <div
            style={{
              fontFamily: "Georgia, 'Times New Roman', serif",
              fontSize: 30,
              fontWeight: 700,
              color: '#40372f',
              lineHeight: 1.15,
            }}
          >
            Fabriq Billing
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Loading your business workspace...
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin && !businessId && (needsBusinessSetup || businessError)) {
    const handleCompleteSetup = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!regBusinessName.trim()) {
        setAuthError('Business Name is required.');
        return;
      }
      setAuthError('');
      setAuthSubmitting(true);
      try {
        await createBusinessForCurrentUser(session, {
          businessName: regBusinessName.trim(),
          tagline: regTagline.trim(),
          address: regBusinessAddress.trim(),
          proprietorName: regProprietorName.trim(),
          signatoryTitle: regSignatoryTitle.trim() || undefined,
          startingNumber: regStartingNumber ? Number(regStartingNumber) : undefined,
          defaultItemRows: regDefaultItemRows ? Number(regDefaultItemRows) : undefined,
        });
        setRegBusinessName('');
        setRegTagline('');
        setRegBusinessAddress('');
        setRegProprietorName('');
        setRegSignatoryTitle('');
        setRegStartingNumber('');
        setRegDefaultItemRows('');
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to save business settings.');
      } finally {
        setAuthSubmitting(false);
      }
    };

    return (
      <div className="login-page">
        <form className="login-card" style={{ maxWidth: 560 }} onSubmit={handleCompleteSetup}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
              INITIAL BUSINESS SETTINGS
            </div>
            <div
              style={{
                fontFamily: "Georgia, 'Times New Roman', serif",
                fontSize: 28,
                fontWeight: 700,
                color: '#40372f',
                lineHeight: 1.15,
                marginTop: 4,
              }}
            >
              Fabriq Billing
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
              Fill in your business &amp; challan settings for {session.email} to continue
            </div>
          </div>

          {(businessError || authError) && (
            <div className="alert-banner alert-error">{authError || businessError}</div>
          )}

          <div className="form-grid-2" style={{ gap: 12 }}>
            <div className="field">
              <label className="field-label">Business Name *</label>
              <input
                className="input"
                required
                placeholder="e.g. Acme Textiles"
                value={regBusinessName}
                onChange={(e) => setRegBusinessName(e.target.value)}
                disabled={authSubmitting}
              />
            </div>

            <div className="field">
              <label className="field-label">Business Tagline</label>
              <input
                className="input"
                placeholder="e.g. Quality Fabrics & Processing"
                value={regTagline}
                onChange={(e) => setRegTagline(e.target.value)}
                disabled={authSubmitting}
              />
            </div>

            <div className="field">
              <label className="field-label">Proprietor / Firm Name</label>
              <input
                className="input"
                placeholder="e.g. Rajesh Patel"
                value={regProprietorName}
                onChange={(e) => setRegProprietorName(e.target.value)}
                disabled={authSubmitting}
              />
            </div>

            <div className="field">
              <label className="field-label">Authorised Signatory Label</label>
              <input
                className="input"
                placeholder="e.g. Authorised Signatory/Prop"
                value={regSignatoryTitle}
                onChange={(e) => setRegSignatoryTitle(e.target.value)}
                disabled={authSubmitting}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label">Business Address</label>
            <input
              className="input"
              placeholder="e.g. 12 Industrial Area, Mumbai 400001"
              value={regBusinessAddress}
              onChange={(e) => setRegBusinessAddress(e.target.value)}
              disabled={authSubmitting}
            />
          </div>

          <div className="form-grid-2" style={{ gap: 12 }}>
            <div className="field">
              <label className="field-label">Starting Challan Number</label>
              <input
                type="number"
                min="1"
                className="input mono"
                placeholder="e.g. 1001"
                value={regStartingNumber}
                onChange={(e) => setRegStartingNumber(e.target.value)}
                disabled={authSubmitting}
              />
            </div>

            <div className="field">
              <label className="field-label">Default Item Rows</label>
              <input
                type="number"
                min="5"
                max="50"
                className="input tabular-nums"
                placeholder="e.g. 15"
                value={regDefaultItemRows}
                onChange={(e) => setRegDefaultItemRows(e.target.value)}
                disabled={authSubmitting}
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={authSubmitting}
          >
            {authSubmitting ? 'Saving Settings...' : 'Save Settings & Continue'}
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ width: '100%' }}
            onClick={handleLogout}
            disabled={authSubmitting}
          >
            Sign Out
          </button>
        </form>
      </div>
    );
  }

  if (isAdmin && !impersonatedBusiness) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-canvas)', display: 'flex', flexDirection: 'column' }}>
        <header
          className="soham-topbar"
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 20,
            padding: '12px 24px',
            borderBottom: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <div className="topbar-left" style={{ gap: 12 }}>
            <div className="sidebar-logo-fallback" style={{ width: 34, height: 34, fontSize: 15 }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 className="topbar-title">Fabriq Billing · Admin Portal</h2>
              <div className="topbar-meta">
                <span>Platform Administration</span>
                <span>·</span>
                <span>{session.email}</span>
              </div>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLogout}
              title="Log out"
            >
              <LogOut size={14} />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <main className="soham-main" style={{ maxWidth: 1280, width: '100%', margin: '0 auto' }}>
          <AdminPage
            onLoginAsBusiness={handleLoginAsBusiness}
            onToast={pushToast}
          />
        </main>

        {toasts.length > 0 && (
          <div className="toast-container">
            {toasts.map((t) => (
              <div key={t.id} className={`toast-item toast-${t.type}`}>
                <span>{t.message}</span>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#ffffff',
                    display: 'inline-flex',
                    padding: 2,
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${mobileMenuOpen ? 'open' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
      />

      {/* Left Sidebar */}
      <aside className={`soham-sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          {settings.logoDataUrl ? (
            <img src={settings.logoDataUrl} alt="Logo" className="sidebar-logo-thumb" />
          ) : (
            <div className="sidebar-logo-fallback">
              {(settings.businessName || 'F').charAt(0).toUpperCase()}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <h1 className="sidebar-brand-title">{settings.businessName || 'Fabriq Billing'}</h1>
            <p className="sidebar-brand-sub">{settings.proprietorName || 'Fabriq Billing'}</p>
          </div>
        </div>

        <nav className="sidebar-nav">
          <button
            type="button"
            className={`nav-item-btn ${activeView === 'dashboard' ? 'active' : ''}`}
            onClick={() => navigateTo('dashboard')}
          >
            <span className="nav-item-left">
              <LayoutDashboard size={17} />
              <span>Dashboard</span>
            </span>
          </button>

          <button
            type="button"
            className={`nav-item-btn ${activeView === 'create' ? 'active' : ''}`}
            onClick={handleCreateNewChallan}
          >
            <span className="nav-item-left">
              <FilePlus2 size={17} />
              <span>Create New Challan</span>
            </span>
          </button>

          <button
            type="button"
            className={`nav-item-btn ${activeView === 'challans' ? 'active' : ''}`}
            onClick={() => navigateTo('challans')}
          >
            <span className="nav-item-left">
              <FileText size={17} />
              <span>All Challans</span>
            </span>
            <span className="nav-count">{challans.length}</span>
          </button>

          <button
            type="button"
            className={`nav-item-btn ${activeView === 'inventory' ? 'active' : ''}`}
            onClick={() => navigateTo('inventory')}
          >
            <span className="nav-item-left">
              <Package size={17} />
              <span>Inventory</span>
            </span>
            <span className="nav-count">{masters.items.length}</span>
          </button>

          <div>
            <button
              type="button"
              className={`nav-item-btn ${activeView === 'masters' ? 'active' : ''}`}
              onClick={() => {
                setMastersOpen((prev) => !prev);
                if (activeView !== 'masters') {
                  navigateTo('masters', masterCategory);
                }
              }}
            >
              <span className="nav-item-left">
                <Database size={17} />
                <span>Masters</span>
              </span>
              {mastersOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>

            {mastersOpen && (
              <div className="nav-sublist">
                {MASTER_SUB_LINKS.map((sub) => (
                  <button
                    key={sub.key}
                    type="button"
                    className={`nav-sub-btn ${
                      activeView === 'masters' && masterCategory === sub.key ? 'active' : ''
                    }`}
                    onClick={() => navigateTo('masters', sub.key)}
                  >
                    <span>{sub.label}</span>
                    <span className="nav-count">{masters[sub.key].length}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className={`nav-item-btn ${activeView === 'settings' ? 'active' : ''}`}
            onClick={() => navigateTo('settings')}
          >
            <span className="nav-item-left">
              <Settings size={17} />
              <span>Settings</span>
            </span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="session-box">
            <div style={{ minWidth: 0 }}>
              <div className="session-user-name">
                {impersonatedBusiness ? impersonatedBusiness.businessName : session.displayName}
              </div>
              <div className="session-user-email">
                {impersonatedBusiness
                  ? impersonatedBusiness.ownerEmail || impersonatedBusiness.ownerName
                  : session.email}
              </div>
            </div>
            <button
              type="button"
              className="btn-sidebar-logout"
              onClick={handleLogout}
              title="Log out"
            >
              <LogOut size={13} />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="soham-workspace">
        <header className="soham-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>
            <div>
              <h2 className="topbar-title">{pageTitle}</h2>
              <div className="topbar-meta">
                <span>Next Challan: #{sequence.nextAvailableNumber}</span>
                <span>·</span>
                <span>{settings.address}</span>
              </div>
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadBootstrap}
              disabled={loading}
              title="Refresh data"
            >
              <RefreshCw size={14} />
              <span>Refresh</span>
            </button>
            {activeView !== 'create' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleCreateNewChallan}
              >
                <FilePlus2 size={14} />
                <span>Create New Challan</span>
              </button>
            )}
          </div>
        </header>

        {impersonatedBusiness && (
          <div
            style={{
              backgroundColor: '#fef3c7',
              borderBottom: '1px solid #f59e0b',
              color: '#78350f',
              padding: '8px 24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              fontSize: 13,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>Customer Session Active:</strong> Logged in as{' '}
              <strong>{impersonatedBusiness.businessName}</strong>
              {impersonatedBusiness.ownerEmail ? ` (${impersonatedBusiness.ownerEmail})` : ''}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleExitImpersonation}
            >
              Exit to Admin Portal
            </button>
          </div>
        )}

        <main className="soham-main">
          {loadError && (
            <div className="alert-banner alert-error">
              <span>{loadError}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={loadBootstrap}>
                Retry
              </button>
            </div>
          )}

          {loading && challans.length === 0 ? (
            <div className="panel">
              <div className="empty-state">
                <p className="empty-state-title">Loading Fabriq Billing workspace...</p>
              </div>
            </div>
          ) : (
            <>
              {activeView === 'dashboard' && (
                <DashboardPage
                  stats={stats}
                  challans={challans}
                  settings={settings}
                  onCreateNew={handleCreateNewChallan}
                  onViewChallan={(ch) => setViewingChallan(ch)}
                  onEditChallan={handleEditChallan}
                  onToast={pushToast}
                />
              )}

              {activeView === 'create' && (
                <ChallanFormPage
                  settings={settings}
                  sequence={sequence}
                  masters={masters}
                  editingChallan={editingChallan}
                  userEmail={session.email}
                  onMastersUpdated={handleMastersUpdated}
                  onChallanSaved={handleChallanSaved}
                  onCancelEdit={() => {
                    setEditingChallan(null);
                    setActiveView('challans');
                  }}
                  onToast={pushToast}
                />
              )}

              {activeView === 'challans' && (
                <AllChallansPage
                  challans={challans}
                  masters={masters}
                  settings={settings}
                  onCreateNew={handleCreateNewChallan}
                  onViewChallan={(ch) => setViewingChallan(ch)}
                  onEditChallan={handleEditChallan}
                  onDeleteChallan={handleDeleteChallan}
                  onToast={pushToast}
                />
              )}

              {activeView === 'inventory' && (
                <InventoryPage
                  masters={masters}
                  onMastersUpdated={handleMastersUpdated}
                  onToast={pushToast}
                />
              )}

              {activeView === 'masters' && (
                <MastersPage
                  activeCategory={masterCategory}
                  masters={masters}
                  onSelectCategory={(cat) => setMasterCategory(cat)}
                  onMastersUpdated={handleMastersUpdated}
                  onToast={pushToast}
                />
              )}

              {activeView === 'settings' && (
                <SettingsPage
                  settings={settings}
                  sequence={sequence}
                  onUpdated={(nextSettings, nextSeq) => {
                    setSettings(nextSettings);
                    setSequence(nextSeq);
                    if (!isAdmin && !impersonatedBusiness && businessId) {
                      setBaseSettings(nextSettings);
                      api.syncBusinessUsage(businessId, nextSettings, stats).catch(() => {});
                    }
                  }}
                  onToast={pushToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* View Historical Challan Modal */}
      <ChallanPreviewModal
        isOpen={viewingChallan !== null}
        data={viewingChallan ? challanToExportInput(viewingChallan, settings) : null}
        onClose={() => setViewingChallan(null)}
        onToast={pushToast}
      />

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="toast-container">
          {toasts.map((t) => (
            <div key={t.id} className={`toast-item toast-${t.type}`}>
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#ffffff',
                  display: 'inline-flex',
                  padding: 2,
                }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
