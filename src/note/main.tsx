import React from "react";
import ReactDOM from "react-dom/client";
import { NoteWindow } from "./NoteWindow";
import "../styles.css";
import { installErrorLogging } from "../lib/errors";
import { ErrorBoundary } from "../components/ErrorBoundary";

installErrorLogging("note");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary name="note">
      <NoteWindow />
    </ErrorBoundary>
  </React.StrictMode>,
);
