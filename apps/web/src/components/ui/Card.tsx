import React from "react";
import clsx from "clsx";

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
}

export const Card: React.FC<CardProps> = ({ children, className, ...props }) => {
  return (
    <div
      className={clsx(
        "bg-white border border-[#e1d8c6] rounded-xl p-4 shadow-sm",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};
