import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigationType } from "react-router-dom";
import { NotFoundRedirect } from "../NotFoundRedirect";
import { config } from "../../../../config";

jest.mock("../../../../env", () => ({}));

/** Stands in for the not-found page and records how it was reached. */
const NotFoundProbe = () => <div>not-found page ({useNavigationType()})</div>;

/** A section shaped like Researcher: one routed page plus a single-spa app outside <Routes>. */
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={config.ROUTES.notFound} element={<NotFoundProbe />} />
        <Route path="/researcher/*">
          <Route path="overview" element={<div>overview page</div>} />
          <Route path="*" element={<NotFoundRedirect section="researcher" appRoutes={["notebook"]} />} />
        </Route>
        <Route path="*" element={<NotFoundRedirect />} />
      </Routes>
    </MemoryRouter>
  );

describe("NotFoundRedirect", () => {
  it("sends an unknown top-level URL to the not-found page", () => {
    renderAt("/abc");
    expect(screen.getByText(/not-found page/)).toBeInTheDocument();
  });

  it("sends an unknown URL inside a section to the not-found page", () => {
    renderAt("/researcher/abc");
    expect(screen.getByText(/not-found page/)).toBeInTheDocument();
  });

  it("replaces the broken URL, so Back skips it", () => {
    renderAt("/abc");
    expect(screen.getByText("not-found page (REPLACE)")).toBeInTheDocument();
  });

  it("leaves a routed page alone", () => {
    renderAt("/researcher/overview");
    expect(screen.getByText("overview page")).toBeInTheDocument();
    expect(screen.queryByText(/not-found page/)).not.toBeInTheDocument();
  });

  it("leaves a single-spa app's URL alone, though React Router does not know it", () => {
    renderAt("/researcher/notebook/some-notebook");
    expect(screen.queryByText(/not-found page/)).not.toBeInTheDocument();
  });
});
