import React from "react";
import ReactDOM from "react-dom/client";
import { PetApp } from "./PetApp";
import "../styles.css";
import "./petwin.css";
import { installErrorLogging } from "../lib/errors";
import { ErrorBoundary } from "../components/ErrorBoundary";

installErrorLogging("pet");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary name="pet">
      <PetApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
