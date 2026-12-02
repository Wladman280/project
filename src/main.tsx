import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Diag from "./Diag";
import "./styles.css";
import "./presence.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {new URLSearchParams(window.location.search).has("diag") ? <Diag /> : <App />}
  </React.StrictMode>
);
