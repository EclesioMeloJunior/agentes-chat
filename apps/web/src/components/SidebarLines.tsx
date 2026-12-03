import type { ReactNode } from "react";

/**
 * The detailed list's words (the phone's home): the name, its tag and the time on top; under them `line` alone (the
 * last message, or what an agent is on): the count is on the face.
 */
export function ListLines({
  name,
  tag,
  time,
  line,
}: {
  name: string;
  tag?: ReactNode;
  time?: string;
  line: ReactNode;
}) {
  return (
    <span className="sidebar__lines">
      <span className="sidebar__lines-top ac-captop">
        {tag ? <RowName name={name} tag={tag} /> : <span className="sidebar__item-label">{name}</span>}
        {time && <span className="sidebar__time">{time}</span>}
      </span>
      <span className="sidebar__lines-sub">{line}</span>
    </span>
  );
}

/**
 * A name and its tag (an agent's role) on one line, the tag right after the name. The tag shows whole or not at all:
 * short of room it wraps onto a line the box hides (the row's title has it), so neither is ever cut by the other.
 */
export function RowName({ name, tag }: { name: string; tag: ReactNode }) {
  return (
    <span className="sidebar__who">
      <span className="sidebar__item-label">{name}</span>
      {tag}
    </span>
  );
}
