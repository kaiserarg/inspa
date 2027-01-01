// The reviewer page's entry: reviewer.html, which `inspa review <file>` opens. It looks at one design and has no API.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../tokens.css";
import "../theme-force.css";
import "../kit.css";
import "../sr-only.css";
import "../base.css";
import "../forced-colors.css";
import { applyStoredAppearance } from "../kit/appearance.js";
import { ReviewerPage } from "./ReviewerPage.js";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing");
applyStoredAppearance();
createRoot(root).render(
  <StrictMode>
    <ReviewerPage />
  </StrictMode>,
);
