import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../services/firebase';
import { api } from '../services/api';
import { NotificationItem, Project, User, ThemeName } from '../types';
import { applyCompactMode, applyTheme } from '../utils/theme';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (identifier: string, pass: string) => Promise<void>;
  logout: () => Promise<void>;
  notifications: NotificationItem[];
  unreadNotificationsCount: number;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  dismissNotification: (id: string) => Promise<void>;
  refreshNotifications: () => Promise<void>;
  realtimeConnected: boolean;
  triggerRefresh: number;
  broadcastRefresh: () => void;
  selectedProjectId: string;
  setSelectedProjectId: (id: string) => void;
  projects: Project[];
  refreshProjects: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);
  const [triggerRefresh, setTriggerRefresh] = useState<number>(0);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectIdState] = useState<string>(() => {
    const saved = localStorage.getItem('mep_active_project');
    return (saved && saved !== 'All') ? saved : '';
  });

  const setSelectedProjectId = (id: string) => {
    const targetId = (!id || id === 'All') ? '' : id;
    setSelectedProjectIdState(targetId);
    if (targetId) {
      localStorage.setItem('mep_active_project', targetId);
    } else {
      localStorage.removeItem('mep_active_project');
    }
    broadcastRefresh();
  };

  const broadcastRefresh = () => {
    setTriggerRefresh((prev) => prev + 1);
  };

  const refreshProjects = async () => {
    try {
      const list = await api.getProjects();
      setProjects(list);
      if (list.length > 0) {
        setSelectedProjectIdState((curr) => {
          if (!curr || !list.some((p) => p.id === curr)) {
            localStorage.setItem('mep_active_project', list[0].id);
            return list[0].id;
          }
          return curr;
        });
      } else {
        setSelectedProjectIdState('');
        localStorage.removeItem('mep_active_project');
      }
    } catch (err: any) {
      if (err.message?.includes('Authentication required') || err.message?.includes('Session expired')) {
        return;
      }
      console.error('Failed to load projects:', err);
    }
  };

  useEffect(() => {
    refreshProjects();
  }, [triggerRefresh]);

  // Initial check: only from current tab's sessionStorage
  useEffect(() => {
    const initAuth = async () => {
      try {
        const res = await api.getMe();
        if (res && res.user) {
          setUser(res.user);
          const savedActive = localStorage.getItem('mep_active_project');
          if (savedActive) {
            setSelectedProjectIdState(savedActive);
          } else if (res.user.role !== 'admin' && res.user.projectIds && res.user.projectIds.length > 0) {
            setSelectedProjectIdState(res.user.projectIds[0]);
          }

          // Authoritative source of truth: Read saved theme directly from Firestore
          let firestoreTheme: ThemeName | null = null;
          try {
            const userSnap = await getDoc(doc(db, 'users', res.user.id));
            if (userSnap.exists()) {
              const uData = userSnap.data();
              if (uData?.theme) {
                firestoreTheme = uData.theme as ThemeName;
              }
            }
            if (!firestoreTheme) {
              const settingsSnap = await getDoc(doc(db, 'userSettings', res.user.id));
              if (settingsSnap.exists()) {
                const sData = settingsSnap.data();
                if (sData?.theme) {
                  firestoreTheme = sData.theme as ThemeName;
                }
              }
            }
          } catch (fsErr) {
            console.warn('[AuthContext] Notice reading Firestore theme on startup:', fsErr);
          }

          const finalTheme = firestoreTheme || res.user.theme;
          if (finalTheme) {
            applyTheme(finalTheme);
          }

          // Load remaining preferences
          api.getUserSettings().then((settings) => {
            if (settings?.theme && !finalTheme) applyTheme(settings.theme);
            if (settings?.compactMode !== undefined) applyCompactMode(settings.compactMode);
            if (settings?.defaultProjectId && !savedActive) {
              setSelectedProjectIdState(settings.defaultProjectId);
            }
          }).catch(() => {});
        } else {
          setUser(null);
        }
      } catch (err) {
        api.clearToken();
        setUser(null);
      } finally {
        setLoading(false);
      }
    };
    initAuth();
  }, []);

  // Real-time listener for current user document in Firestore to immediately reflect theme changes
  useEffect(() => {
    if (!user?.id) return;

    const userDocRef = doc(db, 'users', user.id);
    const unsub = onSnapshot(
      userDocRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          if (data?.theme) {
            applyTheme(data.theme as ThemeName);
            setUser((prev) => (prev ? { ...prev, theme: data.theme } : prev));
          }
        }
      },
      (err) => {
        console.warn('[AuthContext] Live user theme listener notice:', err);
      }
    );

    return () => unsub();
  }, [user?.id]);

  // Fetch notifications whenever user is signed in
  const refreshNotifications = async () => {
    if (!user) return;
    try {
      const items = await api.getNotifications();
      setNotifications(items);
    } catch (err) {
      console.error('Failed to load notifications:', err);
    }
  };

  useEffect(() => {
    if (user) {
      refreshNotifications();
    } else {
      setNotifications([]);
    }
  }, [user]);

  // Connect to SSE stream for Real-Time synchronization without page refresh
  useEffect(() => {
    if (!user) return;

    let eventSource: EventSource | null = null;

    try {
      eventSource = new EventSource('/api/realtime');

      eventSource.onopen = () => {
        setRealtimeConnected(true);
      };

      eventSource.addEventListener('mep_event', (e: MessageEvent) => {
        try {
          const payload = JSON.parse(e.data);
          // Broadcast event triggers refresh across components
          broadcastRefresh();
          refreshNotifications();
        } catch (err) {
          console.error('Realtime message parse error:', err);
        }
      });

      eventSource.onerror = () => {
        setRealtimeConnected(false);
      };
    } catch (err) {
      console.error('SSE connection error:', err);
    }

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [user]);

  const login = async (identifier: string, pass: string) => {
    const res = await api.login(identifier, pass);
    setUser(res.user);

    // Read saved theme from Firestore for the authenticated user
    let firestoreTheme: ThemeName | null = null;
    try {
      const userSnap = await getDoc(doc(db, 'users', res.user.id));
      if (userSnap.exists() && userSnap.data()?.theme) {
        firestoreTheme = userSnap.data()!.theme as ThemeName;
      } else {
        const settingsSnap = await getDoc(doc(db, 'userSettings', res.user.id));
        if (settingsSnap.exists() && settingsSnap.data()?.theme) {
          firestoreTheme = settingsSnap.data()!.theme as ThemeName;
        }
      }
    } catch (fsErr) {
      console.warn('[AuthContext] Notice reading Firestore theme on login:', fsErr);
    }

    const targetTheme = firestoreTheme || res.user?.theme;
    if (targetTheme) {
      applyTheme(targetTheme);
    }

    try {
      const settings = await api.getUserSettings();
      if (settings?.theme && !targetTheme) applyTheme(settings.theme);
      if (settings?.compactMode !== undefined) applyCompactMode(settings.compactMode);
      if (settings && settings.defaultProjectId) {
        setSelectedProjectIdState(settings.defaultProjectId);
        localStorage.setItem('mep_active_project', settings.defaultProjectId);
      }
    } catch (settingsErr) {
      console.warn('Notice loading user settings on login:', settingsErr);
    }
    broadcastRefresh();
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch (err) {
      // ignore
    } finally {
      setUser(null);
      setNotifications([]);
      api.clearToken();
    }
  };

  const markNotificationRead = async (id: string) => {
    await api.markNotificationRead(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllNotificationsRead = async () => {
    await api.markAllNotificationsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const dismissNotification = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    try {
      await api.deleteNotification(id);
    } catch (err) {
      console.error('Failed to delete notification:', err);
    }
  };

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        loading,
        login,
        logout,
        notifications,
        unreadNotificationsCount,
        markNotificationRead,
        markAllNotificationsRead,
        dismissNotification,
        refreshNotifications,
        realtimeConnected,
        triggerRefresh,
        broadcastRefresh,
        selectedProjectId,
        setSelectedProjectId,
        projects,
        refreshProjects,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
