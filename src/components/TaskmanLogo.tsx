import React from 'react';

interface TaskmanLogoProps {
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
}

export const TaskmanLogo: React.FC<TaskmanLogoProps> = ({
  size = 32,
  showWordmark = true,
}) => {
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <img
        src="/icon.svg"
        alt="taskman icon"
        width={size}
        height={size}
        className="rounded-lg shrink-0"
        style={{ width: size, height: size }}
      />
      {showWordmark && (
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          taskman
        </span>
      )}
    </div>
  );
};
