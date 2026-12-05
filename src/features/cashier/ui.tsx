import React from 'react';
import { cn } from '../../lib/utils';

export const inputCls =
  'w-full bg-dark-850 border border-dark-700 rounded-xl px-3.5 h-11 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-gold-500/70 focus:ring-1 focus:ring-gold-500/30';

export const PageHeader: React.FC<{ icon: React.ReactNode; title: string; subtitle?: string; actions?: React.ReactNode }> = ({ icon, title, subtitle, actions }) => (
  <div className="flex items-start justify-between gap-4">
    <div>
      <h2 className="text-2xl font-black text-slate-100 flex items-center gap-2.5 font-display">
        <span className="w-10 h-10 rounded-xl bg-gold-500/15 border border-gold-500/30 text-gold-400 flex items-center justify-center">{icon}</span>
        <span>{title}</span>
      </h2>
      {subtitle && <p className="text-xs text-slate-400 mt-1.5 mr-1">{subtitle}</p>}
    </div>
    {actions && <div className="flex items-center gap-2">{actions}</div>}
  </div>
);

export const StatCard: React.FC<{ label: string; value: React.ReactNode; hint?: string; tone?: 'gold' | 'green' | 'red' | 'plain' }> = ({ label, value, hint, tone = 'plain' }) => (
  <div className="bg-dark-900 border border-dark-800 rounded-2xl p-4">
    <span className="text-xs text-slate-400 font-bold">{label}</span>
    <p className={cn('text-2xl font-black font-mono mt-1.5', tone === 'gold' && 'text-gold-300', tone === 'green' && 'text-emerald-400', tone === 'red' && 'text-red-400', tone === 'plain' && 'text-slate-100')}>{value}</p>
    {hint && <p className="text-[11px] text-slate-500 mt-1">{hint}</p>}
  </div>
);

export const Card: React.FC<{ title?: string; right?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ title, right, className, children }) => (
  <section className={cn('bg-dark-900 border border-dark-800 rounded-2xl', className)}>
    {title && (
      <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-dark-800">
        <h3 className="text-sm font-black text-slate-100">{title}</h3>
        {right}
      </div>
    )}
    <div className="p-5">{children}</div>
  </section>
);

export const Field: React.FC<{ label: string; required?: boolean; children: React.ReactNode; className?: string }> = ({ label, required, children, className }) => (
  <label className={cn('block', className)}>
    <span className="block text-xs font-bold text-slate-300 mb-1.5">{label}{required && <span className="text-red-400 mr-1">*</span>}</span>
    {children}
  </label>
);

export const Notice: React.FC<{ tone: 'ok' | 'err'; children: React.ReactNode }> = ({ tone, children }) => (
  <p className={cn('text-xs font-bold rounded-xl px-3.5 py-2.5 border', tone === 'ok' ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30' : 'text-red-300 bg-red-500/10 border-red-500/30')}>{children}</p>
);

export const Page: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 overflow-y-auto bg-dark-950" dir="rtl">
    <div className="max-w-[1280px] mx-auto p-6 space-y-5 text-right">{children}</div>
  </div>
);
