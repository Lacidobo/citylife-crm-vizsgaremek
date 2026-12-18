import { act, render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RouteScrollRestoration } from "./RouteScrollRestoration";

function mount(path = "/ugyfelek") {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <RouteScrollRestoration />
            <Outlet />
          </>
        ),
        children: [{ path: "*", element: <p>CRM</p> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const scrollTo = vi.fn();

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem("react-router-scroll-positions", "{}");
  scrollTo.mockClear();
  vi.stubGlobal("scrollTo", scrollTo);
  vi.stubGlobal("scrollY", 0);
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("ügyfélkarton görgetése", () => {
  it("a lejjebb görgetett listából minden új kartont felül nyit meg", async () => {
    const router = mount();
    vi.stubGlobal("scrollY", 1460);
    await act(() => router.navigate("/ugyfelek/1"));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    vi.stubGlobal("scrollY", 820);
    await act(() => router.navigate("/ugyfelek/2"));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it.each(["hivatkozás", "böngésző vissza"])(
    "%s esetén visszaállítja a lista helyét, majd ugyanazt a kartont ismét felül nyitja",
    async (back) => {
      const router = mount();
      vi.stubGlobal("scrollY", 1460);
      await act(() => router.navigate("/ugyfelek/1"));
      vi.stubGlobal("scrollY", 820);
      await act(() => (back === "hivatkozás" ? router.navigate("/ugyfelek") : router.navigate(-1)));
      expect(scrollTo).toHaveBeenLastCalledWith(0, 1460);

      vi.stubGlobal("scrollY", 1460);
      await act(() => router.navigate("/ugyfelek/1"));
      expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    },
  );

  it("a szűrt és a teljes lista görgetését külön tárolja", async () => {
    const router = mount("/ugyfelek?status=active");
    vi.stubGlobal("scrollY", 1460);
    await act(() => router.navigate("/ugyfelek/1"));
    vi.stubGlobal("scrollY", 0);
    await act(() => router.navigate("/ugyfelek"));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    vi.stubGlobal("scrollY", 420);
    await act(() => router.navigate("/ugyfelek?status=active"));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 1460);
  });
});
