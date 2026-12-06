import React from "react";
import ReactDOM from "react-dom/client";
import { installErrorLogging } from "../lib/errors";
import { ErrorBoundary } from "../components/ErrorBoundary";
// The shared styles first: the CSS of each module (imported by its page) comes after them.
import "./mobile.css";
import "./kero.css";
import { MobileApp } from "./MobileApp";

installErrorLogging("mobile");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary name="mobile">
      <MobileApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
