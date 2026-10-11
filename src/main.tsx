import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { installErrorLogging } from "./lib/errors";
import { ErrorBoundary } from "./components/ErrorBoundary";

installErrorLogging("main");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary name="main">
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
