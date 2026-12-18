import { ScrollRestoration } from "react-router-dom";

/** Új karton felül indul; a listába a visszahivatkozás is visszaállítja a görgetést. */
export function RouteScrollRestoration() {
  return (
    <ScrollRestoration
      getKey={(location) =>
        location.pathname === "/ugyfelek" ? `${location.pathname}${location.search}` : location.key
      }
    />
  );
}
