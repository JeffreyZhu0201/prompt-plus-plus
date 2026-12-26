'use client';

import * as ContextMenuPrimitive from '@radix-ui/react-context-menu';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';

/**
 * 下拉菜单与右键菜单（Radix）。外观沿用菜单纸色 + 1px 线 + 2px 圆角，
 * 不放大圆角、不加渐变。
 */

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownItemIndicator = DropdownMenuPrimitive.ItemIndicator;

type MenuContentProps = {
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
  className?: string;
  onCloseAutoFocus?: (event: Event) => void;
};

export function DropdownContent({
  children,
  align = 'end',
  side = 'bottom',
  className,
  onCloseAutoFocus,
}: MenuContentProps) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        className={cn('menu-content', className)}
        align={align}
        side={side}
        sideOffset={4}
        collisionPadding={8}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {children}
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  );
}

type MenuItemProps = {
  children: ReactNode;
  onSelect?: (event: Event) => void;
  disabled?: boolean;
  danger?: boolean;
  icon?: ReactNode;
  className?: string;
  title?: string;
};

export function DropdownItem({
  children,
  onSelect,
  disabled,
  danger,
  icon,
  className,
  title,
}: MenuItemProps) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn('menu-item', danger && 'menu-item--danger', className)}
      onSelect={onSelect}
      disabled={disabled}
      title={title}
    >
      {icon ? (
        <span className="menu-item__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="menu-item__label">{children}</span>
    </DropdownMenuPrimitive.Item>
  );
}

export function DropdownSeparator() {
  return <DropdownMenuPrimitive.Separator className="menu-separator" />;
}

export function DropdownLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenuPrimitive.Label className="menu-label">{children}</DropdownMenuPrimitive.Label>
  );
}

export function DropdownRadioItem({
  children,
  value,
  checked,
  onSelect,
  disabled,
}: {
  children: ReactNode;
  value: string;
  checked: boolean;
  onSelect?: (event: Event) => void;
  disabled?: boolean;
}) {
  return (
    <DropdownMenuPrimitive.RadioItem
      className="menu-item"
      value={value}
      onSelect={onSelect}
      disabled={disabled}
    >
      <span className="menu-item__check" aria-hidden="true">
        {checked ? '●' : ''}
      </span>
      <span className="menu-item__label">{children}</span>
    </DropdownMenuPrimitive.RadioItem>
  );
}

export function DropdownRadioGroup({
  value,
  onValueChange,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenuPrimitive.RadioGroup value={value} onValueChange={onValueChange}>
      {children}
    </DropdownMenuPrimitive.RadioGroup>
  );
}

/* —— 右键菜单 —— */

export const ContextMenu = ContextMenuPrimitive.Root;
export const ContextTrigger = ContextMenuPrimitive.Trigger;

export function ContextContent({ children }: { children: ReactNode }) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content className="menu-content" collisionPadding={8}>
        {children}
      </ContextMenuPrimitive.Content>
    </ContextMenuPrimitive.Portal>
  );
}

export function ContextItem({ children, onSelect, disabled, danger, icon }: MenuItemProps) {
  return (
    <ContextMenuPrimitive.Item
      className={cn('menu-item', danger && 'menu-item--danger')}
      onSelect={onSelect}
      disabled={disabled}
    >
      {icon ? (
        <span className="menu-item__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span className="menu-item__label">{children}</span>
    </ContextMenuPrimitive.Item>
  );
}

export function ContextSeparator() {
  return <ContextMenuPrimitive.Separator className="menu-separator" />;
}
