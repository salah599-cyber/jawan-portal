"use client";

import * as React from "react";

import { DateInput } from "@/components/platform/date-input";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  function Input({ className, type, value, defaultValue, onChange, ...props }, ref) {
    if (type === "date") {
      return (
        <DateInput
          className={className}
          {...props}
          value={value == null ? undefined : String(value)}
          defaultValue={defaultValue == null ? undefined : String(defaultValue)}
          onChange={onChange}
        />
      );
    }

    return (
      <input
        ref={ref}
        type={type}
        data-slot="input"
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        className={cn(
          "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          className,
        )}
        {...props}
      />
    );
  },
);

export { Input };
