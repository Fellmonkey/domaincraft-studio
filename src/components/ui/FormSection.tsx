import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface FormSectionProps {
  label: string;
  children: React.ReactNode;
  summary?: string;
  defaultOpen?: boolean;
  collapsible?: boolean;
}

export default function FormSection({ label, children, summary, defaultOpen, collapsible = false }: FormSectionProps) {
  const [open, setOpen] = useState(defaultOpen ?? false);

  if (!collapsible) {
    return (
      <div className="space-y-3">
        <span className="text-xs font-semibold uppercase text-muted-foreground">{label}</span>
        {children}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 text-left"
      >
        <ChevronDown
          size={14}
          className={`shrink-0 text-muted-foreground transition-transform duration-200 ease-out ${open ? 'rotate-0' : '-rotate-90'}`}
        />
        <span className="text-xs font-semibold uppercase text-muted-foreground">{label}</span>
        {summary && <span className="ml-auto text-xs text-muted-foreground">{summary}</span>}
      </button>
      <div
        className="grid transition-[grid-template-rows] duration-200 ease-out"
        style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
      >
        <div inert={!open} className={`overflow-hidden transition-opacity duration-200 ease-out ${open ? 'opacity-100' : 'opacity-0'}`}>
          <div className="space-y-3 pt-3">{children}</div>
        </div>
      </div>
    </div>
  );
}
