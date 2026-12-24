"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * `live` is the toggle the app has always had. `shell` is the redesigned header's (DIAAT-550b,
 * P:1569): the label says what pressing does ("Use dark appearance" or "Use light
 * appearance") and there is no `aria-pressed`, because the label already carries the state and
 * both together say it twice.
 */
export type ThemeToggleVariant = "live" | "shell";

function getThemeToggleAccessibility(
  resolvedTheme: string | undefined,
  variant: ThemeToggleVariant
) {
  const isDarkTheme = resolvedTheme === "dark";

  return {
    ariaLabel:
      variant === "shell"
        ? `Use ${isDarkTheme ? "light" : "dark"} appearance`
        : `Switch to ${isDarkTheme ? "light" : "dark"} theme`,
    isDarkTheme,
  };
}

export function ThemeToggle({
  variant = "live",
}: {
  variant?: ThemeToggleVariant;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const shell = variant === "shell";
  const size = shell ? "size-9" : "size-10";

  if (!mounted) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex ${size} items-center justify-center rounded-md text-foreground [&_svg]:!size-5 [&_svg]:text-current`}
      >
        <Sun aria-hidden="true" />
      </span>
    );
  }

  const { ariaLabel, isDarkTheme } = getThemeToggleAccessibility(
    resolvedTheme,
    variant
  );

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={
        shell
          ? `${size} text-[color:var(--bn-text-2)] hover:text-[color:var(--bn-text)] [&_svg]:!size-[18px] [&_svg]:text-current`
          : `${size} text-foreground hover:bg-neutral-100 dark:hover:bg-neutral-800 [&_svg]:!size-5 [&_svg]:text-current`
      }
      onClick={() => setTheme(isDarkTheme ? "light" : "dark")}
      aria-label={ariaLabel}
      aria-pressed={shell ? undefined : isDarkTheme}
      title={ariaLabel}
    >
      {isDarkTheme ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}
