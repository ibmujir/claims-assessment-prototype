// Shared form-field primitives. Used by the new-claim intake form and the
// editable intake-review form in the workbench so both look consistent.

export function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

export function Field({
  label,
  name,
  type = "text",
  placeholder,
  required = false,
  disabled = false,
  mono = false,
  min,
  max,
  defaultValue,
}: {
  label: string;
  name: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  mono?: boolean;
  min?: number;
  max?: number;
  defaultValue?: string | number;
}) {
  return (
    <div>
      <label
        htmlFor={name}
        className="block text-xs font-medium uppercase tracking-wider text-slate-500"
      >
        {label}
        {!required && (
          <span className="ml-1 normal-case text-slate-400">(optional)</span>
        )}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        min={min}
        max={max}
        defaultValue={defaultValue}
        className={`mt-1 block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200 disabled:bg-slate-50 disabled:text-slate-400 ${mono ? "font-mono text-xs" : ""}`}
      />
    </div>
  );
}

export function TextAreaField({
  label,
  name,
  rows = 3,
  placeholder,
  required = false,
  disabled = false,
  defaultValue,
}: {
  label: string;
  name: string;
  rows?: number;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  defaultValue?: string;
}) {
  return (
    <div>
      <label
        htmlFor={name}
        className="block text-xs font-medium uppercase tracking-wider text-slate-500"
      >
        {label}
      </label>
      <textarea
        id={name}
        name={name}
        rows={rows}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        defaultValue={defaultValue}
        className="mt-1 block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
      />
    </div>
  );
}
