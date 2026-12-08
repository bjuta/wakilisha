import type { ButtonHTMLAttributes, ReactNode } from "react";

interface WkButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className" | "type"> {
  children: ReactNode;
  variant?: "primary" | "ghost" | "soft";
  className?: string;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
}

export function WkButton({
  children,
  variant = "primary",
  onClick,
  className = "",
  disabled,
  type = "button",
  ...buttonProps
}: WkButtonProps) {
  const variantClass = {
    primary: "wk-button wk-button-primary",
    ghost: "wk-button wk-button-ghost",
    soft: "wk-button wk-button-soft",
  };

  return (
    <button
      {...buttonProps}
      data-wk-button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`${variantClass[variant]} ${disabled ? "opacity-50 cursor-not-allowed" : ""} ${className}`.trim()}
    >
      {children}
    </button>
  );
}