import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit2,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserCog,
  UserMinus,
  Users,
  Wrench,
  X,
  Copy,
  Check,
  Palette,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { Discipline, User, ThemeName } from '../types';
import { THEMES_LIST, getThemeConfig } from '../utils/theme';

export const TeamManager: React.FC = () => {
  const { user: currentUser, broadcastRefresh, projects, selectedProjectId } = useAuth();
  const { teamMembers: liveTeamMembers } = useRealtime();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const activeProjectId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
  const [projectFilter, setProjectFilter] = useState<string>(activeProjectId);

  // Sync projectFilter if selectedProjectId changes
  useEffect(() => {
    if (selectedProjectId && selectedProjectId !== 'All') {
      setProjectFilter(selectedProjectId);
    }
  }, [selectedProjectId]);

  // Live real-time sync when snapshot triggers
  useEffect(() => {
    if (liveTeamMembers) {
      setUsers(
        liveTeamMembers.filter((u) => {
          if (projectFilter === 'All' || !projectFilter) return true;
          if (u.role === 'admin') return true;
          if (u.primaryProjectId === projectFilter) return true;
          if (u.projectIds && u.projectIds.includes(projectFilter)) return true;
          return false;
        })
      );
      setLoading(false);
    }
  }, [liveTeamMembers, projectFilter]);

  // Create User Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newDiscipline, setNewDiscipline] = useState<Discipline>('Mechanical');
  const [newRole, setNewRole] = useState<'admin' | 'team_member'>('team_member');
  const [newProjectId, setNewProjectId] = useState<string>(projectFilter);
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newTheme, setNewTheme] = useState<ThemeName>('slate');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Edit User Modal (Change username, name, email, discipline, role, theme)
  const [editUser, setEditUser] = useState<User | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editDiscipline, setEditDiscipline] = useState<Discipline>('Mechanical');
  const [editRole, setEditRole] = useState<'admin' | 'team_member'>('team_member');
  const [editProjectId, setEditProjectId] = useState<string>(projects[0]?.id || '');
  const [editPhone, setEditPhone] = useState('');
  const [editTheme, setEditTheme] = useState<ThemeName>('slate');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete User Confirmation Modal
  const [deleteUser, setDeleteUser] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Reset Password Modal
  const [resetUser, setResetUser] = useState<User | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const loadUsers = async () => {
    try {
      setLoading(true);
      const data = await api.getUsers(projectFilter === 'All' ? undefined : projectFilter);
      setUsers(data);
    } catch (err) {
      console.error('Failed to load users:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [projectFilter]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleToggleStatus = async (targetUser: User) => {
    if (targetUser.id === currentUser?.id) {
      alert('You cannot deactivate your own primary administrator account.');
      return;
    }

    const confirmMsg = targetUser.active
      ? `Deactivate account for @${targetUser.username}? They will be immediately blocked from signing in.`
      : `Re-activate account for @${targetUser.username}?`;

    if (!confirm(confirmMsg)) return;

    try {
      await api.updateUserStatus(targetUser.id, !targetUser.active);
      broadcastRefresh();
      await loadUsers();
    } catch (err: any) {
      alert(err.message || 'Failed to update account status');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!newUsername.trim() || !newFullName.trim() || !newEmail.trim() || !newPassword) {
      setCreateError('Please complete all required fields.');
      return;
    }

    setCreating(true);
    try {
      await api.createTeamMember({
        username: newUsername.trim().toLowerCase(),
        fullName: newFullName.trim(),
        email: newEmail.trim().toLowerCase(),
        discipline: newDiscipline,
        role: newRole,
        phone: newPhone.trim(),
        password: newPassword,
        projectIds: [newProjectId],
        primaryProjectId: newProjectId,
        theme: newTheme,
      });

      broadcastRefresh();
      setShowCreateModal(false);
      setNewUsername('');
      setNewFullName('');
      setNewEmail('');
      setNewPhone('');
      setNewPassword('');
      setNewTheme('slate');
      await loadUsers();
    } catch (err: any) {
      setCreateError(err.message || 'Failed to create team member');
    } finally {
      setCreating(false);
    }
  };

  const handleQuickThemeChange = async (userId: string, targetTheme: ThemeName) => {
    try {
      await api.updateUser(userId, { theme: targetTheme });
      broadcastRefresh();
      await loadUsers();
    } catch (err: any) {
      alert(err.message || 'Failed to update theme');
    }
  };

  const openEditModal = (u: User) => {
    setEditUser(u);
    setEditUsername(u.username);
    setEditFullName(u.fullName);
    setEditEmail(u.email);
    setEditDiscipline((u.discipline as Discipline) || 'Mechanical');
    setEditRole(u.role);
    setEditPhone(u.phone || '');
    setEditProjectId((u.projectIds && u.projectIds[0]) || u.primaryProjectId || projects[0]?.id || '');
    setEditTheme(u.theme || 'slate');
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setEditError(null);

    if (!editUsername.trim() || !editFullName.trim() || !editEmail.trim()) {
      setEditError('Username, Full Name, and Email are required.');
      return;
    }

    setSavingEdit(true);
    try {
      await api.updateUser(editUser.id, {
        username: editUsername.trim().toLowerCase(),
        fullName: editFullName.trim(),
        email: editEmail.trim().toLowerCase(),
        discipline: editDiscipline,
        role: editRole,
        phone: editPhone.trim(),
        projectIds: [editProjectId],
        primaryProjectId: editProjectId,
        theme: editTheme,
      });

      broadcastRefresh();
      setEditUser(null);
      await loadUsers();
    } catch (err: any) {
      setEditError(err.message || 'Failed to update user profile');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteSubmit = async () => {
    if (!deleteUser) return;
    setDeleteError(null);
    setDeleting(true);

    try {
      await api.deleteUser(deleteUser.id);
      broadcastRefresh();
      setDeleteUser(null);
      await loadUsers();
    } catch (err: any) {
      setDeleteError(err.message || 'Failed to remove team member');
    } finally {
      setDeleting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser || !resetPasswordVal) return;

    setResetting(true);
    try {
      await api.resetPassword(resetUser.id, resetPasswordVal);
      setResetMessage(`Password successfully reset for @${resetUser.username}.`);
      setTimeout(() => {
        setResetUser(null);
        setResetPasswordVal('');
        setResetMessage(null);
      }, 1500);
    } catch (err: any) {
      alert(err.message || 'Failed to reset password');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase">Team Management</span>
              <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-800/40">
                Admin Exclusive Authority
              </span>
            </div>
            <h2 className="text-xl font-bold text-white tracking-tight sm:text-2xl">
              Commissioning Team Members
            </h2>
            <p className="text-xs text-slate-400">
              Only Administrator controls this platform: add or remove members, change usernames, reset credentials, and assign disciplines.
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              id="open-create-user-btn"
              onClick={() => {
                setShowCreateModal(true);
                setCreateError(null);
              }}
              className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 transition-all"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Team Member</span>
            </button>
          </div>
        </div>
      </div>

      {/* Issued Accounts & Quick Access Reference (Relocated from Login screen to Admin Teams Tab) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center space-x-2">
            <Shield className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-bold text-white">Issued Accounts &amp; Access Credentials Reference</h3>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            {users.length} Active System Accounts
          </span>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          This confidential reference is preserved inside your Admin console. You can change usernames or reset credentials for any member below.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {users.map((u) => (
            <div
              key={`card-${u.id}`}
              className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 hover:border-slate-700 transition-all"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center space-x-2">
                  <div className={`flex h-7 w-7 items-center justify-center rounded-lg font-bold text-xs ${
                    u.role === 'admin' ? 'bg-cyan-500/20 text-cyan-400' : 'bg-slate-800 text-slate-200'
                  }`}>
                    {u.fullName.charAt(0)}
                  </div>
                  <div>
                    <div className="font-semibold text-xs text-slate-200 truncate max-w-[130px]">{u.fullName}</div>
                    <div className="text-[10px] text-cyan-400 font-mono">@{u.username}</div>
                  </div>
                </div>
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-medium ${
                  u.role === 'admin' ? 'bg-cyan-950 text-cyan-300 border border-cyan-800/40' : 'bg-slate-800 text-slate-400'
                }`}>
                  {u.role === 'admin' ? 'Admin' : u.discipline}
                </span>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-[11px]">
                <span className="font-mono text-slate-400 truncate max-w-[140px]">{u.email}</span>
                <button
                  onClick={() => handleCopy(u.username, `user-${u.id}`)}
                  className="flex items-center space-x-1 text-[10px] text-slate-400 hover:text-cyan-300"
                  title="Copy username"
                >
                  {copiedId === `user-${u.id}` ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Team Members Grid / Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 shadow-sm">
        <div className="border-b border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <h3 className="text-sm font-bold text-white flex items-center space-x-2">
              <Users className="h-4 w-4 text-cyan-400" />
              <span>Registered Team Members</span>
            </h3>
            <span className="text-xs text-slate-400">({users.length} members)</span>
          </div>

          <div className="flex items-center space-x-2">
            <label className="text-xs text-slate-400 font-medium">Filter by Project:</label>
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-cyan-500 focus:outline-none font-medium"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 font-mono text-[11px] uppercase text-slate-400">
                  <th className="px-4 py-3 font-semibold">Member</th>
                  <th className="px-4 py-3 font-semibold">Assigned Project</th>
                  <th className="px-4 py-3 font-semibold">Username</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Discipline</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Theme Palette</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-medium text-white">
                      <div className="flex items-center space-x-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 font-bold text-cyan-400">
                          {u.fullName.charAt(0)}
                        </div>
                        <div>
                          <div className="font-semibold text-slate-200">{u.fullName}</div>
                          <div className="text-[10px] text-slate-500">ID: {u.id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {u.role === 'admin' ? (
                        <span className="rounded bg-cyan-950 px-2 py-0.5 text-[10px] font-bold text-cyan-300 border border-cyan-800/40">
                          Primary Admin
                        </span>
                      ) : (
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                          {projects.find(
                            (p) =>
                              (u.projectIds && u.projectIds.includes(p.id)) ||
                              u.primaryProjectId === p.id
                          )?.name || 'General Operations'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-cyan-300">
                      @{u.username}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-400">{u.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                          u.discipline === 'Mechanical'
                            ? 'bg-blue-950 text-blue-300 border border-blue-800/40'
                            : u.discipline === 'Electrical'
                            ? 'bg-amber-950 text-amber-300 border border-amber-800/40'
                            : u.discipline === 'ICT'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/40'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {u.discipline}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-slate-300">
                        {u.role === 'admin' ? 'Primary Administrator' : 'Field Technician'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center space-x-2">
                        <span
                          className="h-3 w-3 rounded-full shrink-0 shadow-sm border border-slate-700"
                          style={{ backgroundColor: getThemeConfig(u.theme || 'slate').accent }}
                          title={`Active Accent: ${getThemeConfig(u.theme || 'slate').name}`}
                        />
                        <select
                          value={u.theme || 'slate'}
                          onChange={(e) => handleQuickThemeChange(u.id, e.target.value as ThemeName)}
                          className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white focus:border-cyan-500 focus:outline-none max-w-[155px]"
                          title="Assign theme to team member"
                        >
                          {THEMES_LIST.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          u.active
                            ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/40'
                            : 'bg-red-950 text-red-400 border border-red-800/40'
                        }`}
                      >
                        {u.active ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end space-x-1.5">
                        {/* Edit User details / change username */}
                        <button
                          onClick={() => openEditModal(u)}
                          className="flex items-center space-x-1 rounded bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700 hover:text-white"
                          title="Change username and details"
                        >
                          <Edit2 className="h-3 w-3 text-cyan-400" />
                          <span>Edit</span>
                        </button>

                        {/* Reset password */}
                        <button
                          onClick={() => setResetUser(u)}
                          className="flex items-center space-x-1 rounded bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700 hover:text-white"
                          title="Reset password"
                        >
                          <KeyRound className="h-3 w-3 text-amber-400" />
                          <span>Pass</span>
                        </button>

                        {/* Toggle active status (cannot deactivate self) */}
                        {u.id !== currentUser?.id && (
                          <button
                            onClick={() => handleToggleStatus(u)}
                            className={`rounded px-2 py-1 text-xs font-semibold ${
                              u.active
                                ? 'bg-slate-800 text-slate-400 hover:text-red-300 hover:bg-red-950/40'
                                : 'bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                            }`}
                            title={u.active ? 'Deactivate' : 'Activate'}
                          >
                            {u.active ? 'Pause' : 'Enable'}
                          </button>
                        )}

                        {/* Remove / Delete team member */}
                        {u.id !== currentUser?.id && (
                          <button
                            onClick={() => {
                              setDeleteUser(u);
                              setDeleteError(null);
                            }}
                            className="flex items-center space-x-1 rounded bg-red-950/40 px-2 py-1 text-xs text-red-400 hover:bg-red-900/60 hover:text-red-200 border border-red-800/30"
                            title="Remove team member"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Team Member Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <Plus className="h-4 w-4 text-cyan-400" />
                <span>Add New Team Member</span>
              </h3>
              <button onClick={() => setShowCreateModal(false)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {createError && (
              <div className="mt-3 flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <span>{createError}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name *</label>
                <input
                  type="text"
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="e.g. Omar Farooq"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Username *</label>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                  placeholder="e.g. omar.cx"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address *</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="omar.farooq@kafd.ae"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Discipline</label>
                  <select
                    value={newDiscipline}
                    onChange={(e) => setNewDiscipline(e.target.value as Discipline)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="Mechanical">Mechanical</option>
                    <option value="Electrical">Electrical</option>
                    <option value="ICT">ICT</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Role</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as any)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="team_member">Field Technician</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Assigned Project *</label>
                <select
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Default Theme Palette (16 Presets)
                </label>
                <div className="flex items-center space-x-2">
                  <span
                    className="h-4 w-4 rounded-full shrink-0 shadow-sm border border-slate-700"
                    style={{ backgroundColor: getThemeConfig(newTheme).accent }}
                  />
                  <select
                    value={newTheme}
                    onChange={(e) => setNewTheme(e.target.value as ThemeName)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    {THEMES_LIST.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.badge} · {t.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Phone Number (Optional)</label>
                <input
                  type="text"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+966 50 123 4567"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Initial Password *</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
                  required
                />
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-bold text-white hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50"
                >
                  {creating ? 'Saving...' : 'Add Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal (Change Username, Full Name, Email, Discipline, Role) */}
      {editUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <UserCog className="h-4 w-4 text-cyan-400" />
                <span>Edit Team Member &amp; Username</span>
              </h3>
              <button onClick={() => setEditUser(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="mt-3 flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Username (Change Username):
                </label>
                <input
                  type="text"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                  placeholder="e.g. rashid.cx"
                  className="w-full rounded-lg border border-cyan-500/50 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
                  required
                />
                <p className="mt-1 text-[10px] text-slate-400">Changing this will immediately update their sign-in identifier.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name:</label>
                <input
                  type="text"
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address:</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Discipline</label>
                  <select
                    value={editDiscipline}
                    onChange={(e) => setEditDiscipline(e.target.value as Discipline)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="Mechanical">Mechanical</option>
                    <option value="Electrical">Electrical</option>
                    <option value="ICT">ICT</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as any)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="team_member">Field Technician</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Assigned Project</label>
                <select
                  value={editProjectId}
                  onChange={(e) => setEditProjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Assigned Theme Palette (16 Presets)
                </label>
                <div className="flex items-center space-x-2">
                  <span
                    className="h-4 w-4 rounded-full shrink-0 shadow-sm border border-slate-700"
                    style={{ backgroundColor: getThemeConfig(editTheme).accent }}
                  />
                  <select
                    value={editTheme}
                    onChange={(e) => setEditTheme(e.target.value as ThemeName)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    {THEMES_LIST.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.badge} · {t.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Phone Number:</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditUser(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Update Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {deleteUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-sm rounded-2xl border border-red-500/30 bg-slate-900 shadow-2xl p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <Trash2 className="h-4 w-4 text-red-400" />
                <span>Remove Team Member</span>
              </h3>
              <button onClick={() => setDeleteUser(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            {deleteError && (
              <div className="mt-3 flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <span>{deleteError}</span>
              </div>
            )}

            <p className="mt-4 text-xs text-slate-300 leading-relaxed">
              Are you sure you want to permanently remove <strong className="text-white">@{deleteUser.username}</strong> ({deleteUser.fullName})?
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Their active login sessions and credentials will be permanently erased.
            </p>

            <div className="mt-5 flex justify-end space-x-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setDeleteUser(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteSubmit}
                disabled={deleting}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? 'Removing...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <KeyRound className="h-4 w-4 text-amber-400" />
                <span>Change User Password</span>
              </h3>
              <button onClick={() => setResetUser(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-xs text-slate-400">
              Issuing new credentials for <strong className="text-white">@{resetUser.username}</strong> ({resetUser.fullName}).
            </p>

            {resetMessage && (
              <div className="mt-3 flex items-center space-x-2 rounded-lg bg-emerald-500/10 p-2 text-xs text-emerald-400">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{resetMessage}</span>
              </div>
            )}

            <form onSubmit={handleResetPasswordSubmit} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">New Password *</label>
                <input
                  type="password"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Enter minimum 6 characters..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
                  required
                />
              </div>

              <div className="flex justify-end space-x-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setResetUser(null)}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="rounded-lg bg-cyan-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {resetting ? 'Resetting...' : 'Save Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
