import type { MouseEvent, ReactNode } from "react";

import { navigate, pathFor, type Route } from "./router";

/** A real link to a console page: it can be copied, or opened in a new tab. */
export function Link({
  to,
  children,
  ...rest
}: {
  to: Route;
  children: ReactNode;
  className?: string;
  "aria-current"?: "page";
}) {
  function open(event: MouseEvent) {
    const wantsNewTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (event.button !== 0 || wantsNewTab) return;
    event.preventDefault();
    navigate(to);
  }
  return (
    <a href={pathFor(to)} onClick={open} {...rest}>
      {children}
    </a>
  );
}
