import React, { useState } from 'react';
import { Calendar, Check, Copy, Download, RefreshCw, X } from 'lucide-react';
import type { UserPublic } from '../types/taskman.ts';

interface CalendarModalProps {
  open: boolean;
  user: UserPublic;
  scheduledCount: number;
  isOnline: boolean;
  onClose: () => void;
  onRotateToken: () => Promise<void>;
}

export const CalendarModal: React.FC<CalendarModalProps> = ({
  open,
  user,
  scheduledCount,
  isOnline,
  onClose,
  onRotateToken,
}) => {
  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState(false);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const feedUrl = `${origin}/api/ical/${user.icalToken}/tasks.ics`;
  const webcalUrl = feedUrl.replace(/^https?:\/\//, 'webcal://');

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      await onRotateToken();
    } finally {
      setRotating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm sm:p-4"
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Personal iCal Feed</h3>
              <p className="text-xs text-slate-500">
                <span className="font-mono tabular-nums">{scheduledCount}</span> scheduled task
                {scheduledCount === 1 ? '' : 's'} with start dates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calendar modal"
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          Subscribe external calendar apps (Apple Calendar, Google Calendar, Thunderbird, or Outlook) to automatically view your scheduled tasks and durations as events.
        </p>

        <div className="mt-4">
          <label htmlFor="ical-feed-url" className="block text-xs font-semibold text-slate-700">
            Subscription URL (HTTPS)
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <input
              id="ical-feed-url"
              type="text"
              readOnly
              value={feedUrl}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-700 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleCopy(feedUrl)}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <a
            href={webcalUrl}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Calendar className="h-4 w-4 text-blue-600" />
            <span>Open in Calendar App</span>
          </a>

          <a
            href={feedUrl}
            download="taskman.ics"
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Download className="h-4 w-4 text-slate-600" />
            <span>Download .ics</span>
          </a>

          <button
            type="button"
            disabled={!isOnline || rotating}
            onClick={handleRotate}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${rotating ? 'animate-spin' : ''}`} />
            <span>Rotate Feed Token</span>
          </button>
        </div>
      </div>
    </div>
  );
};
