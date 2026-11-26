import { forwardRef, useId } from 'react';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
}

const Select = forwardRef<HTMLSelectElement, SelectProps>(({ label, id, children, className = '', ...props }, ref) => {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const base = 'w-full px-2 py-1.5 text-xs rounded border bg-transparent';
  return label ? (
    <div>
      <label htmlFor={selectId} className="text-xs text-muted-foreground mb-1 block">{label}</label>
      <select id={selectId} ref={ref} className={`${base} ${className}`} {...props}>
        {children}
      </select>
    </div>
  ) : (
    <select id={selectId} ref={ref} className={`${base} ${className}`} {...props}>
      {children}
    </select>
  );
});

Select.displayName = 'Select';
export default Select;
