import { useId, type ComponentProps } from "react";

type FieldProps = ComponentProps<"input"> & { label: string; error?: string };

export function Field({ label, error, ...input }: FieldProps) {
  const errorId = useId();
  return (
    <div>
      <label>
        {label}
        <input
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...input}
        />
      </label>
      {error && (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
