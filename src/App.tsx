import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  FolderOpen,
  MessageSquare,
  FolderKanban,
  Settings,
  UserCircle2,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import {
  ApiError,
  createItemApi,
  deleteItemApi,
  fetchCurrentSession,
  fetchDiagnostics,
  fetchSyncState,
  interpretApiError,
  logoutAccount,
  updateItemApi,
  uploadFileProxy,
} from './lib/api';
import type {
  AppAlert,
  AppItem,
  AppUser,
  ConnectionDiagnostics,
  SyncStatus,
  SystemSettings,
  ToastMessage,
  WorkspaceView,
} from './types';
import { Avatar } from './components/Avatar';
import { AlertBanner } from './components/AlertBanner';
import { ToastContainer } from './components/ToastContainer';
import { AuthScreen } from './components/AuthScreen';
import { HomeUsersView } from './components/HomeUsersView';
import { FilesHubView } from './components/FilesHubView';
import { PlaceholderView } from './components/PlaceholderView';
import { SettingsModulesView } from './components/SettingsModulesView';
import { ItemModal, type ItemFormPayload } from './components/ItemModal';
import { ItemDetailModal } from './components/ItemDetailModal';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';

const NAV_TABS: Array<{ id: WorkspaceView; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'files', label: 'Files', icon: FolderOpen },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'project', label: 'Project', icon: FolderKanban },
  { id: 'setting', label: 'Setting', icon: Settings },
];

const SYNC_INTERVAL_MS = 3000;

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceView>('home');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const [users, setUsers] = useState<AppUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);

  const [items, setItems] = useState<AppItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [flashedIds, setFlashedIds] = useState<Set<string>>(new Set());

  const [settings, setSettings] = useState<SystemSettings>({
    id: 1,
    allow_login: true,
    allow_register: true,
  });

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('connecting');
  const [diagnostics, setDiagnostics] = useState<ConnectionDiagnostics | null>(null);
  const [checkingDiagnostics, setCheckingDiagnostics] = useState(false);

  const [alert, setAlert] = useState<AppAlert | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Upload / Edit / Detail / Delete state
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [uploadStep, setUploadStep] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<AppItem | null>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [detailItem, setDetailItem] = useState<AppItem | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<AppItem | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const accountMenuRef = useRef<HTMLDivElement>(null);
  const flashTimersRef = useRef<Map<string, number>>(new Map());
  const prevItemIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedSyncOnceRef = useRef(false);

  // Dark default theme
  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  // Close account dropdown on outside click or Escape
  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [accountMenuOpen]);

  const addToast = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const triggerFlash = useCallback((id: string) => {
    setFlashedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    const prevTimer = flashTimersRef.current.get(id);
    if (prevTimer) window.clearTimeout(prevTimer);
    const timer = window.setTimeout(() => {
      setFlashedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      flashTimersRef.current.delete(id);
    }, 1500);
    flashTimersRef.current.set(id, timer);
  }, []);

  useEffect(() => {
    return () => {
      flashTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      flashTimersRef.current.clear();
    };
  }, []);

  const forceLogout = useCallback((notice: string) => {
    setCurrentUser(null);
    setUsers([]);
    setItems([]);
    setDetailItem(null);
    setEditingItem(null);
    setEditModalOpen(false);
    setDeletingTarget(null);
    setAccountMenuOpen(false);
    setAuthNotice(notice);
    hasLoadedSyncOnceRef.current = false;
    prevItemIdsRef.current = new Set();
  }, []);

  // Check existing HttpOnly session cookie on page load
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const session = await fetchCurrentSession();
        if (!active) return;
        setCurrentUser(session.user);
        setSettings(session.settings);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.code === 'BLOCKED') {
          setAuthNotice('Your account has been blocked by the Admin');
        }
        setCurrentUser(null);
      } finally {
        if (active) setAuthChecking(false);
      }
    }
    void restore();
    return () => {
      active = false;
    };
  }, []);

  const runSync = useCallback(
    async (isInitial = false) => {
      if (isInitial) {
        setUsersLoading(true);
        setItemsLoading(true);
      }
      try {
        const data = await fetchSyncState();
        setCurrentUser(data.currentUser);
        setUsers(data.users);
        setSettings(data.settings);

        // Highlight newly arrived items after initial sync
        if (hasLoadedSyncOnceRef.current) {
          for (const item of data.items) {
            if (!prevItemIdsRef.current.has(item.id)) {
              triggerFlash(item.id);
            }
          }
        }
        prevItemIdsRef.current = new Set(data.items.map((i) => i.id));
        hasLoadedSyncOnceRef.current = true;

        setItems(data.items);
        setDetailItem((prev) =>
          prev ? data.items.find((row) => row.id === prev.id) ?? null : null
        );
        setSyncStatus('connected');
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.code === 'BLOCKED') {
            forceLogout('Your account has been blocked by the Admin');
            return;
          }
          if (err.code === 'USER_REMOVED') {
            forceLogout('Your account has been removed by the Admin');
            return;
          }
          if (err.code === 'UNAUTHENTICATED') {
            forceLogout('Your session expired. Please sign in again.');
            return;
          }
        }
        setSyncStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error'
        );
        if (isInitial) {
          setAlert(interpretApiError(err, 'Syncing workspace'));
        }
      } finally {
        if (isInitial) {
          setUsersLoading(false);
          setItemsLoading(false);
        }
      }
    },
    [forceLogout, triggerFlash]
  );

  // Live polling sync while signed in (immediately catches Admin blocks, removals, new users & files)
  useEffect(() => {
    if (!currentUser?.id) return;

    setSyncStatus('connecting');
    void runSync(true);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runSync(false);
      }
    }, SYNC_INTERVAL_MS);

    const handleFocus = () => void runSync(false);
    const handleOnline = () => {
      setSyncStatus('connecting');
      void runSync(false);
    };
    const handleOffline = () => setSyncStatus('offline');

    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [currentUser?.id, runSync]);

  const handleRunDiagnostics = useCallback(async () => {
    setCheckingDiagnostics(true);
    try {
      const res = await fetchDiagnostics();
      setDiagnostics(res);
    } catch (err) {
      setAlert(interpretApiError(err, 'Running diagnostics'));
    } finally {
      setCheckingDiagnostics(false);
    }
  }, []);

  const onlineUserIds = useMemo(() => {
    const ids = new Set<string>();
    for (const u of users) {
      if (u.is_online && !u.is_blocked) ids.add(u.id);
    }
    if (currentUser && !currentUser.is_blocked) ids.add(currentUser.id);
    return ids;
  }, [users, currentUser]);

  const handleAuthenticated = useCallback(
    (user: AppUser, isNewRegistration: boolean) => {
      setAuthNotice(null);
      setAlert(null);
      setCurrentUser(user);
      setActiveTab('home');
      addToast(
        'success',
        isNewRegistration
          ? user.is_admin
            ? `Welcome, ${user.username}! You are registered as Admin.`
            : `Welcome, ${user.username}! Account registered.`
          : `Signed in as ${user.username}.`
      );
    },
    [addToast]
  );

  const handleLogout = useCallback(async () => {
    setAccountMenuOpen(false);
    try {
      await logoutAccount();
    } catch {
      // Clear local UI state regardless
    }
    setCurrentUser(null);
    setUsers([]);
    setItems([]);
    setDetailItem(null);
    setAlert(null);
    setAuthNotice(null);
    hasLoadedSyncOnceRef.current = false;
    prevItemIdsRef.current = new Set();
  }, []);

  // Create item via backend proxy
  const handleCreateItem = useCallback(
    async (payload: ItemFormPayload): Promise<boolean> => {
      if (!currentUser) return false;
      setUploadSubmitting(true);
      setUploadStep(null);

      try {
        let fileUrl: string | null = null;
        let fileName: string | null = null;

        if (payload.selectedFile) {
          setUploadStep('Uploading file...');
          const uploaded = await uploadFileProxy(payload.selectedFile, 'items');
          fileUrl = uploaded.fileUrl;
          fileName = uploaded.fileName;
        }

        setUploadStep('Saving item...');
        const created = await createItemApi({
          title: payload.title,
          description: payload.description || null,
          file_url: fileUrl,
          file_name: fileName,
        });

        setItems((prev) =>
          prev.some((r) => r.id === created.id) ? prev : [created, ...prev]
        );
        prevItemIdsRef.current.add(created.id);
        triggerFlash(created.id);
        addToast('success', 'Uploaded and synced live.');
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'BLOCKED') {
          forceLogout('Your account has been blocked by the Admin');
          return false;
        }
        setAlert(interpretApiError(err, 'Uploading item'));
        return false;
      } finally {
        setUploadSubmitting(false);
        setUploadStep(null);
      }
    },
    [currentUser, triggerFlash, addToast, forceLogout]
  );

  // Edit existing item via backend proxy
  const handleSaveEditItem = useCallback(
    async (payload: ItemFormPayload) => {
      if (!editingItem) return;
      setEditSubmitting(true);
      setUploadStep(null);

      try {
        let nextFileUrl = editingItem.file_url;
        let nextFileName = editingItem.file_name;

        if (payload.selectedFile) {
          setUploadStep('Uploading file...');
          const uploaded = await uploadFileProxy(payload.selectedFile, 'items');
          nextFileUrl = uploaded.fileUrl;
          nextFileName = uploaded.fileName;
        } else if (payload.removeExistingFile) {
          nextFileUrl = null;
          nextFileName = null;
        }

        setUploadStep('Saving...');
        const updated = await updateItemApi(editingItem.id, {
          title: payload.title,
          description: payload.description || null,
          file_url: nextFileUrl,
          file_name: nextFileName,
        });

        setItems((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        setDetailItem((prev) => (prev?.id === updated.id ? updated : prev));
        triggerFlash(updated.id);
        setEditModalOpen(false);
        setEditingItem(null);
        addToast('success', 'Item updated.');
      } catch (err) {
        if (err instanceof ApiError && err.code === 'BLOCKED') {
          forceLogout('Your account has been blocked by the Admin');
          return;
        }
        setAlert(interpretApiError(err, 'Updating item'));
      } finally {
        setEditSubmitting(false);
        setUploadStep(null);
      }
    },
    [editingItem, triggerFlash, addToast, forceLogout]
  );

  // Delete item via backend proxy
  const handleConfirmDelete = useCallback(
    async (item: AppItem) => {
      setDeletingBusy(true);
      try {
        await deleteItemApi(item.id);
        setItems((prev) => prev.filter((r) => r.id !== item.id));
        prevItemIdsRef.current.delete(item.id);
        setDetailItem((prev) => (prev?.id === item.id ? null : prev));
        setDeletingTarget(null);
        addToast('success', item.file_url ? 'Item and linked file deleted.' : 'Item deleted.');
      } catch (err) {
        if (err instanceof ApiError && err.code === 'BLOCKED') {
          forceLogout('Your account has been blocked by the Admin');
          return;
        }
        setAlert(interpretApiError(err, 'Deleting item'));
      } finally {
        setDeletingBusy(false);
      }
    },
    [addToast, forceLogout]
  );

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#090c10] text-slate-400 text-sm">
        Loading workspace...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AuthScreen
          externalNotice={authNotice}
          onClearExternalNotice={() => setAuthNotice(null)}
          onAuthenticated={handleAuthenticated}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const authorForDetail = detailItem
    ? users.find(
        (u) =>
          detailItem.created_by &&
          u.username.toLowerCase() === detailItem.created_by.toLowerCase()
      ) ?? null
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#090c10] text-slate-100">
      {/* Persistent Top Header Bar */}
      <header className="sticky top-0 z-30 h-16 bg-[#0d121a]/95 backdrop-blur-md border-b border-slate-800/90">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          {/* Top Left: Logged-in User Avatar + Name (+ subtle Admin label) */}
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-3 min-w-0 text-left group"
          >
            <Avatar name={currentUser.username} src={currentUser.avatar_url} size="sm" />
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-sm sm:text-base font-semibold text-slate-100 group-hover:text-emerald-400 transition-colors truncate">
                {currentUser.username}
              </span>
              {currentUser.is_admin && (
                <span className="hidden sm:inline text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                  Admin
                </span>
              )}
            </div>
          </button>

          {/* Top Right: Live Online Count + Account Dropdown */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              title="View online team members"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-xs font-medium text-emerald-400 hover:bg-emerald-500/15 transition-colors whitespace-nowrap shrink-0 tabular-nums"
            >
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span>{onlineUserIds.size} Online</span>
            </button>

            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-label="Account menu"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0"
              >
                <UserCircle2 className="w-5 h-5" aria-hidden="true" />
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-52 rounded-xl border border-slate-800 bg-[#11161f] shadow-2xl shadow-black/50 py-1.5 z-50 animate-fade-in"
                >
                  <div className="px-3.5 py-2 border-b border-slate-800/80 mb-1">
                    <p className="text-xs font-semibold text-slate-100 truncate">
                      {currentUser.username}
                    </p>
                    <p className="text-[11px] text-emerald-400 mt-0.5">
                      {currentUser.is_admin ? 'Admin · Active' : 'Active now'}
                    </p>
                  </div>

                  {currentUser.is_admin && (
                    <button
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setActiveTab('setting');
                        window.setTimeout(() => {
                          document
                            .getElementById('admin-control')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 60);
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-emerald-400 hover:bg-slate-800/80 transition-colors"
                    >
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                      Admin Control
                    </button>
                  )}

                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setActiveTab('setting');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800/80 transition-colors"
                  >
                    <Settings className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    Settings
                  </button>

                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => void handleLogout()}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-red-400 hover:bg-red-950/40 transition-colors"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    Log Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Horizontal Scrollable 5-Tab Navigation Bar */}
      <nav
        aria-label="Primary sections"
        className="sticky top-16 z-20 bg-[#0d121a]/90 backdrop-blur-md border-b border-slate-800/90"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1 sm:gap-2 whitespace-nowrap min-w-max">
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative inline-flex items-center gap-2 px-4 py-3.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    isActive
                      ? 'border-emerald-500 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`}
                    aria-hidden="true"
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {alert && (
          <AlertBanner
            alert={alert}
            onDismiss={() => setAlert(null)}
            onRetry={() => {
              setAlert(null);
              void runSync(false);
            }}
            onOpenSettings={() => setActiveTab('setting')}
          />
        )}

        {activeTab === 'home' && (
          <HomeUsersView
            users={users}
            onlineUserIds={onlineUserIds}
            currentUserId={currentUser.id}
            loading={usersLoading}
          />
        )}

        {activeTab === 'files' && (
          <FilesHubView
            items={items}
            users={users}
            loading={itemsLoading}
            flashedIds={flashedIds}
            activeUsername={currentUser.username}
            submitting={uploadSubmitting}
            uploadStep={uploadStep}
            onCreateItem={handleCreateItem}
            onSelectItem={(item) => setDetailItem(item)}
            onEditItem={(item) => {
              setEditingItem(item);
              setEditModalOpen(true);
            }}
            onDeleteItem={(item) => setDeletingTarget(item)}
          />
        )}

        {activeTab === 'chat' && <PlaceholderView type="chat" />}

        {activeTab === 'project' && <PlaceholderView type="project" />}

        {activeTab === 'setting' && (
          <SettingsModulesView
            currentUser={currentUser}
            users={users}
            settings={settings}
            diagnostics={diagnostics}
            checkingDiagnostics={checkingDiagnostics}
            syncStatus={syncStatus}
            onRunDiagnostics={handleRunDiagnostics}
            onUsersChange={setUsers}
            onSettingsChange={setSettings}
            onAlert={(nextAlert) => setAlert(nextAlert)}
            onToast={addToast}
          />
        )}
      </main>

      <ItemModal
        open={editModalOpen}
        mode="edit"
        initialItem={editingItem}
        submitting={editSubmitting}
        uploadStep={uploadStep}
        activeUsername={currentUser.username}
        onClose={() => {
          if (!editSubmitting) {
            setEditModalOpen(false);
            setEditingItem(null);
          }
        }}
        onSubmit={handleSaveEditItem}
      />

      <ItemDetailModal
        item={detailItem}
        author={authorForDetail}
        onClose={() => setDetailItem(null)}
        onEdit={(item) => {
          setEditingItem(item);
          setEditModalOpen(true);
        }}
        onDelete={(item) => setDeletingTarget(item)}
      />

      <DeleteConfirmModal
        item={deletingTarget}
        deleting={deletingBusy}
        onCancel={() => !deletingBusy && setDeletingTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
