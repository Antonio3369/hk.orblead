import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

type NeoSize = "md" | "sm" | "xs";
type NeoVariant = "primary" | "secondary";

interface NeoButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  size?: NeoSize;
  /** primary 藍色主操作；secondary 黃色用於返回等次要操作 */
  variant?: NeoVariant;
  /** 選中態（分頁、篩選） */
  active?: boolean;
}

function neoClass(size: NeoSize, variant: NeoVariant, extra = "") {
  return `neo-button neo-button--${size} neo-button--${variant}${extra ? ` ${extra}` : ""}`;
}

export function NeoButton({
  children,
  size = "md",
  variant = "primary",
  active = false,
  className = "",
  type = "button",
  ...rest
}: NeoButtonProps) {
  return (
    <button
      type={type}
      className={`${neoClass(size, variant, className)}${active ? " neo-button--active" : ""}`}
      {...rest}
    >
      <div>
        <span>{children}</span>
      </div>
    </button>
  );
}

interface NeoPillProps extends HTMLAttributes<HTMLSpanElement> {
  children: ReactNode;
  size?: NeoSize;
}

/** 僅展示、不可點擊（如頂部用戶名） */
export function NeoPill({ children, size = "sm", className = "", ...rest }: NeoPillProps) {
  return (
    <span className={`${neoClass(size, "secondary", className)} neo-button--static`} {...rest}>
      <div>
        <span>{children}</span>
      </div>
    </span>
  );
}
