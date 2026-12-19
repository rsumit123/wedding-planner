import type { InputHTMLAttributes } from "react";

const digitsOnly = (value: string) => value.replace(/[^\d]/g, "").replace(/^0+(?=\d)/, "");
/** "150000" -> "1,50,000" (Indian grouping). */
export const groupIndian = (digits: string) => (digits ? Number(digits).toLocaleString("en-IN") : "");

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  /** Plain digits, e.g. "150000". */
  value: string;
  onChange: (digits: string) => void;
};

/** Rupee amount field: number keypad on phones, shows 1,50,000 while storing plain digits. */
export function MoneyInput({ value, onChange, ...rest }: Props) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={groupIndian(digitsOnly(value))}
      onChange={(e) => onChange(digitsOnly(e.target.value).slice(0, 10))}
    />
  );
}
