import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./app.css";
import { DealsProvider } from "./useDeals.jsx";
import Companies from "./pages/Companies.jsx";
import Company from "./pages/Company.jsx";
import Forecast from "./pages/Forecast.jsx";
import Pipeline from "./pages/Pipeline.jsx";

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <DealsProvider>
      <Routes>
        <Route path="/" element={<Pipeline />} />
        <Route path="/companies" element={<Companies />} />
        <Route path="/company" element={<Company />} />
        <Route path="/forecast" element={<Forecast />} />
      </Routes>
    </DealsProvider>
  </BrowserRouter>,
);
