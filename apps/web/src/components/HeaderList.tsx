import { Dialog, DialogBody, Popover } from "@agenteschat/ui";
import { cloneElement, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/**
 * A channel's list behind a header button (its threads, its pins): a popover under the button, its `head` on top. On
 * the phone's members sheet (`sheet`), whose header carries those buttons, a sheet of its own (a dialog, `title` its
 * name) rather than a card over the sheet's first rows.
 */
export function HeaderList({
  sheet = false,
  open,
  onOpenChange,
  label,
  title,
  head,
  align,
  className,
  trigger,
  children,
}: {
  sheet?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The popover's accessible name. */
  label: string;
  /** The sheet's title. */
  title: string;
  /** The popover's head (its title and count). */
  head: ReactNode;
  align: "start" | "end";
  /** The popover's. */
  className: string;
  /** A button. */
  trigger: ReactElement<{ onClick?: () => void }>;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  if (sheet)
    return (
      <>
        {cloneElement(trigger, { onClick: () => onOpenChange(true) })}
        <Dialog open={open} onOpenChange={onOpenChange} title={title} closeLabel={t("common.close")}>
          <DialogBody>
            {/* One block: the list's parts keep their own spacing, not the body's gap between each. */}
            <div>{children}</div>
          </DialogBody>
        </Dialog>
      </>
    );
  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      side="bottom"
      align={align}
      className={className}
      label={label}
      trigger={trigger}
    >
      {head}
      {children}
    </Popover>
  );
}
