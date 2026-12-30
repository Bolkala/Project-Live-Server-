import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  FolderOpen,
  MessageSquare,
  FolderKanban,
  Settings,
  UserCircle2,
  LogOut,
} from 'lucide-react';
import {
  deleteFileFromBucket,
  interpretSupabaseError,
  runConnectionDiagnostics,
  setUserOnlineStatus,
  supabase,
  uploadFileToBucket,
} from './lib/supabase';
import type {
  AppAlert,
  AppItem,
  AppUser,
  ConnectionDiagnostics,
  RealtimeStatus,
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

const SESSION_USER_KEY = 'pls_session_user';

const NAV_TABS: Array<{ id: WorkspaceView; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'files', label: 'Files', icon: FolderOpen },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'project', label: 'Project', icon: FolderKanban },
  { id: 'setting', label: 'Setting', icon: Settings },
];

function readSessionUser(): AppUser | null {
  try {
    const raw = localStorage.getItem(SESSION_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppUser>;
    if (!parsed?.id || !parsed?.username) return null;
    return {
      id: parsed.id,
      username: parsed.username,
      avatar_url: parsed.avatar_url ?? null,
      theme_preference: 'dark',
      is_online: true,
      created_at: parsed.created_at ?? null,
    };
  } catch {
    return null;
  }
}

function saveSessionUser(user: AppUser): void {
  try {
    const safeCopy: AppUser = {
      id: user.id,
      username: user.username,
      avatar_url: user.avatar_url ?? null,
      theme_preference: user.theme_preference ?? 'dark',
      is_online: true,
      created_at: user.created_at ?? null,
    };
    localStorage.setItem(SESSION_USER_KEY, JSON.stringify(safeCopy));
  } catch {
    // Ignore storage errors
  }
}

function clearSessionUser(): void {
  try {
    localStorage.removeItem(SESSION_USER_KEY);
  } catch {
    // Ignore storage errors
  }
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => readSessionUser());
  const [activeTab, setActiveTab] = useState<WorkspaceView>('home');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const [users, setUsers] = useState<AppUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [presenceUserIds, setPresenceUserIds] = useState<Set<string>>(new Set());

  const [items, setItems] = useState<AppItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [flashedIds, setFlashedIds] = useState<Set<string>>(new Set());

  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');
  const [diagnostics, setDiagnostics] = useState<ConnectionDiagnostics | null>(null);
  const [checkingDiagnostics, setCheckingDiagnostics] = useState(false);

  const [alert, setAlert] = useState<AppAlert | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Upload / Edit / Detail / Delete state for Files tab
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
  const currentUserIdRef = useRef<string | null>(currentUser?.id ?? null);

  useEffect(() => {
    currentUserIdRef.current = currentUser?.id ?? null;
  }, [currentUser?.id]);

  // Enforce Dark Mode as default across entire app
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
    const existingTimer = flashTimersRef.current.get(id);
    if (existingTimer) window.clearTimeout(existingTimer);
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

  const fetchUsers = useCallback(async (isInitial = false) => {
    if (isInitial) setUsersLoading(true);
    try {
      const { data, error } = await supabase
        .from('app_users')
        .select('id, username, avatar_url, theme_preference, is_online, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        setAlert(interpretSupabaseError(error, 'Loading users'));
        return;
      }

      const rows = (data ?? []) as AppUser[];
      setUsers(rows);

      // Sync current session profile if still present in DB
      const uid = currentUserIdRef.current;
      if (uid) {
        const found = rows.find((u) => u.id === uid);
        if (found) {
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  username: found.username,
                  avatar_url: found.avatar_url,
                  created_at: found.created_at ?? prev.created_at,
                }
              : prev
          );
          saveSessionUser({ ...found, is_online: true });
        }
      }
    } catch (err) {
      setAlert(interpretSupabaseError(err, 'Loading users'));
    } finally {
      if (isInitial) setUsersLoading(false);
    }
  }, []);

  const fetchItems = useCallback(async (isInitial = false) => {
    if (isInitial) setItemsLoading(true);
    try {
      const { data, error } = await supabase
        .from('app_items')
        .select('id, title, description, file_url, file_name, created_by, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        setAlert(interpretSupabaseError(error, 'Loading files'));
        return;
      }
      setItems((data ?? []) as AppItem[]);
    } catch (err) {
      setAlert(interpretSupabaseError(err, 'Loading files'));
    } finally {
      if (isInitial) setItemsLoading(false);
    }
  }, []);

  const handleRunDiagnostics = useCallback(async () => {
    setCheckingDiagnostics(true);
    try {
      const res = await runConnectionDiagnostics();
      setDiagnostics(res);
    } finally {
      setCheckingDiagnostics(false);
    }
  }, []);

  // Load live data & subscribe to Realtime postgres_changes + Presence when authenticated
  useEffect(() => {
    if (!currentUser) return;

    const uid = currentUser.id;
    void setUserOnlineStatus(uid, true);
    void fetchUsers(true);
    void fetchItems(true);

    setRealtimeStatus('connecting');

    const syncChannel = supabase
      .channel('pls-workspace-realtime', {
        config: {
          presence: { key: uid },
        },
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_users' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as Partial<AppUser>;
            if (!incoming?.id || !incoming?.username) return;
            const safeUser: AppUser = {
              id: incoming.id,
              username: incoming.username,
              avatar_url: incoming.avatar_url ?? null,
              theme_preference: incoming.theme_preference ?? 'dark',
              is_online: Boolean(incoming.is_online),
              created_at: incoming.created_at ?? null,
            };
            setUsers((prev) =>
              prev.some((u) => u.id === safeUser.id)
                ? prev.map((u) => (u.id === safeUser.id ? safeUser : u))
                : [safeUser, ...prev]
            );
          } else if (payload.eventType === 'UPDATE') {
            const incoming = payload.new as Partial<AppUser>;
            if (!incoming?.id || !incoming?.username) return;
            const safeUser: AppUser = {
              id: incoming.id,
              username: incoming.username,
              avatar_url: incoming.avatar_url ?? null,
              theme_preference: incoming.theme_preference ?? 'dark',
              is_online: Boolean(incoming.is_online),
              created_at: incoming.created_at ?? null,
            };
            setUsers((prev) => {
              if (!prev.some((u) => u.id === safeUser.id)) return [safeUser, ...prev];
              return prev.map((u) => (u.id === safeUser.id ? safeUser : u));
            });
          } else if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Partial<AppUser>;
            if (!oldRow?.id) return;
            setUsers((prev) => prev.filter((u) => u.id !== oldRow.id));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_items' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as AppItem;
            if (!incoming?.id) return;
            setItems((prev) => {
              if (prev.some((r) => r.id === incoming.id)) {
                return prev.map((r) => (r.id === incoming.id ? incoming : r));
              }
              return [incoming, ...prev].sort(
                (a, b) =>
                  (new Date(b.created_at).getTime() || 0) -
                  (new Date(a.created_at).getTime() || 0)
              );
            });
            triggerFlash(incoming.id);
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as AppItem;
            if (!updated?.id) return;
            setItems((prev) => {
              if (!prev.some((r) => r.id === updated.id)) return [updated, ...prev];
              return prev.map((r) => (r.id === updated.id ? updated : r));
            });
            setDetailItem((prev) => (prev?.id === updated.id ? updated : prev));
            triggerFlash(updated.id);
          } else if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Partial<AppItem>;
            if (!oldRow?.id) return;
            setItems((prev) => prev.filter((r) => r.id !== oldRow.id));
            setDetailItem((prev) => (prev?.id === oldRow.id ? null : prev));
          }
        }
      )
      .on('presence', { event: 'sync' }, () => {
        const state = syncChannel.presenceState();
        const ids = new Set<string>(Object.keys(state));
        setPresenceUserIds(ids);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('connected');
          await syncChannel.track({
            user_id: uid,
            username: currentUser.username,
            online_at: new Date().toISOString(),
          });
        } else if (status === 'TIMED_OUT') {
          setRealtimeStatus('reconnecting');
        } else if (status === 'CHANNEL_ERROR') {
          setRealtimeStatus('error');
        } else if (status === 'CLOSED') {
          setRealtimeStatus(
            typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting'
          );
        }
      });

    return () => {
      void supabase.removeChannel(syncChannel);
    };
  }, [currentUser?.id, currentUser?.username, fetchUsers, fetchItems, triggerFlash]);

  // Exact live online count merging DB is_online=true and active Realtime Presence keys
  const onlineCount = useMemo(() => {
    const ids = new Set<string>();
    for (const u of users) {
      if (u.is_online) ids.add(u.id);
    }
    presenceUserIds.forEach((id) => ids.add(id));
    if (currentUser?.id) ids.add(currentUser.id);
    return ids.size;
  }, [users, presenceUserIds, currentUser?.id]);

  const handleAuthenticated = useCallback(
    (user: AppUser, isNewRegistration: boolean) => {
      saveSessionUser(user);
      setCurrentUser(user);
      setActiveTab('home');
      setAlert(null);
      addToast(
        'success',
        isNewRegistration
          ? `Welcome, ${user.username}! Account registered.`
          : `Signed in as ${user.username}.`
      );
    },
    [addToast]
  );

  const handleLogout = useCallback(async () => {
    setAccountMenuOpen(false);
    const uid = currentUser?.id;
    clearSessionUser();
    setCurrentUser(null);
    setPresenceUserIds(new Set());
    setAlert(null);
    if (uid) {
      await setUserOnlineStatus(uid, false);
    }
  }, [currentUser?.id]);

  // Create item (inline form on Files tab)
  const handleCreateItem = useCallback(
    async (payload: ItemFormPayload): Promise<boolean> => {
      if (!currentUser) return false;
      setUploadSubmitting(true);
      setUploadStep(null);
      let uploadedUrl: string | null = null;

      try {
        let fileUrl: string | null = null;
        let fileName: string | null = null;

        if (payload.selectedFile) {
          setUploadStep('Uploading file...');
          const uploaded = await uploadFileToBucket(payload.selectedFile, 'items');
          uploadedUrl = uploaded.publicUrl;
          fileUrl = uploaded.publicUrl;
          fileName = uploaded.fileName;
        }

        setUploadStep('Saving item...');
        const { data, error } = await supabase
          .from('app_items')
          .insert({
            title: payload.title,
            description: payload.description || null,
            file_url: fileUrl,
            file_name: fileName,
            created_by: currentUser.username,
          })
          .select('id, title, description, file_url, file_name, created_by, created_at')
          .single();

        if (error) {
          if (uploadedUrl) await deleteFileFromBucket(uploadedUrl);
          throw error;
        }

        if (data) {
          const created = data as AppItem;
          setItems((prev) =>
            prev.some((r) => r.id === created.id) ? prev : [created, ...prev]
          );
          triggerFlash(created.id);
        }
        addToast('success', 'Uploaded and synced live.');
        return true;
      } catch (err) {
        setAlert(interpretSupabaseError(err, 'Uploading item'));
        return false;
      } finally {
        setUploadSubmitting(false);
        setUploadStep(null);
      }
    },
    [currentUser, triggerFlash, addToast]
  );

  // Edit existing item via ItemModal
  const handleSaveEditItem = useCallback(
    async (payload: ItemFormPayload) => {
      if (!editingItem) return;
      setEditSubmitting(true);
      setUploadStep(null);
      let uploadedUrl: string | null = null;

      try {
        let nextFileUrl = editingItem.file_url;
        let nextFileName = editingItem.file_name;

        if (payload.selectedFile) {
          setUploadStep('Uploading file...');
          const uploaded = await uploadFileToBucket(payload.selectedFile, 'items');
          uploadedUrl = uploaded.publicUrl;
          nextFileUrl = uploaded.publicUrl;
          nextFileName = uploaded.fileName;
        } else if (payload.removeExistingFile) {
          nextFileUrl = null;
          nextFileName = null;
        }

        setUploadStep('Saving...');
        const oldUrl = editingItem.file_url;
        const { data, error } = await supabase
          .from('app_items')
          .update({
            title: payload.title,
            description: payload.description || null,
            file_url: nextFileUrl,
            file_name: nextFileName,
          })
          .eq('id', editingItem.id)
          .select('id, title, description, file_url, file_name, created_by, created_at')
          .single();

        if (error) {
          if (uploadedUrl) await deleteFileFromBucket(uploadedUrl);
          throw error;
        }

        if (oldUrl && oldUrl !== nextFileUrl) {
          await deleteFileFromBucket(oldUrl);
        }

        if (data) {
          const updated = data as AppItem;
          setItems((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          setDetailItem((prev) => (prev?.id === updated.id ? updated : prev));
          triggerFlash(updated.id);
        }

        setEditModalOpen(false);
        setEditingItem(null);
        addToast('success', 'Item updated.');
      } catch (err) {
        setAlert(interpretSupabaseError(err, 'Updating item'));
      } finally {
        setEditSubmitting(false);
        setUploadStep(null);
      }
    },
    [editingItem, triggerFlash, addToast]
  );

  // Delete item + corresponding file in `app-files`
  const handleConfirmDelete = useCallback(
    async (item: AppItem) => {
      setDeletingBusy(true);
      try {
        const { error } = await supabase.from('app_items').delete().eq('id', item.id);
        if (error) throw error;

        setItems((prev) => prev.filter((r) => r.id !== item.id));
        setDetailItem((prev) => (prev?.id === item.id ? null : prev));

        if (item.file_url) {
          const storageRes = await deleteFileFromBucket(item.file_url);
          if (storageRes.error) {
            addToast(
              'error',
              `Item deleted, but file cleanup failed: ${storageRes.error.message}`
            );
          } else {
            addToast('success', 'Item and linked file deleted.');
          }
        } else {
          addToast('success', 'Item deleted.');
        }

        setDeletingTarget(null);
      } catch (err) {
        setAlert(interpretSupabaseError(err, 'Deleting item'));
      } finally {
        setDeletingBusy(false);
      }
    },
    [addToast]
  );

  if (!currentUser) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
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
          {/* Top Left: Logged-in User Avatar + Name */}
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-3 min-w-0 text-left group"
          >
            <Avatar name={currentUser.username} src={currentUser.avatar_url} size="sm" />
            <span className="font-display text-sm sm:text-base font-semibold text-slate-100 group-hover:text-emerald-400 transition-colors truncate">
              {currentUser.username}
            </span>
          </button>

          {/* Top Right: Live Online Badge + Account Dropdown */}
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
              <span>{onlineCount} Online</span>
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
                  className="absolute right-0 mt-2 w-48 rounded-xl border border-slate-800 bg-[#11161f] shadow-2xl shadow-black/50 py-1.5 z-50 animate-fade-in"
                >
                  <div className="px-3.5 py-2 border-b border-slate-800/80 mb-1">
                    <p className="text-xs font-semibold text-slate-100 truncate">
                      {currentUser.username}
                    </p>
                    <p className="text-[11px] text-emerald-400 mt-0.5">Active now</p>
                  </div>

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

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {alert && (
          <AlertBanner
            alert={alert}
            onDismiss={() => setAlert(null)}
            onRetry={() => {
              setAlert(null);
              void fetchUsers(false);
              void fetchItems(false);
            }}
            onOpenSettings={() => setActiveTab('setting')}
          />
        )}

        {activeTab === 'home' && (
          <HomeUsersView
            users={users}
            onlineUserIds={presenceUserIds}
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
            diagnostics={diagnostics}
            checkingDiagnostics={checkingDiagnostics}
            realtimeStatus={realtimeStatus}
            onRunDiagnostics={handleRunDiagnostics}
          />
        )}
      </main>

      {/* Edit Modal for Files Tab */}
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

      {/* Item / File Preview Modal */}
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

      {/* Delete Confirmation Modal */}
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
