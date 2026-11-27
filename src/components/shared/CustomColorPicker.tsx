import React from 'react';
import { ColorPicker, ConfigProvider, theme as antdTheme } from 'antd';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CustomColorPickerProps {
  /** Current colour as a hex string (e.g. "#3b82f6"). */
  value: string;
  /** Called with the picked colour as a hex string. */
  onChange: (hex: string) => void;
  /** Preset swatches shown inside the picker panel. */
  presets?: string[];
  label?: string;
  /** When true the button is shown but opens nothing; onLockedClick runs instead (e.g. premium gate). */
  locked?: boolean;
  onLockedClick?: () => void;
  className?: string;
  /** 'button' (default): swatch + label pill. 'swatch': compact square swatch-only trigger for inline/forms. */
  variant?: 'button' | 'swatch';
  /** Fires once when the user finishes picking (mouse up / preset click). Use this to persist to the server. */
  onChangeComplete?: (hex: string) => void;
  /** Custom trigger element (overrides variant). Must accept onClick/ref (a native element is safest). */
  children?: React.ReactElement;
  onOpenChange?: (open: boolean) => void;
  title?: string;
}

/** Default swatches used when no presets are passed. */
export const DEFAULT_COLOR_PRESETS = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
  '#10b981', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6',
  '#a855f7', '#ec4899', '#f43f5e', '#64748b', '#000000', '#ffffff',
];

/**
 * The colour-wheel "Custom Colour" button used by Settings → Appearance (accent colour),
 * extracted so other surfaces (board columns, etc.) pick custom colours the same way.
 */
export const CustomColorPicker: React.FC<CustomColorPickerProps> = ({
  value,
  onChange,
  presets,
  label = 'Custom Colour',
  locked = false,
  onLockedClick,
  className,
  variant = 'button',
  onChangeComplete,
  children,
  onOpenChange,
  title,
}) => {
  const resolvedPresets = presets && presets.length > 0 ? presets : DEFAULT_COLOR_PRESETS;
  const swatch = (
    <span
      className="w-4 h-4 rounded-full ring-2 ring-offset-1 ring-offset-background flex-shrink-0"
      style={{ backgroundColor: value || 'transparent' }}
    />
  );
  const buttonCls = cn(
    variant === 'swatch'
      ? 'inline-flex items-center justify-center w-9 h-9 rounded-xl border border-border bg-muted/30 hover:border-primary/40 hover:bg-muted/50 transition-all flex-shrink-0'
      : 'flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-border bg-card hover:border-primary/40 hover:bg-muted/40 transition-all min-w-0',
    className,
  );
  const swatchOnly = (
    <span
      className="w-5 h-5 rounded-lg border border-border/60 shadow-sm"
      style={{ backgroundColor: value || 'transparent', backgroundImage: value ? undefined : 'linear-gradient(45deg, transparent 45%, hsl(var(--destructive)) 45%, hsl(var(--destructive)) 55%, transparent 55%)' }}
    />
  );

  if (locked) {
    return (
      <button type="button" onClick={onLockedClick} title={`${label} (Premium)`} className={buttonCls}>
        {variant === 'swatch' ? swatchOnly : swatch}
        {variant !== 'swatch' && <span className="text-sm font-medium text-foreground truncate">{label}</span>}
        <Sparkles className="w-3.5 h-3.5 text-primary flex-shrink-0" />
      </button>
    );
  }

  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: { borderRadius: 12 },
      }}
    >
      <ColorPicker
        value={value || undefined}
        onChange={(color) => onChange(color.toHexString())}
        onChangeComplete={onChangeComplete ? (color) => onChangeComplete(color.toHexString()) : undefined}
        onOpenChange={onOpenChange}
        showText={false}
        disabledAlpha
        defaultFormat="hex"
        presets={[{ label: 'Presets', colors: resolvedPresets }]}
      >
        {children ?? (
          <button type="button" title={title ?? (variant === 'swatch' ? label : 'Pick a custom colour')} aria-label={label} className={buttonCls}>
            {variant === 'swatch' ? swatchOnly : swatch}
            {variant !== 'swatch' && <span className="text-sm font-medium text-foreground truncate">{label}</span>}
          </button>
        )}
      </ColorPicker>
    </ConfigProvider>
  );
};

export default CustomColorPicker;
