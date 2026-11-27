import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { format } from "date-fns"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Standard display format for every Planned / Actual date in the app.
export const DATE_TIME_FORMAT = "dd/MM/yyyy HH:mm:ss"

// Format a DB date/timestamp as dd/MM/yyyy HH:mm:ss. Empty values give "",
// unparseable values are returned as-is.
export function formatDateTime(value: unknown): string {
  if (value === null || value === undefined || String(value).trim() === "") return ""
  const date = value instanceof Date ? value : new Date(String(value))
  return isNaN(date.getTime()) ? String(value) : format(date, DATE_TIME_FORMAT)
}
