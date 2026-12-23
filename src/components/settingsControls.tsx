import { useId, type ReactNode } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn, FOCUS_RING, MENU_ITEM, MENU_POPUP } from "./ui";
import { usePopup } from "./usePopup";

interface SettingsRowProps {
  title: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  lead?: ReactNode;
  children?: ReactNode;
  isCompact?: boolean;
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface SettingsSelectProps<T extends string> {
  label: string;
  options: SelectOption<T>[];
  value: T | undefined;
  emptyLabel?: string;
  onChange: (value: T) => void;
}

interface SwitchProps {
  label: string;
  isChecked: boolean;
  onChange: (isChecked: boolean) => void;
}

interface SettingsSectionProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}

export const SETTINGS_GROUP = cn(
  "rounded-sidebar bg-sheet px-4 shadow-lift-1 dark:shadow-[inset_0_1px_0_rgb(255_255_255/5%)]",
  "[&>*+*]:border-t [&>*+*]:border-line-2",
);

export const SMALL_BUTTON = "h-7 px-3 text-[13px]";

export function SettingsSection({ title, description, action, children }: SettingsSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={title ? headingId : undefined} className="flex flex-col">
      {(title || description || action) && (
        <div className="mb-2.5 flex min-h-7.5 items-center gap-2.5">
          {title && (
            <h3 id={headingId} className="min-w-0 flex-1 text-[15px] font-semibold text-bright">
              {title}
            </h3>
          )}
          {description && <p className="min-w-0 flex-1 text-soft">{description}</p>}
          {action}
        </div>
      )}
      <div className={SETTINGS_GROUP}>{children}</div>
    </section>
  );
}

export function SettingsRow({ title, description, control, lead, children, isCompact }: SettingsRowProps) {
  return (
    <div className={cn(isCompact ? "py-1.5" : "py-2.5")}>
      <div className={cn("flex items-center gap-4", isCompact ? "min-h-8" : "min-h-9")}>
        {lead && <span className="flex shrink-0 text-soft [&_svg]:size-4.5">{lead}</span>}
        <div className="min-w-0 flex-1">
          <div className={cn("text-[13.5px] leading-[19px] text-bright", !isCompact && "font-semibold")}>{title}</div>
          {description && (
            <div className="max-w-2xl text-[13px] leading-[18px] text-pretty text-soft">{description}</div>
          )}
        </div>
        {control && <div className="flex shrink-0 items-center gap-2">{control}</div>}
      </div>
      {children}
    </div>
  );
}

export function Switch({ label, isChecked, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={isChecked}
      onClick={() => onChange(!isChecked)}
      className={cn(
        "group/switch relative inline-flex h-5.5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-ghost",
        "transition-colors duration-150 aria-checked:bg-bright",
        FOCUS_RING,
        "focus-visible:ring-offset-2 focus-visible:ring-offset-sheet",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute top-0.5 left-0.5 size-4.5 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/30%)]",
          "transition-transform duration-200 ease-fluid motion-reduce:transition-none",
          "group-aria-checked/switch:translate-x-3.5 group-aria-checked/switch:bg-ink",
        )}
      />
    </button>
  );
}

export const DROP_BUTTON = cn(
  "inline-flex h-7.5 max-w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-control ps-3 pe-2.5",
  "text-[13.5px] font-medium whitespace-nowrap text-bright transition-colors duration-150 hover:bg-control-on",
  "disabled:cursor-default disabled:opacity-45 disabled:hover:bg-control aria-expanded:bg-control-on",
  "[&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-soft",
  FOCUS_RING,
);

export function SettingsSelect<T extends string>(props: SettingsSelectProps<T>) {
  const { label, options, value, emptyLabel, onChange } = props;
  const popup = usePopup();
  const current = options.find((option) => option.value === value) ?? options[0];
  return (
    <div className="relative" ref={popup.rootRef}>
      <button
        type="button"
        aria-label={`${label}: ${current?.label ?? emptyLabel ?? ""}`}
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        disabled={options.length === 0}
        onClick={popup.toggle}
        className={DROP_BUTTON}
      >
        <span className="truncate">{current?.label ?? emptyLabel}</span>
        <ChevronsUpDown aria-hidden />
      </button>
      {popup.isOpen && (
        <div
          role="menu"
          aria-label={label}
          className={cn(MENU_POPUP, "absolute top-full right-0 z-50 mt-1.5 min-w-48 origin-top-right")}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="menuitemradio"
              aria-checked={option.value === current?.value}
              className={cn(MENU_ITEM, "whitespace-nowrap")}
              onClick={() => {
                onChange(option.value);
                popup.close();
              }}
            >
              <Check aria-hidden className={cn(option.value !== current?.value && "invisible")} />
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
