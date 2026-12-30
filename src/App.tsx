import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  FolderOpen,
  Users,
  Settings,
  Plus,
  RefreshCw,
  Menu,
  X,
  Sun,
  Moon,
  Radio,
} from 'lucide-react';
import {
  deleteFileFromBucket,
  interpretSupabaseError,
  runConnectionDiagnostics,
  supabase,
  uploadFileToBucket,
} from './lib/supabase';
import { generateUuid } from './lib/utils';
import type {
  AppAlert,
  AppItem,
  AppUser,
  ConnectionDiagnostics,
  LiveEventMeta,
  RealtimeStatus,
  ThemePreference,
  ToastMessage,
  WorkspaceView,
} from './types';
import { Avatar } from './components/Avatar';
import { ConnectionBadge } from './components/ConnectionBadge';
import { AlertBanner } from './components/AlertBanner';
import { ToastContainer } from './components/ToastContainer';
import { ItemModal, type ItemFormPayload } from './components/ItemModal';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';
import { ItemDetailModal } from './components/ItemDetailModal';
import { LiveFeedView } from './components/LiveFeedView';
import { FilesView } from './components/FilesView';
import { TeamView } from './components/TeamView';
import { SettingsView } from './components/SettingsView';

const STORAGE_ACTIVE_USER_ID_KEY = 'pls_active_user_id';
const STORAGE_LOCAL_PROFILE_KEY = 'pls_local_profile';
const STORAGE_THEME_KEY = 'pls_theme_preference';

function readInitialTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access failures
  }
  return 'light';
}

function readLocalProfile(fallbackTheme: ThemePreference): AppUser {
  try {
    const raw = localStorage.getItem(STORAGE_LOCAL_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppUser>;
      if (parsed.id && parsed.username) {
        return {
          id: parsed.id,
          username: parsed.username,
          avatar_url: parsed.avatar_url ?? null,
          theme_preference:
            parsed.theme_preference === 'dark' || parsed.theme_preference === 'light'
              ? parsed.theme_preference
              : fallbackTheme,
        };
      }
    }
  } catch {
    // Ignore storage errors
  }

  let id = generateUuid();
  try {
    const existingId = localStorage.getItem(STORAGE_ACTIVE_USER_ID_KEY);
    if (existingId) id = existingId;
    else localStorage.setItem(STORAGE_ACTIVE_USER_ID_KEY, id);
  } catch {
    // Ignore storage errors
  }

  return {
    id,
    username: 'Workspace Member',
    avatar_url: null,
    theme_preference: fallbackTheme,
  };
}

function persistLocalProfile(user: AppUser): void {
  try {
    localStorage.setItem(STORAGE_ACTIVE_USER_ID_KEY, user.id);
    localStorage.setItem(STORAGE_LOCAL_PROFILE_KEY, JSON.stringify(user));
    localStorage.setItem(STORAGE_THEME_KEY, user.theme_preference);
  } catch {
    // Ignore storage errors
  }
}

const NAV_ITEMS: Array<{
  id: WorkspaceView;
  label: string;
  title: string;
  subtitle: string;
  icon: typeof Activity;
}> = [
  {
    id: 'feed',
    label: 'Live Feed',
    title: 'Live Feed',
    subtitle: 'Real-time records synced from public.app_items',
    icon: Activity,
  },
  {
    id: 'files',
    label: 'Files',
    title: 'Files',
    subtitle: 'Shared attachments stored in the app-files bucket',
    icon: FolderOpen,
  },
  {
    id: 'team',
    label: 'Team',
    title: 'Team',
    subtitle: 'Profiles synced with public.app_users',
    icon: Users,
  },
  {
    id: 'settings',
    label: 'Settings',
    title: 'Settings',
    subtitle: 'Profile preferences and live connection diagnostics',
    icon: Settings,
  },
];

export default function App() {
  const [initialTheme] = useState<ThemePreference>(() => readInitialTheme());
  const [activeView, setActiveView] = useState<WorkspaceView>('feed');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [items, setItems] = useState<AppItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [users, setUsers] = useState<AppUser[]>([]);
  const [activeUser, setActiveUser] = useState<AppUser>(() => readLocalProfile(initialTheme));
  const [theme, setTheme] = useState<ThemePreference>(initialTheme);

  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');
  const [realtimeKey, setRealtimeKey] = useState(0);
  const [lastLiveEvent, setLastLiveEvent] = useState<LiveEventMeta | null>(null);
  const [flashedIds, setFlashedIds] = useState<Set<string>>(new Set());

  const [alert, setAlert] = useState<AppAlert | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [diagnostics, setDiagnostics] = useState<ConnectionDiagnostics | null>(null);
  const [checkingDiagnostics, setCheckingDiagnostics] = useState(false);
  const [expandSql, setExpandSql] = useState(false);

  // Modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemModalMode, setItemModalMode] = useState<'create' | 'edit'>('create');
  const [editingItem, setEditingItem] = useState<AppItem | null>(null);
  const [itemSubmitting, setItemSubmitting] = useState(false);
  const [uploadStep, setUploadStep] = useState<string | null>(null);

  const [detailItem, setDetailItem] = useState<AppItem | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<AppItem | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const activeUserIdRef = useRef(activeUser.id);
  const hasConnectedOnceRef = useRef(false);
  const flashTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    activeUserIdRef.current = activeUser.id;
  }, [activeUser.id]);

  // Apply Tailwind v4 `.dark` class cleanly to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const addToast = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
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

  const fetchItems = useCallback(async (isInitial = false) => {
    if (isInitial) setItemsLoading(true);
    try {
      const { data, error } = await supabase
        .from('app_items')
        .select('id, title, description, file_url, file_name, created_by, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        setAlert(interpretSupabaseError(error, 'Loading live items'));
        return;
      }

      setItems((data ?? []) as AppItem[]);
      setAlert((prev) => (prev?.kind === 'paused' || prev?.kind === 'network' || prev?.kind === 'table_missing' ? null : prev));
    } catch (err) {
      setAlert(interpretSupabaseError(err, 'Loading live items'));
    } finally {
      if (isInitial) setItemsLoading(false);
    }
  }, []);

  const fetchAndSyncUsers = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('app_users')
        .select('id, username, avatar_url, theme_preference');

      if (error) {
        return;
      }

      const rows = (data ?? []) as AppUser[];
      setUsers(rows);

      const savedId = activeUserIdRef.current;
      const existing = rows.find((u) => u.id === savedId);
      if (existing) {
        setActiveUser(existing);
        setTheme(existing.theme_preference === 'dark' ? 'dark' : 'light');
        persistLocalProfile(existing);
      } else if (rows.length > 0 && savedId === localStorage.getItem(STORAGE_ACTIVE_USER_ID_KEY)) {
        // Keep current local profile and ensure it exists in app_users if possible
        const local = readLocalProfile(readInitialTheme());
        const { data: inserted, error: insertError } = await supabase
          .from('app_users')
          .upsert(
            {
              id: local.id,
              username: local.username,
              avatar_url: local.avatar_url,
              theme_preference: local.theme_preference,
            },
            { onConflict: 'id' }
          )
          .select('id, username, avatar_url, theme_preference')
          .single();

        if (!insertError && inserted) {
          const synced = inserted as AppUser;
          setUsers((prev) => (prev.some((u) => u.id === synced.id) ? prev : [...prev, synced]));
          setActiveUser(synced);
          persistLocalProfile(synced);
        }
      }
    } catch {
      // Handled by primary diagnostics / items fetch alert
    }
  }, []);

  const handleRunDiagnostics = useCallback(async () => {
    setCheckingDiagnostics(true);
    try {
      const result = await runConnectionDiagnostics();
      setDiagnostics(result);
    } finally {
      setCheckingDiagnostics(false);
    }
  }, []);

  // Initial fetch
  useEffect(() => {
    void fetchItems(true);
    void fetchAndSyncUsers();
  }, [fetchItems, fetchAndSyncUsers]);

  // Browser online/offline awareness
  useEffect(() => {
    const handleOnline = () => {
      setRealtimeStatus('reconnecting');
      setRealtimeKey((k) => k + 1);
      void fetchItems(false);
      void fetchAndSyncUsers();
    };
    const handleOffline = () => {
      setRealtimeStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setRealtimeStatus('offline');
    }
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [fetchItems, fetchAndSyncUsers]);

  // Supabase Realtime postgres_changes subscription
  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setRealtimeStatus('offline');
      return;
    }

    setRealtimeStatus(hasConnectedOnceRef.current ? 'reconnecting' : 'connecting');

    const channel = supabase
      .channel(`live-server-sync-${realtimeKey}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_items' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as AppItem;
            if (!incoming?.id) return;
            setItems((prev) => {
              if (prev.some((row) => row.id === incoming.id)) {
                return prev.map((row) => (row.id === incoming.id ? incoming : row));
              }
              return [incoming, ...prev].sort(
                (a, b) =>
                  (new Date(b.created_at).getTime() || 0) -
                  (new Date(a.created_at).getTime() || 0)
              );
            });
            triggerFlash(incoming.id);
            setLastLiveEvent({
              type: 'INSERT',
              title: incoming.title,
              timestamp: new Date().toISOString(),
            });
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as AppItem;
            if (!updated?.id) return;
            setItems((prev) => {
              const exists = prev.some((row) => row.id === updated.id);
              if (!exists) return [updated, ...prev];
              return prev.map((row) => (row.id === updated.id ? updated : row));
            });
            setDetailItem((prev) => (prev?.id === updated.id ? updated : prev));
            triggerFlash(updated.id);
            setLastLiveEvent({
              type: 'UPDATE',
              title: updated.title,
              timestamp: new Date().toISOString(),
            });
          } else if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Partial<AppItem>;
            if (!oldRow?.id) return;
            setItems((prev) => prev.filter((row) => row.id !== oldRow.id));
            setDetailItem((prev) => (prev?.id === oldRow.id ? null : prev));
            setLastLiveEvent({
              type: 'DELETE',
              title: oldRow.title || 'Item removed',
              timestamp: new Date().toISOString(),
            });
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_users' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as AppUser;
            if (!incoming?.id) return;
            setUsers((prev) => {
              if (prev.some((u) => u.id === incoming.id)) {
                return prev.map((u) => (u.id === incoming.id ? incoming : u));
              }
              return [...prev, incoming];
            });
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as AppUser;
            if (!updated?.id) return;
            setUsers((prev) => {
              const exists = prev.some((u) => u.id === updated.id);
              if (!exists) return [...prev, updated];
              return prev.map((u) => (u.id === updated.id ? updated : u));
            });
            if (updated.id === activeUserIdRef.current) {
              setActiveUser(updated);
              setTheme(updated.theme_preference === 'dark' ? 'dark' : 'light');
              persistLocalProfile(updated);
            }
          } else if (payload.eventType === 'DELETE') {
            const oldUser = payload.old as Partial<AppUser>;
            if (!oldUser?.id) return;
            setUsers((prev) => prev.filter((u) => u.id !== oldUser.id));
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          const isReconnect = hasConnectedOnceRef.current;
          hasConnectedOnceRef.current = true;
          setRealtimeStatus('connected');
          if (isReconnect) {
            void fetchItems(false);
            void fetchAndSyncUsers();
          }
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
      void supabase.removeChannel(channel);
    };
  }, [realtimeKey, triggerFlash, fetchItems, fetchAndSyncUsers]);

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchItems(false), fetchAndSyncUsers()]);
      addToast('info', 'Synced latest records from Supabase.');
    } finally {
      setRefreshing(false);
    }
  }, [fetchItems, fetchAndSyncUsers, addToast]);

  const handleOpenCreateModal = useCallback(() => {
    setItemModalMode('create');
    setEditingItem(null);
    setItemModalOpen(true);
  }, []);

  const handleOpenEditModal = useCallback((item: AppItem) => {
    setItemModalMode('edit');
    setEditingItem(item);
    setItemModalOpen(true);
  }, []);

  const handleItemSubmit = useCallback(
    async (payload: ItemFormPayload) => {
      setItemSubmitting(true);
      setUploadStep(null);
      let uploadedNewUrl: string | null = null;

      try {
        let nextFileUrl: string | null =
          itemModalMode === 'edit' && editingItem ? editingItem.file_url : null;
        let nextFileName: string | null =
          itemModalMode === 'edit' && editingItem ? editingItem.file_name : null;

        if (payload.selectedFile) {
          setUploadStep('Uploading file...');
          const uploaded = await uploadFileToBucket(payload.selectedFile, 'items');
          uploadedNewUrl = uploaded.publicUrl;
          nextFileUrl = uploaded.publicUrl;
          nextFileName = uploaded.fileName;
        } else if (payload.removeExistingFile) {
          nextFileUrl = null;
          nextFileName = null;
        }

        setUploadStep(itemModalMode === 'create' ? 'Publishing...' : 'Saving...');

        if (itemModalMode === 'create') {
          const { data, error } = await supabase
            .from('app_items')
            .insert({
              title: payload.title,
              description: payload.description || null,
              file_url: nextFileUrl,
              file_name: nextFileName,
              created_by: activeUser.username,
            })
            .select('id, title, description, file_url, file_name, created_by, created_at')
            .single();

          if (error) {
            if (uploadedNewUrl) {
              await deleteFileFromBucket(uploadedNewUrl);
            }
            throw error;
          }

          if (data) {
            const created = data as AppItem;
            setItems((prev) =>
              prev.some((row) => row.id === created.id) ? prev : [created, ...prev]
            );
            triggerFlash(created.id);
          }
          setItemModalOpen(false);
          addToast('success', 'Item published live.');
        } else if (editingItem) {
          const oldFileUrl = editingItem.file_url;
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
            if (uploadedNewUrl) {
              await deleteFileFromBucket(uploadedNewUrl);
            }
            throw error;
          }

          // Remove old file from storage if replaced or removed
          if (oldFileUrl && oldFileUrl !== nextFileUrl) {
            const cleanup = await deleteFileFromBucket(oldFileUrl);
            if (cleanup.error) {
              addToast('error', `Item saved, but old file cleanup failed: ${cleanup.error.message}`);
            }
          }

          if (data) {
            const updated = data as AppItem;
            setItems((prev) =>
              prev.map((row) => (row.id === updated.id ? updated : row))
            );
            setDetailItem((prev) => (prev?.id === updated.id ? updated : prev));
            triggerFlash(updated.id);
          }
          setItemModalOpen(false);
          addToast('success', 'Changes saved.');
        }
      } catch (err) {
        setAlert(
          interpretSupabaseError(
            err,
            itemModalMode === 'create' ? 'Publishing item' : 'Updating item'
          )
        );
      } finally {
        setItemSubmitting(false);
        setUploadStep(null);
      }
    },
    [itemModalMode, editingItem, activeUser.username, triggerFlash, addToast]
  );

  const handleConfirmDelete = useCallback(
    async (item: AppItem) => {
      setDeletingBusy(true);
      try {
        const { error: dbError } = await supabase
          .from('app_items')
          .delete()
          .eq('id', item.id);

        if (dbError) {
          throw dbError;
        }

        setItems((prev) => prev.filter((row) => row.id !== item.id));
        setDetailItem((prev) => (prev?.id === item.id ? null : prev));

        if (item.file_url) {
          const storageResult = await deleteFileFromBucket(item.file_url);
          if (storageResult.error) {
            addToast(
              'error',
              `Item deleted, but storage file could not be removed: ${storageResult.error.message}`
            );
          } else {
            addToast('success', 'Item and attached file deleted.');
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

  const handleSaveProfile = useCallback(
    async (updates: {
      username: string;
      avatar_url: string | null;
      theme_preference: ThemePreference;
    }) => {
      const nextUser: AppUser = {
        id: activeUser.id,
        username: updates.username,
        avatar_url: updates.avatar_url,
        theme_preference: updates.theme_preference,
      };

      setActiveUser(nextUser);
      setTheme(nextUser.theme_preference);
      persistLocalProfile(nextUser);

      try {
        const { data, error } = await supabase
          .from('app_users')
          .upsert(nextUser, { onConflict: 'id' })
          .select('id, username, avatar_url, theme_preference')
          .single();

        if (error) {
          throw error;
        }

        const synced = (data ?? nextUser) as AppUser;
        setActiveUser(synced);
        setUsers((prev) => {
          const exists = prev.some((u) => u.id === synced.id);
          if (!exists) return [...prev, synced];
          return prev.map((u) => (u.id === synced.id ? synced : u));
        });
        persistLocalProfile(synced);
        addToast('success', 'Profile synced with Supabase.');
      } catch (err) {
        setAlert(interpretSupabaseError(err, 'Saving user profile'));
      }
    },
    [activeUser.id, addToast]
  );

  const handleQuickToggleTheme = useCallback(async () => {
    const nextTheme: ThemePreference = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    const updated: AppUser = { ...activeUser, theme_preference: nextTheme };
    setActiveUser(updated);
    persistLocalProfile(updated);

    try {
      await supabase
        .from('app_users')
        .upsert(updated, { onConflict: 'id' });
      setUsers((prev) =>
        prev.some((u) => u.id === updated.id)
          ? prev.map((u) => (u.id === updated.id ? updated : u))
          : [...prev, updated]
      );
    } catch {
      // Theme still applies locally even if Supabase is temporarily unreachable
    }
  }, [theme, activeUser]);

  const handleSwitchUser = useCallback(
    (user: AppUser) => {
      setActiveUser(user);
      setTheme(user.theme_preference === 'dark' ? 'dark' : 'light');
      persistLocalProfile(user);
      addToast('info', `Switched active profile to ${user.username}.`);
    },
    [addToast]
  );

  const handleCreateUser = useCallback(
    async (username: string) => {
      const newUser: AppUser = {
        id: generateUuid(),
        username,
        avatar_url: null,
        theme_preference: theme,
      };
      try {
        const { data, error } = await supabase
          .from('app_users')
          .insert(newUser)
          .select('id, username, avatar_url, theme_preference')
          .single();

        if (error) {
          throw error;
        }
        const created = (data ?? newUser) as AppUser;
        setUsers((prev) =>
          prev.some((u) => u.id === created.id) ? prev : [...prev, created]
        );
        setActiveUser(created);
        persistLocalProfile(created);
        addToast('success', `Created profile "${created.username}".`);
      } catch (err) {
        setAlert(interpretSupabaseError(err, 'Creating profile'));
      }
    },
    [theme, addToast]
  );

  const openSettingsWithSql = useCallback(() => {
    setExpandSql(true);
    setActiveView('settings');
    void handleRunDiagnostics();
  }, [handleRunDiagnostics]);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeView) || NAV_ITEMS[0];

  const activeAuthorForDetail = detailItem
    ? users.find(
        (u) =>
          detailItem.created_by &&
          u.username.toLowerCase() === detailItem.created_by.toLowerCase()
      ) ?? null
    : null;

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveView('feed');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
        >
          <span className="w-7 h-7 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Project Live Server
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Workspace views" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((nav) => {
          const Icon = nav.icon;
          const isActive = activeView === nav.id;
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => {
                setActiveView(nav.id);
                setMobileMenuOpen(false);
                if (nav.id === 'settings' && !diagnostics) {
                  void handleRunDiagnostics();
                }
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-slate-900 text-white dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{nav.label}</span>
              </span>
              {nav.id === 'feed' && !itemsLoading && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    isActive
                      ? 'text-slate-300 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {items.length}
                </span>
              )}
              {nav.id === 'files' && !itemsLoading && (
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    isActive
                      ? 'text-slate-300 dark:text-slate-300'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {items.filter((i) => Boolean(i.file_url)).length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveView('settings');
              setMobileMenuOpen(false);
              if (!diagnostics) void handleRunDiagnostics();
            }}
            className="flex items-center gap-2.5 min-w-0 text-left group"
          >
            <Avatar name={activeUser.username} src={activeUser.avatar_url} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                {activeUser.username}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {theme === 'dark' ? 'Dark mode' : 'Light mode'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleQuickToggleTheme()}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-slate-950/50 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-72 max-w-[85vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden sm:block">
              <ConnectionBadge
                status={realtimeStatus}
                onClick={() => {
                  setActiveView('settings');
                  void handleRunDiagnostics();
                }}
              />
            </div>
            <div className="sm:hidden">
              <ConnectionBadge
                status={realtimeStatus}
                compact
                onClick={() => {
                  setActiveView('settings');
                  void handleRunDiagnostics();
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing}
              aria-label="Sync now"
              title="Refresh data from Supabase"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New Item</span>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {alert && (
            <AlertBanner
              alert={alert}
              onDismiss={() => setAlert(null)}
              onRetry={() => {
                setAlert(null);
                setRealtimeKey((k) => k + 1);
                void fetchItems(false);
                void fetchAndSyncUsers();
              }}
              onOpenSettings={openSettingsWithSql}
            />
          )}

          {activeView === 'feed' && (
            <LiveFeedView
              items={items}
              users={users}
              loading={itemsLoading}
              flashedIds={flashedIds}
              lastLiveEvent={lastLiveEvent}
              onNewItem={handleOpenCreateModal}
              onSelectItem={(item) => setDetailItem(item)}
              onEditItem={handleOpenEditModal}
              onDeleteItem={(item) => setDeletingTarget(item)}
            />
          )}

          {activeView === 'files' && (
            <FilesView
              items={items}
              onUploadClick={handleOpenCreateModal}
              onSelectItem={(item) => setDetailItem(item)}
              onDeleteItem={(item) => setDeletingTarget(item)}
            />
          )}

          {activeView === 'team' && (
            <TeamView
              users={users}
              items={items}
              activeUser={activeUser}
              onSwitchUser={handleSwitchUser}
              onCreateUser={handleCreateUser}
              onOpenProfileSettings={() => {
                setActiveView('settings');
                if (!diagnostics) void handleRunDiagnostics();
              }}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              activeUser={activeUser}
              realtimeStatus={realtimeStatus}
              diagnostics={diagnostics}
              checkingDiagnostics={checkingDiagnostics}
              onSaveProfile={handleSaveProfile}
              onThemeChangeInstant={(nextTheme) => setTheme(nextTheme)}
              onRunDiagnostics={handleRunDiagnostics}
              onReconnectRealtime={() => {
                setRealtimeKey((k) => k + 1);
                addToast('info', 'Reconnecting to Supabase Realtime...');
              }}
              onAvatarUploadError={(err) =>
                setAlert(interpretSupabaseError(err, 'Uploading avatar'))
              }
              expandSqlInitially={expandSql}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <ItemModal
        open={itemModalOpen}
        mode={itemModalMode}
        initialItem={editingItem}
        submitting={itemSubmitting}
        uploadStep={uploadStep}
        activeUsername={activeUser.username}
        onClose={() => !itemSubmitting && setItemModalOpen(false)}
        onSubmit={handleItemSubmit}
      />

      <ItemDetailModal
        item={detailItem}
        author={activeAuthorForDetail}
        onClose={() => setDetailItem(null)}
        onEdit={handleOpenEditModal}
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
