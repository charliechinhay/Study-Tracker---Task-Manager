import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

vi.mock("react-hot-toast", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("../services/api", () => ({
  apiRequest: vi.fn(),
}));

import { toast } from "react-hot-toast";
import { apiRequest } from "../services/api";
import { useGoogleLoginRedirect } from "../hooks/useGoogleLoginRedirect";

const CODE = "a".repeat(64);

function Page() {
  useGoogleLoginRedirect();
  const location = useLocation();
  return <p data-testid="url">{location.pathname + location.search}</p>;
}

const renderAt = (url) =>
  render(
    <React.StrictMode>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/" element={<Page />} />
          <Route path="/dashboard" element={<p>Dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </React.StrictMode>,
  );

describe("useGoogleLoginRedirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("exchanges the code once, saves the token and opens the dashboard", async () => {
    apiRequest.mockResolvedValueOnce({ token: "jwt-token" });

    renderAt(`/?code=${CODE}`);

    expect(await screen.findByText("Dashboard")).toBeInTheDocument();
    expect(localStorage.getItem("token")).toBe("jwt-token");
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(apiRequest).toHaveBeenCalledWith("/auth/google/exchange", {
      method: "POST",
      body: JSON.stringify({ code: CODE }),
    });
  });

  it("removes the code from the URL and shows an error if the exchange fails", async () => {
    apiRequest.mockRejectedValueOnce(new Error("Invalid or expired code"));

    renderAt(`/?code=${CODE}`);

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("url")).toHaveTextContent(/^\/$/);
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("shows an error when Google login failed on the server", async () => {
    renderAt("/?error=google_failed");

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(apiRequest).not.toHaveBeenCalled();
    expect(screen.getByTestId("url")).toHaveTextContent(/^\/$/);
  });

  it("ignores a token in the URL (old flow)", () => {
    renderAt("/?token=stolen-or-old-token");

    expect(apiRequest).not.toHaveBeenCalled();
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("does nothing without code or error", () => {
    renderAt("/");

    expect(apiRequest).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
