import React, { useEffect, useState } from 'react';
import { History, RefreshCw, Shield, User } from 'lucide-react';
import { api } from '../services/api';
import { AuditLogEntry } from '../types';

export const AuditLogViewer: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLogs = async () => {
    try {
      setLoading(true);
      const data = await api.getAuditLog(100);
      setLogs(data);
    } catch (err) {
      console.error('Failed to load audit log:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  return (
    <div className="space-y-4 pb-16">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase">System Security &amp; Compliance</span>
              <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-800/40">
                Server-Authoritative
              </span>
            </div>
            <h2 className="text-xl font-bold text-white tracking-tight sm:text-2xl mt-1">
              Immutable Commissioning Audit Trail
            </h2>
            <p className="text-xs text-slate-400">
              Complete server-side record of logins, assignments, test executions, and administrative approvals.
            </p>
          </div>

          <button
            onClick={loadLogs}
            className="flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh Trail</span>
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 shadow-sm">
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 font-mono text-[11px] uppercase text-slate-400">
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">User</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Entity Type</th>
                  <th className="px-4 py-3 font-semibold">Audit Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-mono text-slate-400 whitespace-nowrap text-[11px]">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">
                      <span className="font-mono font-bold text-cyan-300">@{log.userUsername}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                          log.action.includes('PASS') || log.action.includes('APPROVED')
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/40'
                            : log.action.includes('FAIL')
                            ? 'bg-red-950 text-red-300 border border-red-800/40'
                            : log.action.includes('SUBMIT')
                            ? 'bg-amber-950 text-amber-300 border border-amber-800/40'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-400">{log.entityType}</td>
                    <td className="px-4 py-3 text-slate-300">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
