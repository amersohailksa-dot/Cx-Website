import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Database,
  FolderKanban,
  HardHat,
  LogOut,
  Palette,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sliders,
  User,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { ThemeName } from '../types';
import { THEMES_LIST, getThemeConfig, applyTheme, saveUserThemePermanently } from '../utils/theme';

interface HeaderProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  onOpenNotifications: () => void;
}

export const Header: React.FC<HeaderProps> = ({ currentTab, setCurrentTab, onOpenNotifications }) => {
  const {
    user,
    logout,
    realtimeConnected: sseConnected,
    unreadNotificationsCount,
    broadcastRefresh,
    selectedProjectId,
    setSelectedProjectId,
    projects,
  } = useAuth();
  const { realtimeConnected: firestoreConnected, lastSyncTime, tasks } = useRealtime();
  const [profileOpen, setProfileOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [currentTheme, setCurrentTheme] = useState<ThemeName>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('mep_theme') as ThemeName) || 'slate';
    }
    return 'slate';
  });
  const [refreshing, setRefreshing] = useState(false);

  const projectDropdownRef = useRef<HTMLDivElement>(null);
  const profileDropdownRef = useRef<HTMLDivElement>(null);
  const themeDropdownRef = useRef<HTMLDivElement>(null);

  // Sync current theme if user changes
  useEffect(() => {
    if (user?.theme) {
      setCurrentTheme(user.theme);
    }
  }, [user]);

  // Auto-close dropdowns after 5 seconds or when clicked outside
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (projectMenuOpen) {
      timer = setTimeout(() => {
        setProjectMenuOpen(false);
      }, 5000);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [projectMenuOpen]);

  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (profileOpen) {
      timer = setTimeout(() => {
        setProfileOpen(false);
      }, 5000);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [profileOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        projectMenuOpen &&
        projectDropdownRef.current &&
        !projectDropdownRef.current.contains(e.target as Node)
      ) {
        setProjectMenuOpen(false);
      }
      if (
        profileOpen &&
        profileDropdownRef.current &&
        !profileDropdownRef.current.contains(e.target as Node)
      ) {
        setProfileOpen(false);
      }
      if (
        themeOpen &&
        themeDropdownRef.current &&
        !themeDropdownRef.current.contains(e.target as Node)
      ) {
        setThemeOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [projectMenuOpen, profileOpen, themeOpen]);

  const handleSwitchTheme = (newTheme: ThemeName) => {
    setCurrentTheme(newTheme);
    setThemeOpen(false);
    if (user?.id) {
      saveUserThemePermanently(user.id, newTheme).catch((err) => console.warn('Save user theme notice:', err));
    } else {
      applyTheme(newTheme);
    }
    broadcastRefresh();
  };

  const handleManualRefresh = () => {
    setRefreshing(true);
    broadcastRefresh();
    setTimeout(() => setRefreshing(false), 500);
  };

  if (!user) return null;

  // Filter projects available to the user
  const userProjects =
    user.role === 'admin'
      ? projects
      : projects.filter((p) => user.projectIds?.includes(p.id) || p.id === user.primaryProjectId);

  const currentProject = projects.find((p) => p.id === selectedProjectId);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand & Project Identity */}
        <div className="flex items-center space-x-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-lg shadow-cyan-500/20">
            <HardHat className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold tracking-wider text-cyan-400 uppercase">MEP T&amp;C OS</span>
              <span className="text-slate-600">/</span>

              {/* Project Selector Dropdown */}
              <div className="relative" ref={projectDropdownRef}>
                <button
                  id="project-switcher-btn"
                  onClick={() => setProjectMenuOpen(!projectMenuOpen)}
                  className="inline-flex items-center space-x-1.5 rounded-full bg-cyan-500/10 px-2.5 py-0.5 text-xs font-medium text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/20 transition-colors"
                  title="Switch Active Project"
                >
                  <FolderKanban className="h-3 w-3 text-cyan-400" />
                  <span className="font-semibold tracking-wide">
                    {currentProject?.name || (projects.length === 0 ? 'No Active Projects' : 'Select Project')}
                  </span>
                  <ChevronDown className="h-3 w-3 text-cyan-400" />
                </button>

                {projectMenuOpen && (
                  <div className="absolute left-0 mt-2 w-72 rounded-xl border border-slate-800 bg-slate-900 p-2 shadow-2xl ring-1 ring-black/50 z-50">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Active Project Scope
                    </div>
                    {userProjects.length === 0 ? (
                      <div className="px-3 py-4 text-xs text-slate-400 text-center">
                        No projects created yet.
                      </div>
                    ) : (
                      userProjects.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => {
                            setSelectedProjectId(p.id);
                            setProjectMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs text-left transition-colors ${
                            selectedProjectId === p.id
                              ? 'bg-cyan-500/20 text-cyan-300 font-semibold'
                              : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <div className="truncate">
                            <div className="flex items-center space-x-1.5">
                              <span className="font-mono text-[10px] text-cyan-400 font-bold bg-slate-800 px-1 py-0.2 rounded">
                                {p.code}
                              </span>
                              <span className="truncate">{p.name}</span>
                            </div>
                            <p className="text-[10px] text-slate-500 truncate mt-0.5">{p.location}</p>
                          </div>
                          {selectedProjectId === p.id && <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400 flex-shrink-0" />}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
            <h1 className="text-sm font-semibold tracking-tight text-white sm:text-base">
              Testing &amp; Commissioning Management System
            </h1>
          </div>
        </div>

        {/* Center: Live Sync & Status Indicator */}
        <div className="hidden items-center space-x-2.5 md:flex">
          <div
            id="firestore-cloud-pill"
            className="flex items-center space-x-1.5 rounded-full border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-1 text-xs font-medium text-emerald-300 shadow-sm"
            title="Cloud Firestore real-time snapshot listeners active: instant sync across all screens"
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400"></span>
            </span>
            <Database className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-mono text-[10px] font-bold tracking-wider uppercase text-emerald-300">
              FIRESTORE LIVE SYNC
            </span>
            {tasks.length > 0 && (
              <span className="rounded bg-emerald-900/60 px-1.5 py-0.2 font-mono text-[9px] text-emerald-200">
                {tasks.length} tasks live
              </span>
            )}
          </div>

          <button
            onClick={handleManualRefresh}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-800 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-white"
            title="Force refresh data"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        </div>

        {/* Right side: Notifications & User profile */}
        <div className="flex items-center space-x-2.5 sm:space-x-3">
          {/* Quick Theme Switcher (Available to ALL Team Members and Admin) */}
          <div className="relative" ref={themeDropdownRef}>
            <button
              id="theme-switcher-btn"
              onClick={() => setThemeOpen(!themeOpen)}
              className="flex h-9 items-center space-x-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              title={`Switch Theme (Current: ${getThemeConfig(currentTheme).name})`}
            >
              <Palette className="h-4 w-4 text-cyan-400" />
              <span
                className="h-2 w-2 rounded-full shrink-0 shadow-sm"
                style={{ backgroundColor: getThemeConfig(currentTheme).accent }}
              />
              <span className="hidden lg:inline text-[11px] font-medium text-slate-300 font-mono">
                {getThemeConfig(currentTheme).name.split(' ')[0]}
              </span>
            </button>

            {themeOpen && (
              <div className="absolute right-0 mt-2 w-72 max-h-[460px] overflow-y-auto rounded-xl border border-slate-800 bg-slate-900 p-2 shadow-2xl ring-1 ring-black/50 z-50">
                <div className="border-b border-slate-800 px-2 pb-2 mb-1 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-white uppercase tracking-wider block">
                      Theme Palette
                    </span>
                    <span className="text-[10px] text-slate-400">16 Live Commissioning Presets</span>
                  </div>
                  <span className="rounded bg-cyan-950 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-cyan-300 border border-cyan-800/40">
                    Live Executed
                  </span>
                </div>

                <div className="space-y-1">
                  {THEMES_LIST.map((theme) => {
                    const isSelected = currentTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => handleSwitchTheme(theme.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-all ${
                          isSelected
                            ? 'bg-cyan-950/60 text-cyan-300 border border-cyan-800/50'
                            : 'hover:bg-slate-800/60 text-slate-300'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <div className="flex items-center space-x-1 shrink-0">
                            <span
                              className="h-2.5 w-2.5 rounded-full border border-slate-700"
                              style={{ backgroundColor: theme.dotColors[0] }}
                            />
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: theme.dotColors[2] }}
                            />
                          </div>
                          <div className="truncate">
                            <span className="text-xs font-semibold block leading-tight truncate">
                              {theme.name}
                            </span>
                            <span className="text-[9px] text-slate-500 font-mono uppercase">
                              {theme.badge} · {theme.category}
                            </span>
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-cyan-400 shrink-0 ml-1.5" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Notifications Bell */}
          <button
            id="notification-bell-btn"
            onClick={onOpenNotifications}
            className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="View notifications"
          >
            <Bell className="h-4 w-4" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-500 px-1 text-[10px] font-bold text-white shadow-sm">
                {unreadNotificationsCount}
              </span>
            )}
          </button>

          {/* User Profile Pill */}
          <div className="relative" ref={profileDropdownRef}>
            <button
              id="user-profile-menu-btn"
              onClick={() => setProfileOpen(!profileOpen)}
              className="flex items-center space-x-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-left hover:bg-slate-800"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-cyan-600/30 text-cyan-300 font-semibold text-xs">
                {user.fullName.charAt(0)}
              </div>
              <div className="hidden text-left sm:block">
                <div className="text-xs font-semibold text-slate-200 leading-none">{user.fullName.split(' ')[0]}</div>
                <div className="text-[10px] text-cyan-400 font-mono mt-0.5">
                  {user.role === 'admin' ? 'Primary Admin' : `${user.discipline} Specialist`}
                </div>
              </div>
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>

            {/* Dropdown Menu */}
            {profileOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-800 bg-slate-900 p-2 shadow-2xl ring-1 ring-black/50 z-50">
                <div className="border-b border-slate-800 p-2">
                  <p className="text-xs font-semibold text-white">{user.fullName}</p>
                  <p className="text-[11px] text-slate-400 font-mono">{user.email}</p>
                  <div className="mt-2 flex items-center space-x-1.5">
                    <span className="rounded bg-cyan-950 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300 border border-cyan-800/50">
                      Role: {user.role === 'admin' ? 'Administrator' : 'Field Technician'}
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                      Discipline: {user.discipline}
                    </span>
                  </div>
                </div>

                <div className="py-1">
                  <div className="px-2 py-1.5 text-[11px] text-slate-400">
                    <div className="flex items-center space-x-1.5 text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Persistent Session Active</span>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">Your configuration, tasks, and settings are permanently saved.</p>
                  </div>
                </div>

                <div className="border-t border-slate-800 p-1">
                  <button
                    onClick={() => {
                      setCurrentTab('settings');
                      setProfileOpen(false);
                    }}
                    className="flex w-full items-center space-x-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <Sliders className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Settings &amp; Preferences</span>
                  </button>
                </div>

                <div className="border-t border-slate-800 pt-1">
                  <button
                    id="logout-btn"
                    onClick={() => {
                      setProfileOpen(false);
                      logout();
                    }}
                    className="flex w-full items-center space-x-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-red-400 hover:bg-red-950/40"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
