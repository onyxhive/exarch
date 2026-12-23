import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { keepLinksInsideExarch } from "./links";
import "./styles/app.css";

keepLinksInsideExarch();

if (navigator.platform.startsWith("Mac")) document.documentElement.dataset.vibrancy = "";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
