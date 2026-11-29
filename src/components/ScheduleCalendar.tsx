import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  MapPin,
  RefreshCw,
  User,
  Wrench,
} from 'lucide-react';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { TaskAssignment } from '../types';

interface ScheduleCalendarProps {
  onSelectAssignment: (assignmentId: string) => void;
}

export const ScheduleCalendar: React.FC<ScheduleCalendarProps> = ({ onSelectAssignment }) => {
  const { tasks: liveTasks } = useRealtime();
  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [assignments, setAssignments] = useState<TaskAssignment[]>([]);
  const [loading, setLoading] = useState(false);

  // Sync immediately with real-time tasks (including empty array when tasks are deleted)
  useEffect(() => {
    if (liveTasks !== undefined) {
      setAssignments(liveTasks);
      setLoading(false);
    }
  }, [liveTasks]);

  const loadAssignments = async () => {
    try {
      if (liveTasks.length === 0) setLoading(true);
      const data = await api.getAssignments({ projectId: 'All' });
      setAssignments(data);
    } catch (err) {
      console.error('Failed to load assignments for calendar:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssignments();
  }, []);

  const todayStr = new Date().toISOString().split('T')[0];

  // Navigate calendar
  const prevPeriod = () => {
    const d = new Date(currentDate);
    if (viewMode === 'month') d.setMonth(d.getMonth() - 1);
    else if (viewMode === 'week') d.setDate(d.getDate() - 7);
    else d.setDate(d.getDate() - 1);
    setCurrentDate(d);
  };

  const nextPeriod = () => {
    const d = new Date(currentDate);
    if (viewMode === 'month') d.setMonth(d.getMonth() + 1);
    else if (viewMode === 'week') d.setDate(d.getDate() + 7);
    else d.setDate(d.getDate() + 1);
    setCurrentDate(d);
  };

  const setToday = () => setCurrentDate(new Date());

  // Generate Month Days (6 weeks grid)
  const getMonthDays = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Sunday
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const days: { dateStr: string; dayNum: number; isCurrentMonth: boolean }[] = [];

    // Prev month padding
    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const dObj = new Date(year, month - 1, d);
      days.push({
        dateStr: dObj.toISOString().split('T')[0],
        dayNum: d,
        isCurrentMonth: false,
      });
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      const dObj = new Date(year, month, i);
      days.push({
        dateStr: dObj.toISOString().split('T')[0],
        dayNum: i,
        isCurrentMonth: true,
      });
    }

    // Next month padding to reach 35 or 42
    const remaining = 35 - days.length > 0 ? 35 - days.length : 42 - days.length;
    for (let i = 1; i <= remaining; i++) {
      const dObj = new Date(year, month + 1, i);
      days.push({
        dateStr: dObj.toISOString().split('T')[0],
        dayNum: i,
        isCurrentMonth: false,
      });
    }

    return days;
  };

  const monthName = currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-4 pb-16">
      {/* Calendar Header */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase">Interactive Master Calendar</span>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                Overdue Auto-Detection Active
              </span>
            </div>
            <h2 className="text-lg font-bold text-white tracking-tight sm:text-xl">
              Commissioning Execution Schedule
            </h2>
            <p className="text-xs text-slate-400">
              Visualizes test appointments, team workloads, and active deadlines.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Buttons */}
            <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-1">
              {(['month', 'week', 'day'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold uppercase tracking-wider transition-all ${
                    viewMode === mode ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            {/* Navigation controls */}
            <div className="flex items-center space-x-1 rounded-lg border border-slate-700 bg-slate-950 p-1">
              <button
                onClick={prevPeriod}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={setToday}
                className="rounded px-2.5 py-1 text-xs font-semibold text-cyan-300 hover:bg-slate-800"
              >
                Today
              </button>
              <button
                onClick={nextPeriod}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-3">
          <div className="font-mono text-sm font-bold text-white tracking-wide">{monthName}</div>
          <div className="flex items-center space-x-3 text-xs text-slate-400">
            <div className="flex items-center space-x-1">
              <span className="h-2 w-2 rounded-full bg-blue-500"></span>
              <span>Mechanical</span>
            </div>
            <div className="flex items-center space-x-1">
              <span className="h-2 w-2 rounded-full bg-amber-500"></span>
              <span>Electrical</span>
            </div>
            <div className="flex items-center space-x-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
              <span>ICT</span>
            </div>
            <div className="flex items-center space-x-1 text-red-400 font-semibold">
              <AlertTriangle className="h-3 w-3" />
              <span>Overdue</span>
            </div>
          </div>
        </div>
      </div>

      {/* Month View Grid */}
      {viewMode === 'month' && (
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/90 shadow-sm">
          {/* Day Names Header */}
          <div className="grid grid-cols-7 border-b border-slate-800 bg-slate-950/70 font-mono text-[11px] font-semibold text-slate-400 text-center py-2.5">
            <div>SUN</div>
            <div>MON</div>
            <div>TUE</div>
            <div>WED</div>
            <div>THU</div>
            <div>FRI</div>
            <div>SAT</div>
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-800/60">
            {getMonthDays().map((day, idx) => {
              const dayTasks = assignments.filter((a) => a.scheduledDate === day.dateStr);
              const isToday = day.dateStr === todayStr;

              return (
                <div
                  key={idx}
                  className={`min-h-[120px] p-2 flex flex-col justify-between transition-colors ${
                    day.isCurrentMonth ? 'bg-slate-900/60' : 'bg-slate-950/40 text-slate-600'
                  } ${isToday ? 'ring-1 ring-inset ring-cyan-500/50 bg-cyan-950/10' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-mono font-bold ${
                        isToday
                          ? 'bg-cyan-500 text-slate-950'
                          : day.isCurrentMonth
                          ? 'text-slate-300'
                          : 'text-slate-600'
                      }`}
                    >
                      {day.dayNum}
                    </span>

                    {dayTasks.length > 0 && (
                      <span className="text-[10px] font-mono text-slate-500">
                        {dayTasks.length} test{dayTasks.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>

                  {/* Tasks for this day */}
                  <div className="mt-1.5 space-y-1 overflow-y-auto max-h-24">
                    {dayTasks.map((t) => {
                      const isOverdue =
                        t.scheduledDate < todayStr &&
                        t.status !== 'Completed–Pass' &&
                        t.status !== 'Submitted for Review';

                      return (
                        <div
                          key={t.id}
                          onClick={() => onSelectAssignment(t.id)}
                          className={`cursor-pointer rounded p-1 text-[10px] font-semibold transition-all hover:scale-[1.02] ${
                            isOverdue
                              ? 'border border-red-500/60 bg-red-950/50 text-red-200'
                              : t.discipline === 'Mechanical'
                              ? 'border border-blue-800/40 bg-blue-950/40 text-blue-200'
                              : t.discipline === 'Electrical'
                              ? 'border border-amber-800/40 bg-amber-950/40 text-amber-200'
                              : 'border border-emerald-800/40 bg-emerald-950/40 text-emerald-200'
                          }`}
                        >
                          <div className="flex items-center justify-between font-mono">
                            <span className="truncate">{t.equipmentTag}</span>
                            <span>{t.atpCode}</span>
                          </div>
                          <div className="truncate text-[9px] opacity-80">{t.assignedToName}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Week / Day View List */}
      {(viewMode === 'week' || viewMode === 'day') && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-3">
          <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
            Scheduled Tasks for Current Period
          </h3>

          <div className="divide-y divide-slate-800/60">
            {assignments.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">No scheduled tests.</div>
            ) : (
              assignments.map((asg) => {
                const isOverdue =
                  asg.scheduledDate < todayStr &&
                  asg.status !== 'Completed–Pass' &&
                  asg.status !== 'Submitted for Review';

                return (
                  <div
                    key={asg.id}
                    onClick={() => onSelectAssignment(asg.id)}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between cursor-pointer hover:bg-slate-800/30 px-3 rounded-lg transition-colors"
                  >
                    <div className="flex items-start space-x-3">
                      <div className="mt-1 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 font-mono text-xs font-bold text-white">
                        {asg.atpCode.replace('ATP-', '')}
                      </div>
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="font-mono text-xs font-bold text-white">{asg.equipmentTag}</span>
                          <span className="text-slate-400 text-xs">{asg.equipmentName}</span>
                          {isOverdue && (
                            <span className="flex items-center space-x-1 rounded bg-red-950 px-1.5 py-0.5 text-[10px] font-bold text-red-400 border border-red-800/50">
                              <AlertTriangle className="h-3 w-3" />
                              <span>OVERDUE</span>
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center space-x-3 text-[11px] text-slate-400">
                          <span>{asg.scheduledDate} at {asg.scheduledTime}</span>
                          <span>{asg.buildingName}</span>
                          <span>Tech: <strong className="text-slate-300">{asg.assignedToName}</strong></span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2">
                      <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-300">
                        {asg.status}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-cyan-400" />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
