import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./app.css";
import Articles from "./pages/Articles.jsx";
import Customers from "./pages/Customers.jsx";
import Inbox from "./pages/Inbox.jsx";
import Week from "./pages/Week.jsx";

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Inbox />} />
      <Route path="/customers" element={<Customers />} />
      <Route path="/week" element={<Week />} />
      <Route path="/articles" element={<Articles />} />
    </Routes>
  </BrowserRouter>,
);
