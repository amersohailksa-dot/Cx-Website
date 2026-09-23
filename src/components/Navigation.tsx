import React from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckSquare,
  ClipboardList,
  FileCheck2,
  FileSpreadsheet,
  FolderKanban,
  History,
  LayoutDashboard,
  PlusCircle,
  ShieldAlert,
  Users,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface NavigationProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  pendingReviewCount?: number;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export const Navigation: React.FC<NavigationProps> = ({ currentTab, setCurrentTab, pendingReviewCount = 0 }) => {
  const { user } = useAuth();

  if (!user) return null;

  const isAdmin = user.role === 'admin';

  const adminTabs: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'team', label: 'Team Members', icon: Users },
    { id: 'projects', label: 'Projects Manager', icon: FolderKanban },
    { id: 'review', label: 'Review & Approvals', icon: FileCheck2, badge: pendingReviewCount },
    { id: 'assign', label: 'Task Assignments', icon: PlusCircle },
    { id: 'cas', label: 'CAS Master Schedule', icon: FileSpreadsheet },
    { id: 'equipment', label: 'Equipment Dictionary (844)', icon: Wrench },
    { id: 'schedule', label: 'Schedule Calendar', icon: Calendar },
    { id: 'checklists', label: 'Checklists & Protocols', icon: CheckSquare },
    { id: 'reports', label: 'Reports & Export', icon: BarChart3 },
    { id: 'audit', label: 'Audit Log', icon: History },
  ];

  const memberTabs: NavItem[] = [
    { id: 'my-dashboard', label: 'My Dashboard', icon: LayoutDashboard },
    { id: 'my-tasks', label: 'My Assigned Tasks', icon: ClipboardList },
    { id: 'schedule', label: 'Schedule Calendar', icon: Calendar },
    { id: 'equipment', label: 'Equipment Dictionary', icon: Wrench },
    { id: 'checklists', label: 'Reference Checklists', icon: CheckSquare },
  ];

  const tabs = isAdmin ? adminTabs : memberTabs;

  return (
    <div className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-sm">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <nav className="flex space-x-1 overflow-x-auto py-2.5 scrollbar-none" aria-label="Tabs">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`nav-tab-${tab.id}`}
                onClick={() => setCurrentTab(tab.id)}
                className={`group flex items-center space-x-2 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 shadow-sm'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                }`}
              >
                <Icon className={`h-4 w-4 ${isActive ? 'text-cyan-400' : 'text-slate-400 group-hover:text-slate-200'}`} />
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-slate-950">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
