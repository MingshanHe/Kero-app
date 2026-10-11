import React from "react";
import ReactDOM from "react-dom/client";
import { WidgetApp } from "./WidgetApp";
import "../styles.css";
import "./widget.css";
import { installErrorLogging } from "../lib/errors";
import { ErrorBoundary } from "../components/ErrorBoundary";

installErrorLogging("overview");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary name="overview">
      <WidgetApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
