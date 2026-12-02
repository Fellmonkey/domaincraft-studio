import { isValidElement } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'icon';
  children: ReactNode;
}

const variants = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700',
  ghost: 'hover:bg-accent hover:text-accent-foreground',
  destructive: 'hover:bg-destructive/10 hover:text-destructive',
};

const sizes = {
  sm: 'px-1.5 py-0.5',
  md: 'px-2 py-1',
  icon: 'p-1.5',
};

function hasText(node: ReactNode): boolean {
  if (typeof node === 'string') return node.trim().length > 0;
  if (typeof node === 'number') return String(node).trim().length > 0;
  if (Array.isArray(node)) return node.some(hasText);
  if (isValidElement(node)) return hasText((node.props as { children?: ReactNode }).children);
  return false;
}

export default function Button({ variant = 'primary', size = 'md', className = '', children, title, 'aria-label': ariaLabel, ...props }: ButtonProps) {
  const hasCustomPadding = /\bp[trblxy]?-\d/.test(className);
  const sizeClasses = hasCustomPadding ? '' : sizes[size];
  // Accessible name from title only for icon-only buttons: with visible text,
  // aria-label would override the label and break label-in-name.
  const derivedAriaLabel = ariaLabel ?? (hasText(children) ? undefined : title);
  return (
    <button
      className={`rounded font-medium transition-[transform,background-color,border-color,color,opacity,box-shadow] duration-150 ease-out active:scale-[0.97] text-xs disabled:opacity-40 disabled:cursor-not-allowed ${variants[variant]} ${sizeClasses} ${className}`}
      title={title}
      aria-label={derivedAriaLabel}
      {...props}
    >
      {children}
    </button>
  );
}
