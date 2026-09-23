import React, { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  FolderKanban,
  HardHat,
  LogOut,
  Radio,
  RefreshCw,
  ShieldCheck,
  User,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface HeaderProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  onOpenNotifications: () => void;
}

export const Header: React.FC<HeaderProps> = ({ currentTab, setCurrentTab, onOpenNotifications }) => {
  const {
    user,
    logout,
    realtimeConnected,
    unreadNotificationsCount,
    broadcastRefresh,
    selectedProjectId,
    setSelectedProjectId,
    projects,
  } = useAuth();
  const [profileOpen, setProfileOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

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
              <div className="relative">
                <button
                  id="project-switcher-btn"
                  onClick={() => setProjectMenuOpen(!projectMenuOpen)}
                  className="inline-flex items-center space-x-1.5 rounded-full bg-cyan-500/10 px-2.5 py-0.5 text-xs font-medium text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/20 transition-colors"
                  title="Switch Active Project"
                >
                  <FolderKanban className="h-3 w-3 text-cyan-400" />
                  <span className="font-semibold tracking-wide">
                    {selectedProjectId === 'All' ? 'All Projects' : currentProject?.name || 'KAFD'}
                  </span>
                  <ChevronDown className="h-3 w-3 text-cyan-400" />
                </button>

                {projectMenuOpen && (
                  <div className="absolute left-0 mt-2 w-72 rounded-xl border border-slate-800 bg-slate-900 p-2 shadow-2xl ring-1 ring-black/50 z-50">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Active Project Scope
                    </div>
                    {user.role === 'admin' && (
                      <button
                        onClick={() => {
                          setSelectedProjectId('All');
                          setProjectMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs text-left transition-colors ${
                          selectedProjectId === 'All'
                            ? 'bg-cyan-500/20 text-cyan-300 font-semibold'
                            : 'text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center space-x-2">
                          <FolderKanban className="h-3.5 w-3.5 text-cyan-400" />
                          <span>All Projects (Global View)</span>
                        </div>
                        {selectedProjectId === 'All' && <CheckCircle2 className="h-3.5 w-3.5 text-cyan-400" />}
                      </button>
                    )}
                    {userProjects.map((p) => (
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
                    ))}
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
        <div className="hidden items-center space-x-3 md:flex">
          <div
            id="realtime-status-pill"
            className="flex items-center space-x-2 rounded-full border border-slate-800 bg-slate-950/70 px-3 py-1 text-xs font-medium"
            title="Real-time Server-Sent Events (SSE) active"
          >
            <span className="relative flex h-2 w-2">
              {realtimeConnected ? (
                <>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500"></span>
                </>
              ) : (
                <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500"></span>
              )}
            </span>
            <span className={realtimeConnected ? 'text-emerald-400 font-mono text-[11px]' : 'text-amber-400 font-mono text-[11px]'}>
              {realtimeConnected ? 'LIVE SYNC ACTIVE' : 'CONNECTING...'}
            </span>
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
          {/* Download Full Source Code Button */}
          <a
            href="/api/download-source-zip"
            download="mep-commissioning-platform-full-source.zip"
            className="flex items-center space-x-1.5 rounded-lg border border-cyan-500/30 bg-cyan-950/40 px-2.5 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-900/60 hover:text-white transition-all shadow-sm"
            title="Download full project source code as a single .zip file (all updates included)"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400" />
            <span className="hidden md:inline font-mono">Download Code (.zip)</span>
          </a>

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
          <div className="relative">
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
                      <span>Single-tab secure session</span>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">Auto-clears on tab close. No saved credentials.</p>
                  </div>
                </div>

                <div className="border-t border-slate-800 p-1">
                  <a
                    href="/api/download-source-zip"
                    download="mep-commissioning-platform-full-source.zip"
                    onClick={() => setProfileOpen(false)}
                    className="flex w-full items-center space-x-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-cyan-300 hover:bg-cyan-950/40"
                  >
                    <Download className="h-3.5 w-3.5 text-cyan-400" />
                    <span>Download Full Source (.zip)</span>
                  </a>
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
