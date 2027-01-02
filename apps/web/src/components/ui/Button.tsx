import React from "react";
import clsx from "clsx";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "destructive" | "navy" | "muted" | "pill" | "warning" | "success";
  size?: "sm" | "md" | "lg";
  children: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  className,
  children,
  ...props
}) => {
  const variantStyles = {
    primary: "bg-[#1f7a4d] hover:bg-[#18603c] text-white",
    secondary: "bg-[#d97a14] hover:bg-[#b8640d] text-white",
    destructive: "bg-[#d4343a] hover:bg-[#b0252b] text-white",
    navy: "bg-[#14307a] hover:bg-[#0e235a] text-white",
    muted: "bg-[#7a808a] hover:bg-[#60656e] text-white",
    pill: "bg-white border border-[#e1d8c6] text-[#1b2a22] hover:bg-[#f3ece0]",
    warning: "bg-orange-600 hover:bg-orange-700 text-white shadow-xs",
    success: "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
  };

  const sizeStyles = {
    sm: "px-2.5 py-1 text-xs min-h-[36px]",
    md: "px-3.5 py-2 text-sm min-h-[44px]",
    lg: "px-5 py-2.5 text-base min-h-[48px]"
  };

  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none",
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
};
