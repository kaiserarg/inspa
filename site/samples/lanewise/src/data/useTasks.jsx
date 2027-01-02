import { createContext, useContext, useState } from "react";
import { ME } from "./people.js";
import { TASKS } from "./tasks.js";

const Tasks = createContext(null);
export const useTasks = () => useContext(Tasks);

/** The tasks live in memory: a reload brings the first ones back. */
export function TasksProvider({ children }) {
  const [tasks, setTasks] = useState(TASKS);
  const move = (id, lane) => setTasks((now) => now.map((t) => (t.id === id ? { ...t, lane } : t)));
  const add = (title, lane) =>
    setTasks((now) => {
      const next = Math.max(...now.map((t) => Number(t.id.slice(3)))) + 1;
      return [{ id: `LW-${next}`, title, lane, label: "Design", who: ME, due: "27 Mar", start: 18, days: 3, notes: 0 }, ...now];
    });
  return <Tasks.Provider value={{ tasks, move, add, loading: false, error: false }}>{children}</Tasks.Provider>;
}
