import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck2,
  FolderKanban,
  HardHat,
  Info,
  Layers,
  LayoutGrid,
  MapPin,
  Moon,
  Palette,
  RefreshCw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  User,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { Discipline, PriorityLevel, SystemSettings, UserSettings, ThemeName } from '../types';
import { applyCompactMode, applyTheme, THEMES_LIST, getThemeConfig, saveUserThemePermanently } from '../utils/theme';

export const SettingsManager: React.FC = () => {
  const { user, projects, broadcastRefresh, setSelectedProjectId } = useAuth();
  const [activeTab, setActiveTab] = useState<'user' | 'system'>('user');
  const [themeCategoryFilter, setThemeCategoryFilter] = useState<'All' | 'Operations' | 'Discipline' | 'Environment'>('All');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // User Settings State
  const [userSettings, setUserSettings] = useState<UserSettings>({
    userId: user?.id || '',
    theme: 'slate',
    compactMode: false,
    defaultProjectId: 'prj-01',
    defaultPriority: 'High',
    defaultDiscipline: (user?.discipline as Discipline) || 'All',
    autoRefreshSeconds: 30,
    tablePageSize: 25,
    notificationsEmail: true,
    notificationsTaskAssigned: true,
    notificationsReviewReady: true,
    notificationsOverdueAlerts: true,
    dateFormat: 'YYYY-MM-DD',
    timeZone: 'Asia/Riyadh (UTC+3)',
    signoffTitle: user?.role === 'admin' ? 'Lead Commissioning Authority' : `${user?.discipline || 'MEP'} Specialist`,
    customNotes: '',
    updatedAt: new Date().toISOString(),
  });

  // System Settings State (Admin)
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({
    companyName: 'MEP Commissioning Management Portal',
    portalTitle: 'Testing & Commissioning Operations System',
    leadCommissioningAgent: 'Amersohail',
    minPhotoEvidenceCount: 3,
    enforceMandatoryPhotos: true,
    defaultInspectionNoticeHours: 24,
    allowTechnicianSelfAssignment: true,
    requireWitnessSignoff: true,
    defaultLocation: 'KAFD Building',
    safetyNotice: 'All field testing personnel must wear certified PPE: hard hat, safety glasses, high-visibility vest, and steel-toe boots.',
    updatedAt: new Date().toISOString(),
  });

  // Load saved settings from backend database
  const loadSettings = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const uSet = await api.getUserSettings();
      setUserSettings(uSet);

      if (uSet?.theme) {
        applyTheme(uSet.theme);
      }
      if (uSet?.compactMode !== undefined) {
        applyCompactMode(uSet.compactMode);
      }

      if (user?.role === 'admin') {
        const sSet = await api.getSystemSettings();
        setSystemSettings(sSet);
      }
    } catch (err: any) {
      console.error('Failed to load settings:', err);
      setErrorMessage(err.message || 'Failed to load saved settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, [user]);

  // Live execution handler for Theme changes
  const handleLiveThemeChange = (newTheme: ThemeName) => {
    setUserSettings((prev) => ({ ...prev, theme: newTheme }));
    const cfg = getThemeConfig(newTheme);
    setSaveSuccess(`Live Executed: Theme switched to ${cfg.name} (${cfg.badge}).`);

    // Auto-save user setting to Firestore so it stays permanently persistent
    if (user?.id) {
      saveUserThemePermanently(user.id, newTheme).catch((err) => console.warn('Live theme auto-save notice:', err));
    } else {
      applyTheme(newTheme);
    }

    setTimeout(() => setSaveSuccess(null), 3500);
  };

  // Live execution handler for Compact mode
  const handleLiveCompactToggle = (isCompact: boolean) => {
    applyCompactMode(isCompact);
    setUserSettings((prev) => ({ ...prev, compactMode: isCompact }));
    setSaveSuccess(`Live Executed: Compact density ${isCompact ? 'enabled' : 'disabled'}.`);

    api
      .updateUserSettings({ ...userSettings, compactMode: isCompact })
      .catch((err) => console.warn('Live compact mode auto-save notice:', err));

    setTimeout(() => setSaveSuccess(null), 3500);
  };

  // Handle Save User Settings
  const handleSaveUserSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveSuccess(null);
    setErrorMessage(null);

    try {
      if (user?.id && userSettings.theme) {
        await saveUserThemePermanently(user.id, userSettings.theme);
      }
      const updated = await api.updateUserSettings(userSettings);
      setUserSettings(updated);

      if (updated.theme) {
        applyTheme(updated.theme);
      }
      if (updated.compactMode !== undefined) {
        applyCompactMode(updated.compactMode);
      }

      // Apply default project if user set it
      if (updated.defaultProjectId && updated.defaultProjectId !== 'All') {
        setSelectedProjectId(updated.defaultProjectId);
      }

      setSaveSuccess('Your customized user settings and preferences have been permanently saved.');
      broadcastRefresh();
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to save user settings');
    } finally {
      setSaving(false);
    }
  };

  // Handle Save System Settings
  const handleSaveSystemSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveSuccess(null);
    setErrorMessage(null);

    try {
      const updated = await api.updateSystemSettings(systemSettings);
      setSystemSettings(updated);
      setSaveSuccess('System-wide quality and commissioning settings have been permanently updated.');
      broadcastRefresh();
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to save system settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50">
        <div className="flex flex-col items-center space-y-3">
          <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
          <span className="font-mono text-xs text-slate-400">Loading saved configuration &amp; preferences...</span>
        </div>
      </div>
    );
  }

  const isAdmin = user?.role === 'admin';

  return (
    <div className="space-y-6 pb-16">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center space-x-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-600/20 text-cyan-400 border border-cyan-500/30">
              <Sliders className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-xl font-bold text-white tracking-tight">System Settings &amp; Preferences</h2>
                <span className="rounded bg-emerald-950 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 border border-emerald-800/40">
                  Persistent Storage Active
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                All settings are permanently saved to the server database and remain stable across logins, refreshes, and browser sessions.
              </p>
            </div>
          </div>

          {/* Tab Switcher */}
          {isAdmin && (
            <div className="flex items-center rounded-xl bg-slate-950 p-1 border border-slate-800">
              <button
                onClick={() => setActiveTab('user')}
                className={`flex items-center space-x-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeTab === 'user'
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                <span>My Profile &amp; Preferences</span>
              </button>
              <button
                onClick={() => setActiveTab('system')}
                className={`flex items-center space-x-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeTab === 'system'
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>System &amp; Quality Governance</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Notifications / Alerts */}
      {saveSuccess && (
        <div className="flex items-center space-x-2 rounded-xl border border-emerald-500/30 bg-emerald-950/40 p-4 text-xs font-medium text-emerald-300 shadow-lg">
          <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-emerald-400" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-center space-x-2 rounded-xl border border-red-500/30 bg-red-950/40 p-4 text-xs font-medium text-red-300 shadow-lg">
          <AlertCircle className="h-5 w-5 flex-shrink-0 text-red-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* User Preferences Form */}
      {activeTab === 'user' && (
        <form onSubmit={handleSaveUserSettings} className="space-y-6">
          {/* Identity & Defaults Section */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-sm space-y-5">
            <div className="flex items-center space-x-2 border-b border-slate-800 pb-3">
              <User className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                User Identity &amp; Commissioning Role
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Account Username</label>
                <input
                  type="text"
                  value={user?.username || ''}
                  disabled
                  className="w-full rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-400 font-mono"
                />
                <span className="text-[10px] text-slate-500">Managed in Team Members tab</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Sign-off Title (Reports &amp; Tests)</label>
                <input
                  type="text"
                  value={userSettings.signoffTitle}
                  onChange={(e) => setUserSettings({ ...userSettings, signoffTitle: e.target.value })}
                  placeholder="e.g. Lead Commissioning Authority"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
                <span className="text-[10px] text-slate-500">Appears on approved certificates &amp; test submissions</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Primary Discipline Preference</label>
                <select
                  value={userSettings.defaultDiscipline}
                  onChange={(e) => setUserSettings({ ...userSettings, defaultDiscipline: e.target.value as any })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value="All">All Disciplines</option>
                  <option value="Mechanical">Mechanical</option>
                  <option value="Electrical">Electrical</option>
                  <option value="ICT">ICT</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Default Active Project on Login</label>
                <select
                  value={userSettings.defaultProjectId}
                  onChange={(e) => setUserSettings({ ...userSettings, defaultProjectId: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-500">Selected automatically when opening the application</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Default Task Priority</label>
                <select
                  value={userSettings.defaultPriority}
                  onChange={(e) => setUserSettings({ ...userSettings, defaultPriority: e.target.value as PriorityLevel })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Timezone Display</label>
                <select
                  value={userSettings.timeZone}
                  onChange={(e) => setUserSettings({ ...userSettings, timeZone: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value="Asia/Riyadh (UTC+3)">Asia/Riyadh (UTC+3, KSA)</option>
                  <option value="Asia/Dubai (UTC+4)">Asia/Dubai (UTC+4, UAE)</option>
                  <option value="UTC">UTC (Universal Coordinated Time)</option>
                  <option value="Europe/London (UTC+1)">Europe/London</option>
                </select>
              </div>
            </div>
          </div>

          {/* Interface & Display Customization */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Palette className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  Display &amp; Interface Customization
                </h3>
              </div>
              <span className="rounded-full bg-cyan-950/80 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-cyan-300 border border-cyan-800/40">
                ⚡ Live Executed Instantly
              </span>
            </div>

            {/* Visual Theme Selection Cards (Live Executed - 16 Engineered Presets) */}
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300">
                    Application Theme Preset (16 Distinct MEP Themes):
                  </label>
                  <p className="text-[11px] text-slate-400">
                    Click any theme to apply immediately across all modules, graphs, and tables.
                  </p>
                </div>
                {/* Category Filter Pills */}
                <div className="flex items-center space-x-1 rounded-lg border border-slate-800 bg-slate-950 p-1">
                  {(['All', 'Operations', 'Discipline', 'Environment'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setThemeCategoryFilter(cat)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all ${
                        themeCategoryFilter === cat
                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {cat === 'All' ? `All (${THEMES_LIST.length})` : cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* 16 Themes Grid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 max-h-[520px] overflow-y-auto pr-1">
                {THEMES_LIST.filter((t) => themeCategoryFilter === 'All' || t.category === themeCategoryFilter).map((theme) => {
                  const isSelected = userSettings.theme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => handleLiveThemeChange(theme.id)}
                      className={`group relative flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all ${
                        isSelected
                          ? 'border-cyan-500 bg-slate-950/90 shadow-lg shadow-cyan-500/10 ring-2 ring-cyan-500/30'
                          : 'border-slate-800 bg-slate-950/40 hover:border-slate-700 hover:bg-slate-950/70'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-white group-hover:text-cyan-300 transition-colors">
                            {theme.name}
                          </span>
                          {isSelected ? (
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-cyan-500 text-slate-950 shadow-sm">
                              <Check className="h-3 w-3 stroke-[3]" />
                            </span>
                          ) : (
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: theme.accent }}
                            />
                          )}
                        </div>
                        <div className="mt-1 flex items-center space-x-1.5">
                          <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-slate-300 uppercase">
                            {theme.badge}
                          </span>
                          <span className="text-[10px] text-slate-500">· {theme.category}</span>
                        </div>
                        <p className="mt-2 text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                          {theme.description}
                        </p>
                      </div>

                      <div className="mt-3 flex items-center space-x-1.5 pt-2 border-t border-slate-800/60">
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-slate-700 shadow-inner"
                          style={{ backgroundColor: theme.dotColors[0] }}
                          title={`Base: ${theme.dotColors[0]}`}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-slate-700"
                          style={{ backgroundColor: theme.dotColors[1] }}
                          title={`Surface: ${theme.dotColors[1]}`}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full shadow-sm"
                          style={{ backgroundColor: theme.dotColors[2] }}
                          title={`Accent: ${theme.dotColors[2]}`}
                        />
                        <span
                          className="text-[10px] font-mono ml-auto font-semibold uppercase"
                          style={{ color: theme.accentText }}
                        >
                          {theme.id}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 pt-2">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Color Palette Dropdown</label>
                <select
                  value={userSettings.theme}
                  onChange={(e) => handleLiveThemeChange(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  {THEMES_LIST.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.badge} · {t.category})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Date Format Display</label>
                <select
                  value={userSettings.dateFormat}
                  onChange={(e) => setUserSettings({ ...userSettings, dateFormat: e.target.value as any })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value="YYYY-MM-DD">YYYY-MM-DD (ISO Standard)</option>
                  <option value="DD/MM/YYYY">DD/MM/YYYY (UK / Middle East)</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY (US)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Auto-Refresh Interval</label>
                <select
                  value={userSettings.autoRefreshSeconds}
                  onChange={(e) => setUserSettings({ ...userSettings, autoRefreshSeconds: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value={0}>Manual Refresh Only (SSE Realtime Active)</option>
                  <option value={15}>Every 15 seconds</option>
                  <option value={30}>Every 30 seconds (Recommended)</option>
                  <option value={60}>Every 60 seconds</option>
                </select>
              </div>
            </div>

            {/* Toggle options */}
            <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
              <label className="flex items-start space-x-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 cursor-pointer hover:bg-slate-950 transition-colors">
                <input
                  type="checkbox"
                  checked={userSettings.compactMode}
                  onChange={(e) => handleLiveCompactToggle(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500/20"
                />
                <div>
                  <span className="text-xs font-semibold text-white block">Compact Density Tables (Live)</span>
                  <span className="text-[11px] text-slate-400 block">
                    Displays more rows simultaneously in CAS Master Schedule and Equipment Dictionary.
                  </span>
                </div>
              </label>

              <label className="flex items-start space-x-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 cursor-pointer hover:bg-slate-950 transition-colors">
                <input
                  type="checkbox"
                  checked={userSettings.notificationsTaskAssigned}
                  onChange={(e) => setUserSettings({ ...userSettings, notificationsTaskAssigned: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500/20"
                />
                <div>
                  <span className="text-xs font-semibold text-white block">Task Assignment Alerts</span>
                  <span className="text-[11px] text-slate-400 block">
                    Receive instant notification banners whenever a new commissioning task is assigned or reassigned.
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* Personal Field Notes */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-sm space-y-3">
            <div className="flex items-center space-x-2 border-b border-slate-800 pb-3">
              <Info className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Personal Field Notes &amp; Commissioning Memo
              </h3>
            </div>
            <textarea
              rows={3}
              value={userSettings.customNotes}
              onChange={(e) => setUserSettings({ ...userSettings, customNotes: e.target.value })}
              placeholder="Record your persistent personal field reminders, calibration schedule notes, or team handover comments..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {/* Save Action Bar */}
          <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl">
            <div className="flex items-center space-x-2 text-xs text-slate-400">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>Settings are permanently synchronized with server database.</span>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="flex items-center space-x-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-6 py-2.5 text-xs font-bold text-white shadow-lg shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 transition-all cursor-pointer"
            >
              {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{saving ? 'Saving to Database...' : 'Save Configuration'}</span>
            </button>
          </div>
        </form>
      )}

      {/* System Governance Form (Admin Only) */}
      {activeTab === 'system' && isAdmin && (
        <form onSubmit={handleSaveSystemSettings} className="space-y-6">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-sm space-y-5">
            <div className="flex items-center space-x-2 border-b border-slate-800 pb-3">
              <Building2 className="h-4 w-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                System Brand &amp; Authority Governance
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Company / Organization Title</label>
                <input
                  type="text"
                  value={systemSettings.companyName}
                  onChange={(e) => setSystemSettings({ ...systemSettings, companyName: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Commissioning Operations Title</label>
                <input
                  type="text"
                  value={systemSettings.portalTitle}
                  onChange={(e) => setSystemSettings({ ...systemSettings, portalTitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Lead Commissioning Agent (Overall)</label>
                <input
                  type="text"
                  value={systemSettings.leadCommissioningAgent}
                  onChange={(e) => setSystemSettings({ ...systemSettings, leadCommissioningAgent: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Default Inspection Notice (Hours)</label>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={systemSettings.defaultInspectionNoticeHours}
                  onChange={(e) => setSystemSettings({ ...systemSettings, defaultInspectionNoticeHours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Default Facility / Sector Location</label>
                <input
                  type="text"
                  value={systemSettings.defaultLocation}
                  onChange={(e) => setSystemSettings({ ...systemSettings, defaultLocation: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Mandatory Site Photo Evidence Count</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={systemSettings.minPhotoEvidenceCount}
                  onChange={(e) => setSystemSettings({ ...systemSettings, minPhotoEvidenceCount: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
                <span className="text-[10px] text-slate-500">Field tests require at least this number of photos</span>
              </div>
            </div>

            {/* System Policy Toggles */}
            <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3">
              <label className="flex items-start space-x-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 cursor-pointer hover:bg-slate-950 transition-colors">
                <input
                  type="checkbox"
                  checked={systemSettings.enforceMandatoryPhotos}
                  onChange={(e) => setSystemSettings({ ...systemSettings, enforceMandatoryPhotos: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500/20"
                />
                <div>
                  <span className="text-xs font-semibold text-white block">Strict Photo Evidence Check</span>
                  <span className="text-[11px] text-slate-400 block">
                    Blocks submission if technician has not uploaded required inspection photos.
                  </span>
                </div>
              </label>

              <label className="flex items-start space-x-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 cursor-pointer hover:bg-slate-950 transition-colors">
                <input
                  type="checkbox"
                  checked={systemSettings.requireWitnessSignoff}
                  onChange={(e) => setSystemSettings({ ...systemSettings, requireWitnessSignoff: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500/20"
                />
                <div>
                  <span className="text-xs font-semibold text-white block">Witness Endorsement</span>
                  <span className="text-[11px] text-slate-400 block">
                    Requires third-party / consultant witness sign-off on approval certificates.
                  </span>
                </div>
              </label>

              <label className="flex items-start space-x-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 cursor-pointer hover:bg-slate-950 transition-colors">
                <input
                  type="checkbox"
                  checked={systemSettings.allowTechnicianSelfAssignment}
                  onChange={(e) => setSystemSettings({ ...systemSettings, allowTechnicianSelfAssignment: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500/20"
                />
                <div>
                  <span className="text-xs font-semibold text-white block">Technician Self-Assignment</span>
                  <span className="text-[11px] text-slate-400 block">
                    Allows specialists to pick up unassigned planned CAS activities from queue.
                  </span>
                </div>
              </label>
            </div>

            {/* Safety notice */}
            <div className="pt-2">
              <label className="block text-xs font-medium text-slate-400 mb-1">Site Safety &amp; PPE Protocol Notice</label>
              <textarea
                rows={2}
                value={systemSettings.safetyNotice}
                onChange={(e) => setSystemSettings({ ...systemSettings, safetyNotice: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Save Action Bar */}
          <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl">
            <div className="flex items-center space-x-2 text-xs text-slate-400">
              <ShieldAlert className="h-4 w-4 text-cyan-400" />
              <span>Admin changes apply globally to all commissioning workflows.</span>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="flex items-center space-x-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-6 py-2.5 text-xs font-bold text-white shadow-lg shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 transition-all cursor-pointer"
            >
              {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{saving ? 'Updating Governance...' : 'Save Quality Settings'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
