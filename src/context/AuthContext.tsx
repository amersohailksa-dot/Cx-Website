import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';
import { NotificationItem, Project, User } from '../types';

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
    return localStorage.getItem('mep_active_project') || 'prj-01';
  });

  const setSelectedProjectId = (id: string) => {
    setSelectedProjectIdState(id);
    localStorage.setItem('mep_active_project', id);
    broadcastRefresh();
  };

  const broadcastRefresh = () => {
    setTriggerRefresh((prev) => prev + 1);
  };

  const refreshProjects = async () => {
    try {
      const list = await api.getProjects();
      setProjects(list);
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
          if (res.user.role !== 'admin' && res.user.projectIds && res.user.projectIds.length > 0) {
            setSelectedProjectIdState(res.user.projectIds[0]);
          }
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
