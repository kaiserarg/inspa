import { useState } from "react";
import Avatar from "../components/Avatar.jsx";
import Lane from "../components/Lane.jsx";
import Sidebar from "../components/Sidebar.jsx";
import { PEOPLE } from "../data/people.js";
import { LANES } from "../data/tasks.js";
import { useTasks } from "../data/useTasks.jsx";

export default function Board() {
  const { tasks } = useTasks();
  const [only, setOnly] = useState(null);
  const shown = tasks.filter((task) => !only || task.who === only);
  return (
    <div className="page">
      <Sidebar />
      <main className="main">
        <header className="top">
          <h1 className="board-title">Spring launch</h1>
          <div className="people" role="group" aria-label="Show one person's tasks">
            {Object.entries(PEOPLE).map(([id, { name }]) => (
              <button type="button" key={id} aria-label={name} aria-pressed={only === id} onClick={() => setOnly(only === id ? null : id)}>
                <Avatar who={id} size={34} />
              </button>
            ))}
          </div>
          <button type="button" className="button">
            Share board
          </button>
        </header>
        <div className="board">
          {LANES.map((lane) => (
            <Lane key={lane.id} lane={lane} tasks={shown.filter((task) => task.lane === lane.id)} />
          ))}
        </div>
      </main>
    </div>
  );
}
