import React from "react";
import ReactDOM from "react-dom/client";
import { keepLinksInsideExarch } from "./links";
import { MachineRoot } from "./MachineRoot";
import { watchMachines } from "./machines";
import "./styles/app.css";

keepLinksInsideExarch();
watchMachines();

if (navigator.platform.startsWith("Mac")) document.documentElement.dataset.vibrancy = "";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <MachineRoot />
  </React.StrictMode>,
);
