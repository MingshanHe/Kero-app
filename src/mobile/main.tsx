import React from "react";
import ReactDOM from "react-dom/client";
import { installErrorLogging } from "../lib/errors";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { MobileApp } from "./MobileApp";
import "./mobile.css";
import "./kero.css";

installErrorLogging("mobile");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary name="mobile">
      <MobileApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
