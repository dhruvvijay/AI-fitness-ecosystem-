import { native } from "./platform";
import { MobileRoot } from "./mobile";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { client } from "./api";
import { Landing, Public } from "./public";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./style.css";
import { lazy, Suspense } from "react";
const App = lazy(() => import("./app"));
const Shell = native ? MobileRoot : ({ children }) => children;
if (native) document.body.classList.add("native");
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <Shell>
        <Routes>
          <Route path="/" element={<Landing />} />
          {[
            "register",
            "login",
            "forgot-password",
            "reset-password",
            "verify-email",
            "resend",
            "about",
            "privacy",
            "terms",
          ].map((page) => (
            <Route
              key={page}
              path={"/" + page}
              element={<Public key={page} page={page} />}
            />
          ))}
          <Route
            path="*"
            element={
              <Suspense fallback={<div className="skeleton" />}>
                <App />
              </Suspense>
            }
          />
        </Routes>
      </Shell>
    </BrowserRouter>
  </QueryClientProvider>,
);
if (!native && import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js");
