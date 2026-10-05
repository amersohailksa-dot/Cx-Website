import React, { useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AssignTaskModal } from './components/AssignTaskModal';
import { AuditLogViewer } from './components/AuditLogViewer';
import { CASManager } from './components/CASManager';
import { ChecklistsManager } from './components/ChecklistsManager';
import { EquipmentViewer } from './components/EquipmentViewer';
import { Header } from './components/Header';
import { LoginView } from './components/LoginView';
import { Navigation } from './components/Navigation';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ProjectsManager } from './components/ProjectsManager';
import { ReportsManager } from './components/ReportsManager';
import { ReviewApprovalsView } from './components/ReviewApprovalsView';
import { ScheduleCalendar } from './components/ScheduleCalendar';
import { SettingsManager } from './components/SettingsManager';
import { TeamDashboard } from './components/TeamDashboard';
import { TeamManager } from './components/TeamManager';
import { TaskAssignmentsManager } from './components/TaskAssignmentsManager';
import { TestExecutionModal } from './components/TestExecutionModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { NavTab } from './types';

const AppContent: React.FC = () => {
  const { user, isAuthenticated, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState<NavTab>('dashboard');

  // Modals & Drawers
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [executingAssignmentId, setExecutingAssignmentId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-white">
        <div className="flex flex-col items-center space-y-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-500 border-t-transparent"></div>
          <span className="font-mono text-xs text-slate-400">Loading Commissioning Portal...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <LoginView />;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 selection:bg-cyan-500 selection:text-white">
      {/* Header Bar */}
      <Header
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
      />

      {/* Navigation */}
      <Navigation
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
      />

      {/* Main Viewport */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {user.role === 'admin' ? (
          <>
            {currentTab === 'dashboard' && (
              <AdminDashboard
                onNavigate={(tab) => setCurrentTab(tab)}
                onOpenAssignModal={() => setIsAssignModalOpen(true)}
                onSelectAssignmentForReview={(asgId) => setCurrentTab('review')}
              />
            )}
            {currentTab === 'review' && <ReviewApprovalsView />}
            {currentTab === 'assign' && (
              <TaskAssignmentsManager
                onOpenAssignModal={() => setIsAssignModalOpen(true)}
                onOpenExecution={(asgId) => setExecutingAssignmentId(asgId)}
                onNavigateToReview={() => setCurrentTab('review')}
              />
            )}
            {currentTab === 'equipment' && (
              <EquipmentViewer onAssignEquipment={(eqId) => setIsAssignModalOpen(true)} />
            )}
            {currentTab === 'cas' && <CASManager />}
            {currentTab === 'schedule' && (
              <ScheduleCalendar
                onSelectAssignment={(asgId) => {
                  setCurrentTab('review');
                }}
              />
            )}
            {currentTab === 'checklists' && <ChecklistsManager />}
            {currentTab === 'reports' && <ReportsManager />}
            {currentTab === 'team' && <TeamManager />}
            {currentTab === 'projects' && <ProjectsManager />}
            {currentTab === 'settings' && <SettingsManager />}
            {currentTab === 'audit' && <AuditLogViewer />}
          </>
        ) : (
          <>
            {(currentTab === 'my-dashboard' || currentTab === 'my-tasks' || currentTab === 'dashboard') && (
              <TeamDashboard
                onOpenExecution={(asgId) => setExecutingAssignmentId(asgId)}
                onViewDetails={(asgId) => setExecutingAssignmentId(asgId)}
              />
            )}
            {currentTab === 'equipment' && <EquipmentViewer />}
            {currentTab === 'schedule' && (
              <ScheduleCalendar
                onSelectAssignment={(asgId) => {
                  setExecutingAssignmentId(asgId);
                }}
              />
            )}
            {currentTab === 'checklists' && <ChecklistsManager />}
            {currentTab === 'settings' && <SettingsManager />}
          </>
        )}
      </main>

      {/* Admin Task Assignment Modal */}
      {isAssignModalOpen && (
        <AssignTaskModal
          onClose={() => setIsAssignModalOpen(false)}
          onSuccess={() => setIsAssignModalOpen(false)}
        />
      )}

      {/* Field Testing Execution Modal */}
      {executingAssignmentId && (
        <TestExecutionModal
          assignmentId={executingAssignmentId}
          onClose={() => setExecutingAssignmentId(null)}
          onSuccess={() => setExecutingAssignmentId(null)}
        />
      )}

      {/* Live SSE Notifications Drawer */}
      <NotificationsDrawer
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        onNavigateToTask={(assignmentId) => {
          if (user.role === 'admin') {
            setCurrentTab('review');
          } else {
            setExecutingAssignmentId(assignmentId);
          }
        }}
      />
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <RealtimeProvider>
        <AppContent />
      </RealtimeProvider>
    </AuthProvider>
  );
}
