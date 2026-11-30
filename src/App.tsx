import React, { useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AssignTaskModal } from './components/AssignTaskModal';
import { AuditLogViewer } from './components/AuditLogViewer';
import { CASManager } from './components/CASManager';
import { ChecklistsManager } from './components/ChecklistsManager';
import { DocumentCenter } from './components/DocumentCenter';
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
import { TWRRepositoryView } from './components/TWRRepositoryView';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { ATPCode, ATPSubType, NavTab, TestStage } from './types';

const AppContent: React.FC = () => {
  const { user, isAuthenticated, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState<NavTab>(() => {
    const urlTab = new URLSearchParams(window.location.search).get('tab');
    return urlTab || 'dashboard';
  });

  // Modals & Drawers
  const [assignModalState, setAssignModalState] = useState<{
    open: boolean;
    equipmentId?: string | null;
    testStage?: TestStage;
    atpCode?: ATPCode;
    atpSubType?: ATPSubType;
  }>({ open: false });
  const [selectedEquipmentForViewer, setSelectedEquipmentForViewer] = useState<string | null>(null);
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);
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
                onOpenAssignModal={() => setAssignModalState({ open: true })}
                onSelectAssignmentForReview={(asgId) => {
                  setSelectedReviewId(asgId);
                  setCurrentTab('review');
                }}
              />
            )}
            {currentTab === 'review' && (
              <ReviewApprovalsView
                initialAssignmentId={selectedReviewId}
                onClearInitialId={() => setSelectedReviewId(null)}
              />
            )}
            {currentTab === 'assign' && (
              <TaskAssignmentsManager
                onOpenAssignModal={() => setAssignModalState({ open: true })}
                onOpenExecution={(asgId) => setExecutingAssignmentId(asgId)}
                onNavigateToReview={() => setCurrentTab('review')}
              />
            )}
            {currentTab === 'equipment' && (
              <EquipmentViewer
                initialEquipmentId={selectedEquipmentForViewer}
                onClearInitialEquipment={() => setSelectedEquipmentForViewer(null)}
                onAssignEquipment={(eqId, stage, code, subType) =>
                  setAssignModalState({
                    open: true,
                    equipmentId: eqId,
                    testStage: stage || 'Internal',
                    atpCode: code,
                    atpSubType: subType,
                  })
                }
              />
            )}
            {currentTab === 'twr-repository' && (
              <TWRRepositoryView
                onOpenEquipment={(eqId) => {
                  setSelectedEquipmentForViewer(eqId);
                  setCurrentTab('equipment');
                }}
              />
            )}
            {currentTab === 'documents' && <DocumentCenter />}
            {currentTab === 'cas' && <CASManager />}
            {currentTab === 'schedule' && (
              <ScheduleCalendar
                onSelectAssignment={(asgId) => {
                  setSelectedReviewId(asgId);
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
            {currentTab === 'documents' && <DocumentCenter />}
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
      {assignModalState.open && (
        <AssignTaskModal
          initialEquipmentId={assignModalState.equipmentId}
          initialTestStage={assignModalState.testStage}
          initialAtpCode={assignModalState.atpCode}
          initialAtpSubType={assignModalState.atpSubType}
          onClose={() => setAssignModalState({ open: false })}
          onSuccess={() => setAssignModalState({ open: false })}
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
            setSelectedReviewId(assignmentId);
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
