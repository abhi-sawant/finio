import { useId, type ReactNode } from 'react';

/** A headed part of a settings page, with one line saying what it is for. */
export function SettingsGroup({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="space-y-2" aria-labelledby={id}>
      <div className="px-1">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-muted-foreground text-xs">{description}</p>
      </div>
      {children}
    </section>
  );
}
