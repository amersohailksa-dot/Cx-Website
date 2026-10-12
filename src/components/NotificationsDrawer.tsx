import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Notification } from '../types';

interface NotificationsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToTask?: (assignmentId: string) => void;
}

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({
  isOpen,
  onClose,
  onNavigateToTask,
}) => {
  const { notifications, markNotificationRead, markAllNotificationsRead, dismissNotification } = useAuth();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="h-full w-full max-w-md bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center space-x-2">
            <Bell className="h-5 w-5 text-cyan-400" />
            <h3 className="text-sm font-bold text-white">Live Commissioning Notifications</h3>
          </div>
          <div className="flex items-center space-x-2">
            {notifications.some((n) => !n.read) && (
              <button
                onClick={markAllNotificationsRead}
                className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300"
              >
                Mark all read
              </button>
            )}
            <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-slate-500">
              <Bell className="h-8 w-8 stroke-[1.5] mb-2 opacity-40" />
              <p className="text-xs">No active alerts or notifications.</p>
            </div>
          ) : (
            notifications.map((n) => {
              const icon =
                n.type === 'approval' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : n.type === 'submission' ? (
                  <Clock className="h-4 w-4 text-amber-400" />
                ) : n.type === 'overdue' ? (
                  <AlertTriangle className="h-4 w-4 text-red-400" />
                ) : (
                  <Info className="h-4 w-4 text-cyan-400" />
                );

              return (
                <div
                  key={n.id}
                  onClick={() => {
                    if (!n.read) markNotificationRead(n.id);
                    if (n.assignmentId && onNavigateToTask) {
                      onNavigateToTask(n.assignmentId);
                      onClose();
                    }
                  }}
                  className={`cursor-pointer rounded-xl border p-3.5 transition-all text-xs space-y-1.5 ${
                    n.read
                      ? 'border-slate-800/80 bg-slate-950/40 text-slate-400'
                      : 'border-cyan-500/40 bg-slate-950 text-slate-200 ring-1 ring-cyan-500/20'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center space-x-2 font-bold text-white">
                      {icon}
                      <span>{n.title}</span>
                    </div>
                    <div className="flex items-center space-x-1.5 ml-2">
                      <span className="font-mono text-[10px] text-slate-500">
                        {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          dismissNotification(n.id);
                        }}
                        title="Clear this notification"
                        className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <p className="text-slate-300 leading-relaxed">{n.message}</p>

                  {(n.adminComment || n.comment) && !n.message.includes(n.adminComment || n.comment || '') && (
                    <div className="mt-1.5 bg-black/50 border border-amber-500/30 rounded-lg p-2 text-[11px] text-amber-200">
                      <span className="font-semibold text-amber-400 block mb-0.5 font-mono text-[10px] uppercase">Admin Comment:</span>
                      {n.adminComment || n.comment}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1 text-[10px] font-mono text-slate-500">
                    <span className="capitalize">{n.type} Alert</span>
                    {n.assignmentId && (
                      <span className="text-cyan-400 flex items-center space-x-0.5">
                        <span>View task</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-800 p-3 bg-slate-950/80 text-center text-[11px] text-slate-500 font-mono">
          Powered by Server-Sent Events (SSE) Real-Time Sync
        </div>
      </div>
    </div>
  );
};
