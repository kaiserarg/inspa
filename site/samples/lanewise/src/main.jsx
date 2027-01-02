import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "./app.css";
import { TasksProvider } from "./data/useTasks.jsx";
import Activity from "./pages/Activity.jsx";
import Board from "./pages/Board.jsx";
import MyTasks from "./pages/MyTasks.jsx";
import Reports from "./pages/Reports.jsx";
import Team from "./pages/Team.jsx";
import Timeline from "./pages/Timeline.jsx";

createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <TasksProvider>
      <Routes>
        <Route path="/" element={<Board />} />
        <Route path="/my-tasks" element={<MyTasks />} />
        <Route path="/timeline" element={<Timeline />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/team" element={<Team />} />
        <Route path="/activity" element={<Activity />} />
      </Routes>
    </TasksProvider>
  </BrowserRouter>,
);
