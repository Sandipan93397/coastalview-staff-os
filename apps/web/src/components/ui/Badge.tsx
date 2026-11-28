import React from "react";
import clsx from "clsx";

export type BadgeStatus = "available" | "occupied" | "dirty" | "maintenance" | "blocked" | "ready" | "preparing" | "new";

interface BadgeProps {
  status: BadgeStatus;
  children: React.ReactNode;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({ status, children, className }) => {
  const statusStyles: Record<BadgeStatus, string> = {
    available: "bg-[#17583a] text-white",
    occupied: "bg-[#2f6fc9] text-white",
    dirty: "bg-[#d4343a] text-white",
    maintenance: "bg-[#d97a14] text-white",
    blocked: "bg-[#7a808a] text-white",
    ready: "bg-[#1f7a4d] text-white",
    preparing: "bg-[#d97a14] text-white",
    new: "bg-[#d4343a] text-white"
  };

  return (
    <span
      className={clsx(
        "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider",
        statusStyles[status],
        className
      )}
    >
      {children}
    </span>
  );
};
