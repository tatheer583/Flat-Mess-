import { Contrast, Moon, Sun } from 'lucide-react';
import { APP_THEMES, type AppTheme } from '../lib/theme';

interface ThemeSwitcherProps {
  theme: AppTheme;
  onChange: (next: AppTheme) => void;
  compact?: boolean;
}

export function ThemeSwitcher({
  theme,
  onChange,
  compact = false,
}: ThemeSwitcherProps) {
  return (
    <div
      role="group"
      aria-label="App theme"
      className="fm-theme-switcher inline-flex items-center p-0.5 rounded-xl border border-[#E2D7BF] bg-[#F5EFE1]"
    >
      {APP_THEMES.map((opt) => {
        const active = theme === opt.id;
        const Icon =
          opt.id === 'normal' ? Sun : opt.id === 'gray' ? Contrast : Moon;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            aria-pressed={active}
            title={`${opt.label} theme`}
            className={`inline-flex items-center gap-1 rounded-lg font-medium transition-colors cursor-pointer ${
              compact ? 'px-2 py-1.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
            } ${
              active
                ? 'bg-[#1B4D3E] text-white shadow-2xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className={compact ? 'hidden xl:inline' : ''}>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
