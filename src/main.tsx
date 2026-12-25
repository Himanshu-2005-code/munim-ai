import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";

// Old Munim and Parakh addresses: move visitors to the Vouch address.
if (/^(parakh-gst|munim-gst-audit|munim-ai-tau)\.vercel\.app$/.test(location.hostname)) {
  location.replace("https://vouch-ap.vercel.app" + location.pathname + location.search + location.hash);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
