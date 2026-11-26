import { forwardRef, useId } from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(({ label, id, className = '', ...props }, ref) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const base = 'w-full px-2 py-1.5 text-xs rounded border bg-transparent outline-none focus:ring-1 focus:ring-blue-500/50';
  return label ? (
    <div>
      <label htmlFor={inputId} className="text-xs text-muted-foreground mb-1 block">{label}</label>
      <input id={inputId} ref={ref} className={`${base} ${className}`} {...props} />
    </div>
  ) : (
    <input id={inputId} ref={ref} className={`${base} ${className}`} {...props} />
  );
});

Input.displayName = 'Input';
export default Input;
