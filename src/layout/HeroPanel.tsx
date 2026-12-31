import React from 'react';

/** The slow glow behind a dark panel. Decoration only. */
export function Aurora() {
  return <div className="tx-aurora" aria-hidden="true"><i /><i /><i /></div>;
}

/** The dark panel at the top of a page. It looks the same in every theme. */
export function HeroPanel({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return (
    <header className={`tx-panel ${className}`.trim()}>
      <Aurora />
      {children}
    </header>
  );
}
